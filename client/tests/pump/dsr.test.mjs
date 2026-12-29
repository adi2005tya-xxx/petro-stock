import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// Daily Sales Report: Diesel, October 2025, with the figures of the paper register
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'dsr-test'; delete process.env.ADMIN_PASSWORD;
const { init } = await import('../../api/_lib/db.js');
const { applyLayout } = await import('../../shared/pump.js');
const { buildDsr } = await import('../../api/_lib/dsr.js');
const shiftsApi = (await import('../../api/shifts.js')).default;
const { sign } = await import('../../api/_lib/auth.js');
await init();

const nz = (id, label) => ({ id, label, code: 'D' + (id - 100), fuel: 'Diesel', side: 'A', slot: id, tank: 'K1', machine: 1, machine_name: 'GVR' });
const setup = (tanks) => applyLayout({ shifts: 2, nozzles: [nz(101, 'Diesel 1'), nz(102, 'Diesel 2'), nz(103, 'Diesel 3')], tanks });
const TANK = { id: 'K1', label: 'Diesel tank', fuel: 'Diesel', capacity: 20000, height: 250 };
setup([TANK]);

// one shift per date; opening meters per nozzle; closing optional; stock and receipts optional
let n = 0;
async function shift(date, no, open, { close = null, stock = undefined, dip = null, litres = null, receipt = 0, status = 'locked', test = [0, 0, 0], reset = null } = {}) {
  const id = (await db.query(`INSERT INTO shifts (shift_date, shift_no, status, rates, prices_confirmed) VALUES ($1,$2,$3,'{"Petrol":100,"Diesel":90}'::jsonb,true) RETURNING id`, [date, no, status])).rows[0].id; n++;
  for (let i = 0; i < 3; i++) await db.query('INSERT INTO shift_meters (shift_id, nozzle_id, opening, closing, test_litres, reset_reason) VALUES ($1,$2,$3,$4,$5,$6)', [id, 101 + i, open[i], close ? close[i] : null, test[i], reset]);
  if (stock !== undefined) await db.query('INSERT INTO shift_dips (shift_id, tank, opening_litres, dip, litres) VALUES ($1,$2,$3,$4,$5)', [id, 'K1', stock, dip, litres]);
  if (receipt) await db.query('INSERT INTO shift_receipts (shift_id, tank, litres) VALUES ($1,$2,$3)', [id, 'K1', receipt]);
  return id;
}
const diesel = async (y, m) => (await buildDsr(y, m)).products.find((p) => p.fuel === 'Diesel');

test('the photo: 1 Oct sales 242, total stock 14187, and 12 / 13 Oct with the running total', async () => {
  // opening meters of 1 and 2 Oct are the register's; stock: 8187 + 6000 received - 242 sold = 13945 opening on 2 Oct
  await shift('2025-10-01', 1, [511392, 197394, 300171], { stock: 8187, dip: 120, litres: 13945, receipt: 6000 });
  await shift('2025-10-02', 1, [511397, 197466, 300336], { stock: 13945, dip: 100, litres: 9000 });
  const meter = [511397, 197466, 300336]; let earlier = 0;
  for (let d = 2; d <= 11; d++) {                                     // dates 2..11 sell 700 each, except the 11th which makes the running total 7592 (so 8600 on the 12th)
    const sold = d === 11 ? 7592 - 242 - earlier : 700; earlier += d === 11 ? 0 : 700; meter[0] += sold;
    await shift('2025-10-' + String(d + 1).padStart(2, '0'), 1, [...meter], { stock: 9000, dip: 100, litres: 9000 });
  }
  meter[0] += 1008; await shift('2025-10-13', 1, [...meter], { stock: 9000, dip: 100, litres: 9000 });       // 12 Oct sold 1008
  meter[0] += 1729; await shift('2025-10-14', 1, [...meter], { stock: 6200, dip: 70, litres: 6200 });        // 13 Oct sold 1729
  const p = await diesel(2025, 10); const r = (d) => p.rows[d - 1];
  assert.equal(r(1).sales, 242); assert.equal(r(1).openStock, 8187); assert.equal(r(1).receipt, 6000); assert.equal(r(1).totalStock, 14187);
  assert.deepEqual(p.nozzles.map((x) => r(1).meters[x.id]), [511392, 197394, 300171]); assert.deepEqual(p.nozzles.map((x) => r(2).meters[x.id]), [511397, 197466, 300336]);
  assert.equal(r(12).sales, 1008); assert.equal(r(13).sales, 1729);
  assert.equal(r(12).cum, 8600); assert.equal(r(13).cum, 10329);
  assert.equal(r(1).dip.K1, null);                // the first shift has no earlier closing dip: blank, never a guess
  assert.equal(r(2).dip.K1, 120);                 // 2 Oct's opening dip is 1 Oct's closing dip
  assert.equal(p.rows.length, 31);
  assert.equal(r(20).has, false); assert.equal(r(20).sales, undefined);
});

