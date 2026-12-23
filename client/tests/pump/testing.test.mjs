import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// Testing: done once a day (first shift), set once as a default, changeable for one day; sold = through the meter - testing; it is not credit and does not reduce the tank
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'testing-test';
const shifts = (await import('../../api/shifts.js')).default; const rates = (await import('../../api/rates.js')).default; const customers = (await import('../../api/customers.js')).default;
const { sign } = await import('../../api/_lib/auth.js'); const { init, migrateTesting } = await import('../../api/_lib/db.js');
const { lockProblems } = await import('../../api/_lib/shift.js');
await init();
const call = async (h, role, method, body, q = {}) => { let out; await h({ method, headers: { authorization: 'Bearer ' + sign(role, { name: role }) }, query: q, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };
const sh = (body) => call(shifts, 'ledger', 'POST', body);

test('the owner sets the default once; a new first shift starts with it, a second shift with none', async () => {
  assert.equal((await call(rates, 'ledger', 'POST', { action: 'testing_defaults', default_litres: 5, litres: {} })).s, 403);
  assert.equal((await call(rates, 'owner', 'GET', null, { testing: 1 })).d.default_litres, 5);                         // 5 L until changed
  const v = await call(rates, 'owner', 'POST', { action: 'testing_defaults', default_litres: 6, litres: { 1: 6, 2: 8 } }); assert.equal(v.s, 200);
  assert.deepEqual(v.d.nozzles.map((n) => n.litres), [6, 8]);
  assert.equal((await call(rates, 'owner', 'POST', { action: 'testing_defaults', default_litres: -1, litres: {} })).s, 400);
  const s1 = await sh({ action: 'start', date: '2026-12-20', shift_no: 1 }); assert.equal(s1.s, 201);
  assert.deepEqual(s1.d.meters.map((m) => m.test_litres), [6, 8]); assert.equal(s1.d.testing.due, true);
  await db.query(`UPDATE shifts SET status='locked', summary='{}'::jsonb WHERE id=$1`, [s1.d.shift.id]);
  const s2 = await sh({ action: 'start', date: '2026-12-20', shift_no: 2 }); assert.deepEqual(s2.d.meters.map((m) => m.test_litres), [0, 0]); assert.equal(s2.d.testing.due, false);
  await db.query(`UPDATE shifts SET status='locked', summary='{}'::jsonb WHERE id=$1`, [s2.d.shift.id]);
});

test('sold = through the meter - testing; testing is not credit and the tank is not reduced by it; a change for one day is marked', async () => {
  const s = await sh({ action: 'start', date: '2026-12-21', shift_no: 1 }); const id = s.d.shift.id;
  await sh({ action: 'prices', id, rates: { Petrol: 100, Diesel: 90 } });
  await sh({ action: 'meter', id, nozzle_id: 1, opening: 1000, closing: 1100 }); await sh({ action: 'meter', id, nozzle_id: 2, opening: 2000, closing: 2200 });
  await sh({ action: 'dip', id, tank: 'T1', litres: 5000 }); await sh({ action: 'dip', id, tank: 'T2', litres: 4000 });
  let r = (await sh({ action: 'meter', id, nozzle_id: 1, worker_id: null })).d;
  const m1 = r.summary.meters.find((m) => m.nozzle_id === 1), m2 = r.summary.meters.find((m) => m.nozzle_id === 2);
  assert.equal(m1.through, 100); assert.equal(m1.test, 6); assert.equal(m1.litres, 94); assert.equal(m1.amount, 9400);               // petrol: 100 through, 6 testing
  assert.equal(m2.litres, 192); assert.equal(r.summary.debt.total, 0); assert.equal(r.summary.debt.entries.length, 0);                // no credit for testing
  const t1 = r.summary.stock.find((t) => t.tank === 'T1'); assert.equal(t1.sold, 94);                                                  // the tank loses only what was sold
  assert.equal((await sh({ action: 'testing', id, values: { 1: 101 } })).s, 400);                                                       // more than went through
  assert.equal((await sh({ action: 'testing', id, values: { 1: 0, 2: 8 } })).s, 200);
  r = (await sh({ action: 'meter', id, nozzle_id: 1, worker_id: null })).d;
  assert.equal(r.meters.find((m) => m.nozzle_id === 1).test_is_default, false); assert.equal(r.meters.find((m) => m.nozzle_id === 2).test_is_default, true);
  assert.equal(r.summary.meters.find((m) => m.nozzle_id === 1).litres, 100);
  assert.ok(lockProblems({ shift: r.shift, meters: r.meters.map((m) => ({ ...m, test_litres: m.nozzle_id === 1 ? 150 : 0 })), dips: r.dips, entries: [] }).some((p) => /testing is more than/.test(p)));
});

test('a nozzle not in use needs no reading, no testing and no salesperson; it can be put back', async () => {
  const id = (await db.query(`SELECT id FROM shifts WHERE shift_date='2026-12-21' AND shift_no=1`)).rows[0].id;
  const r = (await sh({ action: 'nozzle_status', id, nozzle_id: 2, status: 'not_in_use', reason: 'repair' })).d;
  const m = r.meters.find((x) => x.nozzle_id === 2); assert.equal(m.not_in_use, true); assert.equal(m.closing, m.opening); assert.equal(m.test_litres, 0);
  const sm = r.summary.meters.find((x) => x.nozzle_id === 2); assert.equal(sm.litres, 0); assert.equal(sm.unused, true);
  assert.ok(!lockProblems({ shift: r.shift, meters: r.meters, dips: r.dips, entries: [] }).some((p) => /Diesel/.test(p) && /salesperson|closing|opening/.test(p)));
  assert.equal((await sh({ action: 'testing', id, values: { 2: 3 } })).s, 400);
  const back = (await sh({ action: 'nozzle_status', id, nozzle_id: 2, status: 'in_use' })).d; assert.equal(back.meters.find((x) => x.nozzle_id === 2).closing, null);
});

test('the old "MS Testing" / "HS Testing" credit is moved into the shifts and those customers are marked not for credit', async () => {
  await db.query("DELETE FROM app_meta WHERE k='testing-migrated-v1'");
  const id = (await db.query(`SELECT id FROM shifts WHERE shift_date='2026-12-21' AND shift_no=1`)).rows[0].id;
  const before = Number((await db.query('SELECT test_litres::float8 t FROM shift_meters WHERE shift_id=$1 AND nozzle_id=1', [id])).rows[0].t);
  const c = (await db.query(`INSERT INTO customers (name) VALUES ('MS Testing') RETURNING id`)).rows[0].id;
  await db.query(`INSERT INTO ledger (customer_id, kind, fuel, litres, amount, by_role, shift_id) VALUES ($1,'debt','Petrol',5,500,'ledger',$2)`, [c, id]);
  await migrateTesting();
  assert.equal(Number((await db.query('SELECT test_litres::float8 t FROM shift_meters WHERE shift_id=$1 AND nozzle_id=1', [id])).rows[0].t), before + 5);
  assert.equal((await db.query('SELECT hidden FROM customers WHERE id=$1', [c])).rows[0].hidden, true);
  const list = await call(customers, 'owner', 'GET', null, {}); assert.equal(list.d.customers.find((x) => x.name === 'MS Testing').no_credit, true);          // the name stays in Customers, marked as not for credit
});
