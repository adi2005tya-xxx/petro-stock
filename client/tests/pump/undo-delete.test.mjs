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
