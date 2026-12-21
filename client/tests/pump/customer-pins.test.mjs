import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// Credit section: customers can be pinned (owner and ledger manager only) so the owner is reminded when the section opens
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'pins-test';
const customers = (await import('../../api/customers.js')).default; const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
await init();
async function call(role, method, body) {
  let out; const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { out = { s: this.code, d: b }; } };
  await customers({ method, headers: { authorization: 'Bearer ' + sign(role, { name: role }) }, query: {}, body }, res); return out;
}
test('pin and unpin: owner and ledger manager may, sales and stock may not; the flag comes back with the list', async () => {
  const a = (await call('owner', 'POST', { name: 'Raju Transport' })).d.customer.id, b = (await call('owner', 'POST', { name: 'Sharma Traders' })).d.customer.id;
  await db.query(`INSERT INTO ledger (customer_id, kind, amount, by_role) VALUES ($1,'debt',9000,'sales'),($2,'debt',500,'sales')`, [a, b]);
  let list = (await call('owner', 'GET')).d.customers; assert.ok(list.every((c) => c.pinned === false)); assert.equal(list.find((c) => c.id === a).balance, 9000);
  assert.equal((await call('owner', 'PATCH', { id: a, pinned: true })).s, 200);
  assert.equal((await call('ledger', 'PATCH', { id: b, pinned: true })).s, 200);
  assert.equal((await call('sales', 'PATCH', { id: a, pinned: false })).s, 403); assert.equal((await call('stock', 'PATCH', { id: a, pinned: false })).s, 403);
  // the owner's pins and the manager's pins are separate lists
  assert.deepEqual((await call('ledger', 'GET')).d.customers.filter((c) => c.pinned).map((c) => c.id), [b]);
  assert.deepEqual((await call('owner', 'GET')).d.customers.filter((c) => c.pinned).map((c) => c.id), [a]);
  assert.equal((await call('owner', 'PATCH', { id: a, pinned: false })).s, 200);
  assert.equal((await call('owner', 'GET')).d.customers.find((c) => c.id === a).pinned, false);
  assert.equal((await call('ledger', 'GET')).d.customers.find((c) => c.id === b).pinned, true);          // unchanged for the manager
  assert.equal((await call('owner', 'PATCH', { id: 99999, pinned: true })).s, 404);
  assert.equal((await call('owner', 'PATCH', { id: a, photo: 'nope' })).s, 400);                                               // the photo update still works as before
});
