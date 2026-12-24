import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// Accounts like "MS Testing" are not for credit: the owner keeps their names in a list; they stay in Customers, but no credit can be added to them
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'cx-test';
const customers = (await import('../../api/customers.js')).default; const ledger = (await import('../../api/ledger.js')).default;
const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
await init();
const call = async (h, role, method, body, q = {}) => { let out; await h({ method, headers: { authorization: 'Bearer ' + sign(role, { name: role }) }, query: q, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };

test('the list starts with MS Testing and HS Testing; the owner can add and remove names; others cannot', async () => {
  const l = await call(customers, 'owner', 'GET', null, { exclusions: 1 }); assert.deepEqual(l.d.names, ['HS Testing', 'MS Testing']);
  assert.equal((await call(customers, 'ledger', 'POST', { action: 'exclusion_add', name: 'Fuel Test' })).s, 403);
  assert.deepEqual((await call(customers, 'owner', 'POST', { action: 'exclusion_add', name: '  Fuel   Test ' })).d.names, ['Fuel Test', 'HS Testing', 'MS Testing']);
  assert.equal((await call(customers, 'owner', 'POST', { action: 'exclusion_add', name: 'x' })).s, 400);
});
test('such a customer stays in the list, is marked, and cannot get credit; a payment-free removal brings it back', async () => {
  const c = (await db.query(`INSERT INTO customers (name) VALUES ('MS Testing') RETURNING id`)).rows[0].id;
  const created = await call(customers, 'owner', 'POST', { name: 'fuel test' }); assert.equal(created.d.customer.no_credit, true);          // a new account with a listed name is marked at once
  await call(customers, 'owner', 'POST', { action: 'exclusion_add', name: 'MS Testing' });
  const list = (await call(customers, 'ledger', 'GET', null, {})).d.customers;
  assert.equal(list.find((x) => x.id === c).no_credit, true); assert.ok(list.some((x) => x.name === 'MS Testing'));                          // the name is still in Customers
  const other = (await db.query(`INSERT INTO customers (name) VALUES ('Ramesh') RETURNING id`)).rows[0].id; assert.equal((await call(customers, 'ledger', 'GET', null, {})).d.customers.find((x) => x.id === other).no_credit, false);
  const body = (id) => ({ customer_id: id, kind: 'debt', amount: 500, fuel: 'Petrol', litres: 5, rate: 100, entered_in: 'amount', client_id: 'cx' + id });
  const no = await call(ledger, 'ledger', 'POST', body(c)); assert.equal(no.s, 400); assert.match(no.d.error, /not for credit/);
  assert.equal((await call(ledger, 'ledger', 'POST', body(other))).s, 201);
  await call(customers, 'owner', 'POST', { action: 'exclusion_remove', name: 'ms testing' });
  assert.equal((await call(ledger, 'ledger', 'POST', body(c))).s, 201);
});

test('the customer list starts with the account that had the latest transaction; accounts without one come last', async () => {
  const mk = async (n) => (await db.query(`INSERT INTO customers (name) VALUES ($1) RETURNING id`, [n])).rows[0].id;
  const [a, b, c] = [await mk('Zed Recent'), await mk('Yan Older'), await mk('Xan Never')];
  await db.query(`INSERT INTO ledger (customer_id, kind, amount, by_role, created_at) VALUES ($1,'debt',100,'ledger', now() - interval '2 days'), ($2,'debt',100,'ledger', now() - interval '5 minutes')`, [b, a]);
  const names = (await call(customers, 'ledger', 'GET', null, {})).d.customers.map((x) => x.name);
  assert.ok(names.indexOf('Zed Recent') < names.indexOf('Yan Older') && names.indexOf('Yan Older') < names.indexOf('Xan Never'));
  assert.ok(c);
});
