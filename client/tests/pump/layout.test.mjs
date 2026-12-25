import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// The shift flow reads the nozzles, tanks and shifts a day from the pump's setup; a pump with no setup keeps the built-in layout
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'layout-test'; delete process.env.ADMIN_PASSWORD;
const shifts = (await import('../../api/shifts.js')).default; const admin = (await import('../../api/admin.js')).default; const rates = (await import('../../api/rates.js')).default;
const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
const { NOZZLES, TANKS, LAYOUT } = await import('../../shared/pump.js'); const { forgetLayout } = await import('../../api/_lib/layout.js');
await init();
const run = async (h, user, method, body, q = {}) => { let out; await h({ method, headers: { authorization: 'Bearer ' + sign(user.role, user.extra || {}) }, query: q, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };
const adm = (body) => run(admin, { role: 'admin' }, 'POST', body);
let pump, P;
const as = (id) => ({ role: 'ledger', extra: { name: 'm', pump: id } });

test('a pump with no machines set up keeps the built-in two nozzles and two shifts', async () => {
  pump = (await db.query(`INSERT INTO pumps (code, name, settings) VALUES ('ksk','KSK','{"type":"IOCL"}'::jsonb) RETURNING id`)).rows[0].id;
  await db.query(`INSERT INTO pump_tanks (pump_id, name, fuel, capacity_litres) VALUES ($1,'Petrol tank','Petrol',20000),($1,'Diesel tank','Diesel',15000)`, [pump]);
  const r = await run(rates, as(pump), 'GET', null, { settings: 1 });
  assert.equal(r.s, 200); assert.equal(r.d.layout.nozzles.length, 0);
  assert.deepEqual(NOZZLES.map((n) => n.id), [1, 2]); assert.deepEqual(TANKS.map((t) => t.id), ['T1', 'T2']); assert.equal(LAYOUT.shifts, 2);
});

test('after a machine is set up, nozzles come from it with their own opening readings; 8-hour shifts give three a day', async () => {
  P = Object.fromEntries((await adm({ action: 'seed_products', pump_id: pump })).d.products.map((p) => [p.name, p]));
  const nz = (side, slot, name, prod, o) => ({ side, slot, name, product_id: prod.id, has_own_meter: true, opening_reading: o });
  assert.equal((await adm({ action: 'save_machine', pump_id: pump, name: 'Gilbarco', layout_id: 'each2', nozzles: [nz('A', 0, 'Petrol 1', P.Petrol, 500), nz('A', 1, 'Diesel 1', P.Diesel, 9000), nz('B', 0, 'Petrol 2', P.Petrol, 700)] })).s, 200);
  assert.equal((await adm({ action: 'save_machine', pump_id: pump, name: 'Wayne', layout_id: 'one', nozzles: [nz('A', 0, 'Diesel 2', P.Diesel, 4000)] })).s, 200);
  const det = (await adm({ action: 'seed_products', pump_id: pump })).d;
  assert.equal((await adm({ action: 'save_settings', id: pump, settings: { ...det.pump.settings, shift_hours: 8 } })).s, 200);
  forgetLayout();
  const r = await run(rates, as(pump), 'GET', null, { settings: 1 });
  assert.equal(r.d.layout.shifts, 3); assert.equal(r.d.layout.nozzles.length, 4);
  assert.deepEqual(r.d.layout.nozzles.map((n) => [n.label, n.fuel, n.machine, n.machine_name]), [['Petrol 1', 'Petrol', 1, 'Gilbarco'], ['Diesel 1', 'Diesel', 1, 'Gilbarco'], ['Petrol 2', 'Petrol', 1, 'Gilbarco'], ['Diesel 2', 'Diesel', 2, 'Wayne']]);
  assert.ok(r.d.layout.nozzles.every((n) => n.id >= 1000));
  const s = await run(shifts, as(pump), 'POST', { action: 'start' }); assert.equal(s.s, 201);
  assert.equal(s.d.meters.length, 4); assert.deepEqual(s.d.meters.map((m) => m.opening), [500, 9000, 700, 4000]);
  assert.equal(s.d.dips.length, 2);
  assert.equal(s.d.summary.machines.length, 2); assert.equal(s.d.summary.meters.length, 4);
});

test('the day has three shifts: after shift 3 comes shift 1 of the next day', async () => {
  const { shiftAfter } = await import('../../api/_lib/shift.js');
  assert.deepEqual(shiftAfter('2026-12-20', 1), { date: '2026-12-20', no: 2 }); assert.deepEqual(shiftAfter('2026-12-20', 2), { date: '2026-12-20', no: 3 });
  assert.deepEqual(shiftAfter('2026-12-20', 3), { date: '2026-12-21', no: 1 });
  const bad = await run(shifts, as(pump), 'POST', { action: 'start', date: '2026-12-25', shift_no: 4 }); assert.notEqual(bad.s, 201);
});

test('a login without a pump still gets the built-in layout', async () => {
  const r = await run(rates, { role: 'ledger', extra: { name: 'm' } }, 'GET', null, {});
  assert.equal(r.s, 200); assert.deepEqual(NOZZLES.map((n) => n.id), [1, 2]); assert.equal(LAYOUT.shifts, 2);
});

test('a tank added after the shift began still gets its row, so its opening stock and dip can be saved', async () => {
  const open = (await db.query(`SELECT id FROM shifts WHERE status <> 'locked' ORDER BY id DESC LIMIT 1`)).rows[0].id;
  await db.query(`INSERT INTO pump_tanks (pump_id, name, fuel, capacity_litres) VALUES ($1,'Extra tank','Diesel',10000)`, [pump]);
  forgetLayout();
  const g = await run(shifts, as(pump), 'GET', null, { id: String(open) });
  assert.equal(g.s, 200); assert.equal(g.d.dips.length, 3);
  const tank = g.d.dips.find((d) => d.opening_litres == null).tank;
  const w = await run(shifts, as(pump), 'POST', { action: 'dip', id: open, tank, opening_litres: 1200, dip: 100, litres: 900 });
  assert.equal(w.s, 200); assert.equal(w.d.dips.find((d) => d.tank === tank).opening_litres, 1200);
});

test('a new tank with no earlier stock takes its first reading as the opening stock (assumed) until the real figure is typed', async () => {
  const open = (await db.query(`SELECT id FROM shifts WHERE status <> 'locked' ORDER BY id DESC LIMIT 1`)).rows[0].id;
  await db.query(`UPDATE shift_dips SET opening_litres=NULL, opening_source=NULL WHERE shift_id=$1`, [open]);
  const t = (await db.query('SELECT tank FROM shift_dips WHERE shift_id=$1 LIMIT 1', [open])).rows[0].tank;
  const r = await run(shifts, as(pump), 'POST', { action: 'dip', id: open, tank: t, dip: 50, litres: 800, lean: true });
  assert.equal(r.d.opening_litres, 800); assert.equal(r.d.opening_source, 'assumed');
  const r2 = await run(shifts, as(pump), 'POST', { action: 'dip', id: open, tank: t, opening_litres: 1000 });
  assert.equal(r2.d.dips.find((d) => d.tank === t).opening_litres, 1000);
});

test('the tag printed on each meter\'s display is saved on the machine screen and sent with the layout', async () => {
  const det = (await adm({ action: 'seed_products', pump_id: pump })).d;
  const nz = det.machines.flatMap((m) => m.nozzles)[0];
  const r = await adm({ action: 'set_nozzle_tag', id: nz.id, tag: ' 2n ' });
  assert.equal(r.s, 200); assert.equal(r.d.machines.flatMap((m) => m.nozzles).find((n) => n.id === nz.id).meter_tag, '2N');
  forgetLayout();
  const l = await run(rates, as(pump), 'GET', null, { settings: 1 });
  assert.equal(l.d.layout.nozzles.find((n) => n.id === 1000 + nz.id).tag, '2N');
});
