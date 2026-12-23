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
test('wrong PINs count; the fifth removes the PIN so the password is needed again', async () => {
  for (let i = 1; i <= 4; i++) { const r = await post(login, { pin_login: true, device_id: DEV, username: 'ksk.sunil', pin: '0000' }); assert.equal(r.s, 401); assert.match(r.d.error, new RegExp(`${5 - i} tries left`)); }
  const last = await post(login, { pin_login: true, device_id: DEV, username: 'ksk.sunil', pin: '0000' }); assert.equal(last.d.usePassword, true);
  assert.equal((await db.query('SELECT count(*)::int n FROM device_pins')).rows[0].n, 0);
  assert.equal((await post(login, { pin_login: true, device_id: DEV, username: 'ksk.sunil', pin: '4821' })).s, 401);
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
