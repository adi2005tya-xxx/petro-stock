import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// Tank reading: a one-tank save answers with just that tank, and the shift carries each tank's typical sales per shift
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'tank-test';
const shifts = (await import('../../api/shifts.js')).default; const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
const { loadShift } = await import('../../api/_lib/shift.js');
await init();
const call = async (body) => { let out; await shifts({ method: 'POST', headers: { authorization: 'Bearer ' + sign('ledger', { name: 'm' }) }, query: {}, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };
test('lean dip save returns only the tank; tank_avg averages the earlier closed shifts', async () => {
  for (const [no, o, c] of [[1, 1000, 1400], [2, 1400, 1700]]) {
    const sid = (await db.query(`INSERT INTO shifts (shift_date, shift_no, status, rates) VALUES ('2026-12-1${no}', 1, 'locked', '{"Petrol":100,"Diesel":90}'::jsonb) RETURNING id`)).rows[0].id;
    await db.query(`INSERT INTO shift_meters (shift_id, nozzle_id, opening, closing) VALUES ($1,1,$2,$3)`, [sid, o, c]);
  }
  const id = (await db.query(`INSERT INTO shifts (shift_date, shift_no, status, rates) VALUES ('2026-12-17', 1, 'draft', '{"Petrol":100,"Diesel":90}'::jsonb) RETURNING id`)).rows[0].id;
  await db.query(`INSERT INTO shift_dips (shift_id, tank, opening_litres) VALUES ($1,'T1',5000),($1,'T2',4000)`, [id]);
  const r = await call({ action: 'dip', id, tank: 'T1', dip: 142.5, litres: 11780, source: 'chart', lean: true });
  assert.equal(r.s, 200); assert.equal(r.d.lean, true); assert.equal(r.d.tank, 'T1'); assert.equal(r.d.dip, 142.5); assert.equal(r.d.litres, 11780); assert.equal(r.d.dips, undefined);
  const full = await loadShift(id);
  assert.equal(full.dips.find((x) => x.tank === 'T1').litres, 11780); assert.equal(full.tank_avg.T1, 350); assert.equal(full.tank_avg.T2, undefined);
});
