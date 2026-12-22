import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// Admin "Add machine": standard products by oil company, adding a fuel by hand, saving machines with layouts, copying a machine
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'machine-test'; delete process.env.ADMIN_PASSWORD;
const admin = (await import('../../api/admin.js')).default; const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
await init();
const H = { authorization: 'Bearer ' + sign('admin', {}) };
async function post(body) { let out; const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { out = { s: this.code, d: b }; } }; await admin({ method: 'POST', headers: H, query: {}, body }, res); return out; }
let pump, P;
test('setup: a pump of type IOCL with a petrol and a diesel tank, products are seeded', async () => {
  pump = (await db.query(`INSERT INTO pumps (code, name, settings) VALUES ('ksk','KSK','{"type":"IOCL"}'::jsonb) RETURNING id`)).rows[0].id;
  await db.query(`INSERT INTO pump_tanks (pump_id, name, fuel) VALUES ($1,'T1','Petrol'),($1,'T2','Diesel')`, [pump]);
  const r = await post({ action: 'seed_products', pump_id: pump });
  P = Object.fromEntries(r.d.products.map((p) => [p.name, p]));
  assert.ok(P['XP95'] && P['XP100'] && P['Xtra Green'] && P['CNG'] && P['Auto LPG'] && P['AdBlue']); assert.ok(!P['Power 99']);
  assert.equal(P.Petrol.active, true); assert.equal(P.XP95.active, false); assert.equal(P.CNG.tank_required, false);
  assert.equal((await post({ action: 'seed_products', pump_id: pump })).d.products.length, r.d.products.length);          // seeding twice adds nothing
});
test('a fuel added by hand is unique per pump and appears in the list', async () => {
  assert.equal((await post({ action: 'add_product', pump_id: pump, name: 'Power 99', base_type: 'Petrol', rate: 112 })).s, 200);
  assert.equal((await post({ action: 'add_product', pump_id: pump, name: 'power 99', base_type: 'Petrol', rate: 112 })).s, 400);
  assert.equal((await post({ action: 'add_product', pump_id: pump, name: 'Nofuel', base_type: 'Petrol', rate: 0 })).s, 400);
});
test('a machine with two petrol nozzles on side A and petrol + diesel on side B is saved with codes, and a nozzle without a tank is refused', async () => {
  const nz = (side, slot, name, product_id, own = true, extra = {}) => ({ side, slot, name, product_id, has_own_meter: own, opening_reading: own ? 100 + slot : null, ...extra });
  const body = { action: 'save_machine', pump_id: pump, name: 'Machine 1', brand: 'Gilbarco', layout_id: 'each2', nozzles: [nz('A', 0, 'Petrol 1', P.Petrol.id), nz('A', 1, 'Petrol 2', P.Petrol.id), nz('B', 0, 'Petrol 3', P.Petrol.id), nz('B', 1, 'Diesel 1', P.Diesel.id)] };
  const r = await post(body); assert.equal(r.s, 200);
  const m = r.d.machines[0]; assert.equal(m.nozzles.length, 4); assert.deepEqual(m.nozzles.map((n) => n.code), ['M1-A-1', 'M1-A-2', 'M1-B-1', 'M1-B-2']);
  assert.equal(m.meters.length, 4);
  await post({ action: 'set_product_active', id: P['Auto LPG'].id, active: true });
  const noTank = await post({ ...body, name: 'M2', nozzles: [nz('A', 0, 'X', P['Auto LPG'].id)] }); assert.equal(noTank.s, 400); assert.match(noTank.d.error, /needs a tank/);
  assert.equal((await post({ ...body, nozzles: [nz('A', 0, 'P', P.Petrol.id, true, { opening_reading: null })] })).s, 400);                // own meter needs an opening reading
  assert.equal((await post({ ...body, nozzles: [nz('A', 4, 'P', P.Petrol.id)] })).s, 400);                                                      // max 4 per side
  assert.equal((await post({ ...body, nozzles: [nz('A', 0, 'P', P.XP95.id)] })).s, 400);                                                        // a product the pump does not sell
});
test('master + satellite: the satellite has no meter and needs a master; copy keeps the layout and clears readings', async () => {
  const sat = await post({ action: 'save_machine', pump_id: pump, name: 'Truck', layout_id: 'truck', nozzles: [
    { side: 'A', slot: 0, name: 'Diesel 1', product_id: P.Diesel.id, has_own_meter: true, opening_reading: 5 },
    { side: 'A', slot: 1, name: 'Diesel 2', product_id: P.Diesel.id, has_own_meter: false, master_slot: 'A1' }] });
  assert.equal(sat.s, 200); const truck = sat.d.machines.find((m) => m.name === 'Truck'); assert.equal(truck.nozzles[1].has_own_meter, false); assert.equal(truck.nozzles[1].master_slot, 'A1');
  const c = await post({ action: 'copy_machine', id: truck.id }); assert.equal(c.s, 200);
  const copy = c.d.machines.find((m) => m.name === 'Truck (copy)'); assert.equal(copy.nozzles.length, 2); assert.equal(copy.nozzles[0].opening_reading, null); assert.equal(copy.layout_id, 'truck');
  assert.equal(c.d.machines.length, 3);
});
