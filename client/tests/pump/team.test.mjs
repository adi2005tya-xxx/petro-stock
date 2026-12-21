import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// The owner adds and manages the managers and salespeople of their own pump
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'team-test';
const workers = (await import('../../api/workers.js')).default; const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js'); const { checkPw } = await import('../../api/_lib/users.js');
await init();
const p1 = (await db.query(`INSERT INTO pumps (code, name) VALUES ('alpha','Alpha') RETURNING id`)).rows[0].id, p2 = (await db.query(`INSERT INTO pumps (code, name) VALUES ('beta','Beta') RETURNING id`)).rows[0].id;
const ownerRow = (await db.query(`INSERT INTO pump_users (pump_id, role, name, username, pass_hash) VALUES ($1,'owner','Own','alpha.own','x') RETURNING id`, [p1])).rows[0].id;
const other = (await db.query(`INSERT INTO pump_users (pump_id, role, name, username, pass_hash) VALUES ($1,'manager','Other Pump Mgr','beta.mgr','x') RETURNING id`, [p2])).rows[0].id;
const who = (role, pump) => ({ authorization: 'Bearer ' + sign(role, { name: role + ' user', uid: 1, pump }) });
async function call(role, method, query, body, pump = p1) {
  let out; await workers({ method, headers: who(role, pump), query: query || {}, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out;
}

test('the owner adds a manager and a salesperson; the password is shown once and stored only as a hash', async () => {
  const m = await call('owner', 'POST', {}, { action: 'team_add', kind: 'manager', name: 'Ramesh Patil' });
  assert.equal(m.s, 201, JSON.stringify(m.d)); assert.match(m.d.credentials.username, /^alpha\./); assert.ok(m.d.credentials.password.length >= 8); assert.equal(m.d.person.role, 'manager');
  const stored = (await db.query('SELECT pass_hash, pump_id FROM pump_users WHERE id=$1', [m.d.person.id])).rows[0];
  assert.equal(stored.pump_id, p1); assert.ok(!stored.pass_hash.includes(m.d.credentials.password)); assert.ok(checkPw(m.d.credentials.password, stored.pass_hash));
  const s = await call('owner', 'POST', {}, { action: 'team_add', kind: 'worker', name: 'Sunil Kale', username: 'sunil.k', password: '123456' });
  assert.equal(s.s, 201); assert.equal(s.d.person.role, 'worker');
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM workers WHERE name='Sunil Kale'`)).rows[0].n, 1);                 // listed for meters and attendance
  const list = (await call('owner', 'GET', { team: '1' })).d.people; assert.deepEqual(list.map((x) => x.username).sort(), ['alpha.own', 'alpha.ramesh', 'sunil.k']);
  assert.ok(list.every((x) => !('pass_hash' in x) && !('password' in x)));                                                          // a password is never returned again
  assert.equal((await call('owner', 'POST', {}, { action: 'team_add', kind: 'worker', name: 'Dup', username: 'sunil.k' })).s, 409);
  assert.equal((await call('owner', 'POST', {}, { action: 'team_add', kind: 'boss', name: 'Nope Nope' })).s, 400);
  assert.equal((await call('owner', 'POST', {}, { action: 'team_add', kind: 'worker', name: 'X' })).s, 400);
});
test('reset password and switch off work on own people only; the owner login and other pumps are protected', async () => {
  const mine = (await call('owner', 'GET', { team: '1' })).d.people.find((x) => x.username === 'sunil.k');
  const r = await call('owner', 'POST', {}, { action: 'team_update', id: mine.id, reset: true }); assert.equal(r.s, 200); assert.ok(r.d.credentials.password);
  assert.ok(checkPw(r.d.credentials.password, (await db.query('SELECT pass_hash FROM pump_users WHERE id=$1', [mine.id])).rows[0].pass_hash));
  assert.equal((await call('owner', 'POST', {}, { action: 'team_update', id: mine.id, active: false })).s, 200);
  assert.equal((await db.query('SELECT active FROM pump_users WHERE id=$1', [mine.id])).rows[0].active, false);
  assert.equal((await call('owner', 'POST', {}, { action: 'team_update', id: other, active: false })).s, 404);                      // another pump's person
  assert.equal((await call('owner', 'POST', {}, { action: 'team_update', id: ownerRow, active: false })).s, 403);                   // the owner login itself
  assert.equal((await db.query('SELECT active FROM pump_users WHERE id=$1', [other])).rows[0].active, true);
});
test('only the owner may do any of it, and a login without a pump is refused', async () => {
  for (const role of ['ledger', 'stock', 'sales']) {
    assert.equal((await call(role, 'GET', { team: '1' })).s, 403); assert.equal((await call(role, 'POST', {}, { action: 'team_add', kind: 'manager', name: 'Sneaky Person' })).s, 403);
  }
  assert.equal((await call('owner', 'GET', { team: '1' }, null, null)).s, 400);
  assert.equal((await call('owner', 'POST', {}, { action: 'team_add', kind: 'manager', name: 'No Pump' }, null)).s, 400);
});
