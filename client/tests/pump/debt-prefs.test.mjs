import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { debtPrefs } from '../../src/pages/debtPrefs.js';

const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'prefs-test';
const ledger = (await import('../../api/ledger.js')).default, customers = (await import('../../api/customers.js')).default;
const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js'); await init();
const call = async (h, role, method, body) => { let out; await h({ method, headers: { authorization: 'Bearer ' + sign(role, { name: role }) }, query: {}, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };

test('the starting fuel and unit follow the customer\'s last 5 credits, each on its own; otherwise Petrol and rupees', () => {
  const L = (fuel, i) => ({ fuel, in: i });
  assert.deepEqual(debtPrefs([]), { fuel: 'Petrol', mode: 'amount' });
  assert.deepEqual(debtPrefs(Array(5).fill(L('Diesel', 'litres'))), { fuel: 'Diesel', mode: 'litres' });
  assert.deepEqual(debtPrefs([L('Diesel', 'litres'), L('Diesel', 'litres'), L('Diesel', 'litres'), L('Diesel', 'litres'), L('Petrol', 'litres')]), { fuel: 'Petrol', mode: 'litres' });   // fuel mixed, unit always litres
  assert.deepEqual(debtPrefs(Array(5).fill(L('Diesel', 'amount'))), { fuel: 'Diesel', mode: 'amount' });
  assert.deepEqual(debtPrefs(Array(4).fill(L('Diesel', 'litres'))), { fuel: 'Petrol', mode: 'amount' });                       // fewer than 5 entries: the plain default
  assert.deepEqual(debtPrefs(Array(5).fill({ fuel: 'Diesel', in: null })), { fuel: 'Diesel', mode: 'amount' });                // old entries without the unit: fuel known, unit not
});
test('the server stores how each credit was entered and returns the last 5 per customer, newest first', async () => {
  const id = (await call(customers, 'owner', 'POST', { name: 'Mohan Travels' })).d.customer.id;
  for (let i = 0; i < 6; i++) await call(ledger, 'sales', 'POST', { customer_id: id, kind: 'debt', amount: 500 + i, fuel: i === 5 ? 'Petrol' : 'Diesel', litres: 5, rate: 100, entered_in: i === 5 ? 'amount' : 'litres', client_id: 'c' + i });
  await call(ledger, 'sales', 'POST', { customer_id: id, kind: 'debt', amount: 99, fuel: 'Petrol', litres: 1, rate: 99, entered_in: 'bogus', client_id: 'bad' });    // not stored
  const c = (await call(customers, 'owner', 'GET')).d.customers.find((x) => x.id === id);
  assert.equal(c.last5.length, 5); assert.equal(c.last5[0].in, null); assert.equal(c.last5[0].fuel, 'Petrol');                 // the newest is the bogus-unit one: unit not kept
  assert.deepEqual(c.last5.slice(1).map((x) => x.in), ['amount', 'litres', 'litres', 'litres']);
});