test('28, 30 and 31 day months, future dates blank, missing dip stays blank', async () => {
  assert.equal((await diesel(2025, 2)).rows.length, 28); assert.equal((await diesel(2025, 4)).rows.length, 30); assert.equal((await diesel(2024, 2)).rows.length, 29);
  const r = (await diesel(2025, 10)).rows;
  assert.equal(r[14].has, false);                  // 15 Oct: no shift, nothing is invented
  await shift('2025-11-01', 1, [1, 2, 3]);         // no dip at all on this date
  const nov = (await diesel(2025, 11)).rows[0];
  assert.equal(nov.openStock, null); assert.equal(nov.marks.openStock, 'missing'); assert.equal(nov.totalStock, null);
});

test('a reset meter counts shift by shift; testing is not taken off Sales; stock variation uses net sales', async () => {
  await shift('2025-12-01', 1, [1000, 2000, 3000], { close: [1100, 2000, 3000], stock: 5000, dip: 60, litres: 5000, test: [5, 0, 0] });
  await shift('2025-12-02', 1, [1100, 2000, 3000], { close: [1100, 2000, 3000], stock: 4905, dip: 59, litres: 4905 });
  const a = (await diesel(2025, 12)).rows;
  assert.equal(a[0].sales, 100); assert.equal(a[0].testing, 5); assert.equal(a[0].net, 95);
  assert.equal(a[0].variation, 4905 - (5000 - 95));       // next opening stock - (total stock - net sales) = 0
  // a replaced meter: the new meter starts again at a low number
  await shift('2026-01-05', 1, [9000, 0, 0], { close: [100, 0, 0], reset: 'new meter fitted', stock: 100, dip: 5, litres: 100 });
  const j = (await diesel(2026, 1)).rows[4];
  assert.equal(j.sales, 100);
});

test('last year, several tanks, and only the owner can open it', async () => {
  await shift('2026-01-10', 1, [10, 20, 30], { close: [60, 20, 30], stock: 100, dip: 5, litres: 100 });
  assert.equal((await diesel(2027, 1)).lastYear, 150); assert.equal((await diesel(2026, 1)).lastYear, null);
  setup([TANK, { id: 'K2', label: 'Diesel tank 2', fuel: 'Diesel', capacity: 10000, height: 250 }]);
  const p = await diesel(2026, 1); assert.equal(p.tanks.length, 2); assert.equal(p.rows[9].openStock, null);            // the second tank has no reading: the total stock is not guessed
  setup([TANK]);
  const call = async (role, q) => { let out; await shiftsApi({ method: 'GET', headers: { authorization: 'Bearer ' + sign(role, { name: 'x', pump: 1, uid: 1 }) }, query: q, body: {} }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };
  assert.equal((await call('owner', { dsr: '2025-10' })).s, 200);
  assert.equal((await call('ledger', { dsr: '2025-10' })).s, 403); assert.equal((await call('stock', { dsr: '2025-10' })).s, 403);
  assert.notEqual((await call('sales', { dsr: '2025-10' })).s, 200);
});
