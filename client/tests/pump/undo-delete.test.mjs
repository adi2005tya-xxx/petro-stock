import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// Delete a credit entry, then Undo: the entry and the balance come back; only those who may delete can undo, and it is kept in the history
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'undo-test';
const ledger = (await import('../../api/ledger.js')).default;
const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
await init();
const call = async (role, method, body, q = {}) => { let out; await ledger({ method, headers: { authorization: 'Bearer ' + sign(role, { name: role }) }, query: q, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };

test('deleting a credit entry and pressing Undo brings back the entry and the balance', async () => {
  const c = (await db.query(`INSERT INTO customers (name) VALUES ('Ram') RETURNING id`)).rows[0].id;
  const e = (await db.query(`INSERT INTO ledger (customer_id, kind, amount, by_role) VALUES ($1,'debt',250,'sales') RETURNING id`, [c])).rows[0].id;
  assert.equal((await call('ledger', 'GET', null, { customer: c })).d.balance, 250);
  const del = await call('ledger', 'PATCH', { id: e, reason: 'entered twice' }); assert.equal(del.s, 200); assert.equal(del.d.balance, 0);
  assert.equal((await call('sales', 'PATCH', { id: e, restore: true })).s, 403);                        // not for everyone
  const back = await call('ledger', 'PATCH', { id: e, restore: true }); assert.equal(back.s, 200); assert.equal(back.d.balance, 250);
  const row = (await db.query('SELECT voided, void_reason FROM ledger WHERE id=$1', [e])).rows[0]; assert.equal(row.voided, false); assert.equal(row.void_reason, null);
  const hist = (await db.query('SELECT role, before, after FROM ledger_edits WHERE ledger_id=$1', [e])).rows; assert.equal(hist.length, 1); assert.equal(hist[0].before.void_reason, 'entered twice');
});
test('a payment can be restored only by the owner, and not after ten minutes', async () => {
  const c = (await db.query(`INSERT INTO customers (name) VALUES ('Shah') RETURNING id`)).rows[0].id;
  const p = (await db.query(`INSERT INTO ledger (customer_id, kind, amount, method, by_role) VALUES ($1,'payment',100,'cash','ledger') RETURNING id`, [c])).rows[0].id;
  assert.equal((await call('owner', 'PATCH', { id: p, reason: 'wrong customer' })).s, 200);
  assert.equal((await call('ledger', 'PATCH', { id: p, restore: true })).s, 403);
  await db.query(`UPDATE ledger SET voided_at = now() - interval '11 minutes' WHERE id=$1`, [p]);
  assert.equal((await call('owner', 'PATCH', { id: p, restore: true })).s, 409);
});
test('both managers can delete a credit entry (no remark needed), not one in a closed shift; a payment only by the owner', async () => {
  const c = (await db.query(`INSERT INTO customers (name) VALUES ('Del Test') RETURNING id`)).rows[0].id;
  const mk = async (kind, shift) => (await db.query(`INSERT INTO ledger (customer_id, kind, amount, by_role, shift_id) VALUES ($1,$2,100,'ledger',$3) RETURNING id`, [c, kind, shift])).rows[0].id;
  const open = (await db.query(`INSERT INTO shifts (shift_date, shift_no, status, rates) VALUES ('2026-12-01', 1, 'draft', '{}'::jsonb) RETURNING id`)).rows[0].id;
  const shut = (await db.query(`INSERT INTO shifts (shift_date, shift_no, status, rates) VALUES ('2026-12-02', 1, 'locked', '{}'::jsonb) RETURNING id`)).rows[0].id;
  const a = await mk('debt', open), b2 = await mk('debt', open), closed = await mk('debt', shut), pay = await mk('payment', null);
  assert.equal((await call('ledger', 'PATCH', { id: a })).s, 200);                                   // no reason given: fine
  assert.equal((await call('stock', 'PATCH', { id: b2 })).s, 200);                                   // the stock manager too
  assert.equal((await call('ledger', 'PATCH', { id: closed })).s, 409);                              // a closed shift: ask the owner
  assert.equal((await call('owner', 'PATCH', { id: closed })).s, 200);
  assert.equal((await call('ledger', 'PATCH', { id: pay })).s, 403); assert.equal((await call('sales', 'PATCH', { id: pay })).s, 403);
});
