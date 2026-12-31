import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// A 4-digit PIN per person and phone: set after a password sign-in, then used alone; five wrong tries remove it; the owner's signature is kept with the shift
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'pin-test'; delete process.env.ADMIN_PASSWORD;
const login = (await import('../../api/login.js')).default; const shifts = (await import('../../api/shifts.js')).default;
const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js'); const { hashPw } = await import('../../api/_lib/users.js');
await init();
const pump = (await db.query(`INSERT INTO pumps (code, name) VALUES ('ksk','KSK') RETURNING id`)).rows[0].id;
const uid = (await db.query(`INSERT INTO pump_users (pump_id, role, name, username, pass_hash) VALUES ($1,'manager','Sunil','ksk.sunil',$2) RETURNING id`, [pump, hashPw('secret1')])).rows[0].id;
const post = async (h, body, token) => { let out; await h({ method: 'POST', headers: { authorization: token ? 'Bearer ' + token : '', 'x-forwarded-for': '1.1.1.' + Math.floor(Math.random() * 200) }, query: {}, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };
const DEV = 'device-aaaaaaaaaaaaaaaa-0001';

test('set a PIN after the password sign-in, then sign in with the PIN alone', async () => {
  const pw = await post(login, { username: 'ksk.sunil', password: 'secret1' }); assert.equal(pw.s, 200);
  assert.equal((await post(login, { action: 'pin_set', device_id: DEV, pin: '12' }, pw.d.token)).s, 400);
  assert.equal((await post(login, { action: 'pin_set', device_id: DEV, pin: '4821' })).s, 401);                       // not signed in
  assert.equal((await post(login, { action: 'pin_set', device_id: DEV, pin: '4821' }, pw.d.token)).s, 200);
  assert.notEqual((await db.query('SELECT pin_hash FROM device_pins')).rows[0].pin_hash, '4821');                    // stored hashed
  const ok = await post(login, { pin_login: true, device_id: DEV, username: 'ksk.sunil', pin: '4821' }); assert.equal(ok.s, 200); assert.equal(ok.d.name, 'Sunil'); assert.equal(ok.d.role, 'ledger'); assert.ok(ok.d.token);
  assert.equal((await post(login, { pin_login: true, device_id: 'device-bbbbbbbbbbbbbbbb-0002', username: 'ksk.sunil', pin: '4821' })).s, 401);   // another phone has no PIN
});
test('5 wrong PINs: wait a minute; 10 wrong: the PIN is removed and a staff member is blocked until the owner resets it', async () => {
  const bad = () => post(login, { pin_login: true, device_id: DEV, username: 'ksk.sunil', pin: '0000' });
  for (let i = 1; i <= 4; i++) { const r = await bad(); assert.equal(r.s, 401); assert.equal(r.d.left, 5 - i); }
  const fifth = await bad(); assert.equal(fifth.s, 429); assert.equal(fifth.d.wait, 60);
  assert.equal((await post(login, { pin_login: true, device_id: DEV, username: 'ksk.sunil', pin: '4821' })).s, 429);          // even the right PIN waits
  await db.query(`UPDATE device_pins SET locked_until = now() - interval '1 second'`);
  assert.equal((await post(login, { pin_login: true, device_id: DEV, username: 'ksk.sunil', pin: '4821' })).s, 200);            // after the minute the right PIN works, and the count starts again
  for (let i = 1; i <= 4; i++) await bad();
  assert.equal((await bad()).s, 429); await db.query(`UPDATE device_pins SET locked_until = NULL`);
  for (let i = 6; i <= 9; i++) { const r = await bad(); assert.equal(r.s, 401); assert.equal(r.d.left, 10 - i); }
  const tenth = await bad(); assert.equal(tenth.s, 403); assert.equal(tenth.d.blocked, true);
  assert.equal((await db.query('SELECT count(*)::int n FROM device_pins')).rows[0].n, 0);
  assert.equal((await post(login, { username: 'ksk.sunil', password: 'secret1' })).s, 403);                                    // the password does not help a blocked staff member
  const own = await post(login, { username: 'ksk.sunil', password: 'secret1' });
  await db.query('UPDATE pump_users SET pin_blocked=false WHERE id=$1', [uid]);                                                // the owner's reset
  assert.equal((await post(login, { username: 'ksk.sunil', password: 'secret1' })).s, 200);
});
test('the lock screen sends only what it shows, only to a device that has a PIN, and never amounts or names', async () => {
  const pw = await post(login, { username: 'ksk.sunil', password: 'secret1' });
  await post(login, { action: 'pin_set', device_id: DEV, pin: '4821' }, pw.d.token);
  const get = async (q) => { let out; await login({ method: 'GET', headers: {}, query: q, body: undefined }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; }, setHeader() {} }); return out; };
  assert.equal((await get({ lockinfo: '1', username: 'ksk.sunil', device_id: 'device-bbbbbbbbbbbbbbbb-0002' })).s, 401);   // a new device gets the normal login
  assert.equal((await get({ lockinfo: '1', username: 'nobody', device_id: DEV })).s, 401);
  const staff = await get({ lockinfo: '1', username: 'ksk.sunil', device_id: DEV });
  assert.equal(staff.s, 200); assert.ok(staff.d.prices); assert.equal(staff.d.week, undefined); assert.equal(staff.d.tanks, undefined); assert.equal(staff.d.jobs, undefined); assert.equal(staff.d.reminders, undefined); assert.equal(staff.d.next, null);        // a manager sees the date card and the next job only
  const ouid = (await db.query(`INSERT INTO pump_users (pump_id, role, name, username, pass_hash) VALUES ($1,'owner','Bhavesh','ksk.owner',$2) RETURNING id`, [pump, hashPw('secret2')])).rows[0].id;
  const OD = 'device-cccccccccccccccc-0003';
  await db.query('INSERT INTO device_pins (user_id, device_id, pin_hash, fails) VALUES ($1,$2,$3,0)', [ouid, OD, hashPw('1234')]);
  await db.query(`INSERT INTO customers (name) VALUES ('Secret Customer Name')`);
  const sid = (await db.query(`INSERT INTO shifts (shift_date, shift_no, status, rates, summary, locked_at) VALUES ('2026-11-01', 1, 'locked', '{"Petrol":104.5,"Diesel":92.3}'::jsonb, '{"workers":[]}'::jsonb, now()) RETURNING id`)).rows[0].id;
  await db.query(`INSERT INTO shift_dips (shift_id, tank, opening_litres, dip, litres) VALUES ($1,'T1',10000,96.5,9709)`, [sid]);
  await db.query(`INSERT INTO reminders (pump_id, title, due_date, assigned_to, status, lock_show) VALUES ($1,'Pay the tanker 5,00,000 to Ramesh', current_date, 'owner','open', false), ($1,'Renew licence', current_date, 'owner','open', true)`, [pump]);
  const o = await get({ lockinfo: '1', username: 'ksk.owner', device_id: OD });
  assert.equal(o.s, 200); const text = JSON.stringify(o.d);
  assert.deepEqual(o.d.prices, { Petrol: 104.5, Diesel: 92.3 });
  assert.ok(o.d.jobs.some((j) => j.kind === 'approve'));
  assert.deepEqual(o.d.reminders.map((r) => r.title), ['Renew licence']); assert.equal(o.d.private, 1);                         // the private one is only counted
  for (const t of o.d.tanks) assert.ok(!('litres' in t));
  assert.ok(!/9709|9,709|Secret Customer|Ramesh|500000|5,00,000|Sunil/.test(text), 'no litres, customer, worker names or amounts');
});
test('the owner signature is saved when a shift is confirmed and cleared when it is reopened', async () => {
  const sid = (await db.query(`INSERT INTO shifts (shift_date, shift_no, status, rates, summary, locked_at) VALUES ('2026-12-20', 1, 'locked', '{"Petrol":100,"Diesel":90}'::jsonb, '{"workers":[]}'::jsonb, now()) RETURNING id`)).rows[0].id;
  const tok = sign('owner', { name: 'Owner', uid: 99, pump });
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal((await post(shifts, { action: 'tally_confirm', id: sid, skip_cash: true, signature: png }, tok)).s, 200);
  assert.equal((await db.query('SELECT tally_signature FROM shifts WHERE id=$1', [sid])).rows[0].tally_signature, png);
  assert.equal((await post(shifts, { action: 'tally_reopen', id: sid }, tok)).s, 200);
  assert.equal((await db.query('SELECT tally_signature FROM shifts WHERE id=$1', [sid])).rows[0].tally_signature, null);
  await post(shifts, { action: 'tally_confirm', id: sid, skip_cash: true, signature: 'data:text/html;base64,AAAA' }, tok);        // not a picture: ignored
  assert.equal((await db.query('SELECT tally_signature FROM shifts WHERE id=$1', [sid])).rows[0].tally_signature, null);
});
