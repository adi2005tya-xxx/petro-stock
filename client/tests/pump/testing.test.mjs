import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// Testing: fuel taken out of a nozzle for testing is counted as credit; the manager can set a default per nozzle that new shifts start with
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'testing-test';
const shifts = (await import('../../api/shifts.js')).default; const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
await init();
const call = async (body) => { let out; await shifts({ method: 'POST', headers: { authorization: 'Bearer ' + sign('ledger', { name: 'm' }) }, query: {}, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };

test('testing litres count as credit, reduce the cash to collect, and a default starts the next shift', async () => {
  const s1 = await call({ action: 'start', date: '2026-12-20', shift_no: 1 }); assert.equal(s1.s, 201);
  const id = s1.d.shift.id;
  assert.equal((await call({ action: 'meter', id, nozzle_id: 1, opening: 1000, closing: 1100 })).s, 200);
  assert.equal((await call({ action: 'meter', id, nozzle_id: 2, opening: 2000, closing: 2200 })).s, 200);
  const bad = await call({ action: 'meter', id, nozzle_id: 1, test_litres: -1 }); assert.equal(bad.s, 400);
  const r = await call({ action: 'meter', id, nozzle_id: 1, test_litres: 5, test_default: true }); assert.equal(r.s, 200);
  await call({ action: 'meter', id, nozzle_id: 2, test_litres: 5 });
  await call({ action: 'prices', id, rates: { Petrol: 100, Diesel: 90 } });
  const full = (await call({ action: 'meter', id, nozzle_id: 2, test_litres: 5 })).d, sum = full.summary;
  assert.equal(sum.debt.total, 950); assert.deepEqual(sum.debt.entries.map((e) => e.name), ['Testing', 'Testing']);
  assert.equal(sum.totals.debt, 950); assert.equal(sum.workers.reduce((a, w) => a + w.collection, 0), 28000 - 950);
  const def = (await db.query('SELECT nozzle_id, litres::float8 AS l FROM test_defaults')).rows; assert.deepEqual(def, [{ nozzle_id: 1, l: 5 }]);
  await db.query(`UPDATE shifts SET status='locked', summary='{}'::jsonb WHERE id=$1`, [id]);
  const s2 = await call({ action: 'start', date: '2026-12-20', shift_no: 2 });
  assert.equal(s2.d.meters.find((m) => m.nozzle_id === 1).test_litres, 5); assert.equal(s2.d.meters.find((m) => m.nozzle_id === 2).test_litres, 0);
});
