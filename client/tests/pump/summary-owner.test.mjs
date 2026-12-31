import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// The credit summary (debt today, paid today, outstanding) is shown on the owner's Customers screen, so the owner must be allowed to read it
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'summary-test';
const summary = (await import('../../api/summary.js')).default;
const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
await init();
const call = async (role) => { let out; await summary({ method: 'GET', headers: { authorization: 'Bearer ' + sign(role, { name: role }) }, query: {}, body: undefined }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };

test('the owner and the managers can read the credit summary; a salesperson cannot', async () => {
  const c = (await db.query(`INSERT INTO customers (name) VALUES ('Ram') RETURNING id`)).rows[0].id;
  await db.query(`INSERT INTO ledger (customer_id, kind, amount, litres, by_role) VALUES ($1,'debt',500,5,'ledger')`, [c]);
  for (const role of ['owner', 'ledger', 'stock']) { const r = await call(role); assert.equal(r.s, 200, role); assert.equal(r.d.debt_today, 500); assert.equal(r.d.outstanding, 500); }
  assert.equal((await call('sales')).s, 403);
});
