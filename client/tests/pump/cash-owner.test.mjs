import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// The owner can record cash from anybody, a creditor too; those counts are seen by the owner only
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'cash-owner';
const shifts = (await import('../../api/shifts.js')).default;
const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
await init();
const call = async (role, method, body, q = {}, uid) => { let out; await shifts({ method, headers: { authorization: 'Bearer ' + sign(role, { name: role, uid }) }, query: q, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };
const cust = (await db.query(`INSERT INTO customers (name) VALUES ('Shah Transport') RETURNING id`)).rows[0].id;
const wk = (await db.query(`INSERT INTO workers (name, role) VALUES ('Ramesh','salesperson') RETURNING id`)).rows[0].id;

test('the owner sees the creditors in the list and can record cash from one; the manager cannot', async () => {
  assert.ok((await call('owner', 'GET', null, { cashcount: 'meta' })).d.customers.some((c) => c.id === cust));
  assert.equal((await call('ledger', 'GET', null, { cashcount: 'meta' })).d.customers, undefined);
  const a = await call('owner', 'POST', { action: 'cashcount_add', client_id: 'owner-cr-0001', given_by_customer_id: cust, denominations: { 500: 4 } });
  assert.equal(a.s, 200); assert.equal(a.d.record.given_by_name, 'Shah Transport'); assert.equal(a.d.record.total, 2000);
  assert.equal((await call('ledger', 'POST', { action: 'cashcount_add', client_id: 'mgr-cr-00001', given_by_customer_id: cust, denominations: { 500: 1 } })).s, 403);
});
test('counts the owner added are not shown to the manager (nor to a worker); the manager\'s own counts still are', async () => {
  await call('owner', 'POST', { action: 'cashcount_add', client_id: 'owner-wk-0001', given_by_worker_id: wk, denominations: { 100: 3 } });
  await call('ledger', 'POST', { action: 'cashcount_add', client_id: 'mgr-own-00001', given_by_worker_id: wk, denominations: { 200: 1 } }, {}, 7);
  const mgr = (await call('ledger', 'GET', null, { cashcount: 'list' }, 7)).d.records;
  assert.deepEqual(mgr.map((r) => r.total), [200]);
  const own = (await call('owner', 'GET', null, { cashcount: 'list' })).d.records;
  assert.equal(own.length, 3);
});
