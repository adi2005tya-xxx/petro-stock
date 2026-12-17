import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { loadSuggestions, roundLoad } from '../../src/close/load.js';

const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'load-test';
const shifts = (await import('../../api/shifts.js')).default; const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js'); const { loadShift } = await import('../../api/_lib/shift.js');
await init();

const data = (stock) => ({ summary: { stock } });
test('load detection: big unexplained rises are rounded to a multiple of 3 kL; small ones and unknowns are ignored', () => {
  assert.equal(roundLoad(11920), 12000); assert.equal(roundLoad(2100), 3000); assert.equal(roundLoad(4400), 3000); assert.equal(roundLoad(4600), 6000); assert.equal(roundLoad(23500), 24000);
  const s = loadSuggestions(data([
    { tank: 'T1', label: 'MS tank', fuel: 'Petrol', variance: 11920 },
    { tank: 'T2', label: 'HSD tank', fuel: 'Diesel', variance: 150 },          // dip error
    { tank: 'T3', label: 'x', fuel: 'Diesel', variance: -3000 },               // stock fell: not a load
    { tank: 'T4', label: 'y', fuel: 'Petrol', variance: null }]));             // no opening stock to compare with
  assert.deepEqual(s.map((x) => [x.tank, x.suggested]), [['T1', 12000]]);
  assert.equal(s[0].rise, 11920);
  assert.deepEqual(loadSuggestions(data([{ tank: 'T1', label: 'MS', fuel: 'Petrol', variance: 80 }])), []);       // once the load is recorded the difference is small: the question goes away
  assert.deepEqual(loadSuggestions({}), []);
});

test('with real shift data: a 12 kL jump in the dip is asked about, rounded, and the question goes away once the load is recorded', async () => {
  const id = (await db.query(`INSERT INTO shifts (shift_date, shift_no, status, rates) VALUES ('2026-12-16', 1, 'draft', '{"Petrol":100,"Diesel":90}'::jsonb) RETURNING id`)).rows[0].id;
  await db.query(`INSERT INTO shift_meters (shift_id, nozzle_id, opening, closing) VALUES ($1,1,1000,2000),($1,2,5000,5500)`, [id]);                     // sold 1000 L petrol, 500 L diesel
  await db.query(`INSERT INTO shift_dips (shift_id, tank, dip, litres, opening_litres) VALUES ($1,'T1',100,16000,5000),($1,'T2',100,7490,8000)`, [id]);     // petrol: 5000-1000+load = 16000, diesel: 8000-500 = 7500 (dip says 7490: just error)
  let d = await loadShift(id); let sug = loadSuggestions(d);
  assert.deepEqual(sug.map((x) => [x.tank, x.suggested]), [['T1', 12000]]); assert.equal(sug[0].rise, 12000);
  const call = async (body) => { let out; await shifts({ method: 'POST', headers: { authorization: 'Bearer ' + sign('stock', { name: 'm' }) }, query: {}, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };
  assert.equal((await call({ action: 'add_receipt', id, tank: 'T1', litres: 12000 })).s, 200);
  d = await loadShift(id); assert.deepEqual(loadSuggestions(d), []);                                                                                     // resolved
  assert.equal(d.summary.stock.find((t) => t.tank === 'T1').receipts, 12000);
  await call({ action: 'del_receipt', id, receipt_id: d.receipts[0].id });
  assert.equal(loadSuggestions(await loadShift(id)).length, 1);                                                                                           // removing the load brings the question back
});
