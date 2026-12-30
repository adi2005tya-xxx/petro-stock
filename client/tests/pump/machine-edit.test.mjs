import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// The admin can edit a meter of a machine (name, opening reading) and wipe all past shifts with a typed confirmation
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'edit-test'; delete process.env.ADMIN_PASSWORD;
const admin = (await import('../../api/admin.js')).default;
const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
await init();
const adm = async (body) => { let out; await admin({ method: 'POST', headers: { authorization: 'Bearer ' + sign('admin', {}) }, query: {}, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };

test('a meter can be renamed and given an opening reading and a display tag', async () => {
  const pump = (await db.query(`INSERT INTO pumps (code, name, settings) VALUES ('ed','Ed','{"type":"IOCL"}'::jsonb) RETURNING id`)).rows[0].id;
  await db.query(`INSERT INTO pump_tanks (pump_id, name, fuel, capacity_litres) VALUES ($1,'Petrol tank','Petrol',20000)`, [pump]);
  const P = Object.fromEntries((await adm({ action: 'seed_products', pump_id: pump })).d.products.map((p) => [p.name, p]));
  assert.equal((await adm({ action: 'save_machine', pump_id: pump, name: 'GVR', layout_id: 'one', nozzles: [{ side: 'A', slot: 0, name: 'Petrol 1', product_id: P.Petrol.id, has_own_meter: true, opening_reading: 100 }] })).s, 200);
  const nz = (await adm({ action: 'seed_products', pump_id: pump })).d.machines.flatMap((m) => m.nozzles)[0];
  const r = await adm({ action: 'update_nozzle', id: nz.id, name: 'Petrol A', opening_reading: 1234.5 });
  const got = r.d.machines.flatMap((m) => m.nozzles).find((n) => n.id === nz.id);
  assert.equal(got.name, 'Petrol A'); assert.equal(got.opening_reading, 1234.5);
  const t = await adm({ action: 'set_nozzle_tag', id: nz.id, tag: ' 2n ' });
  assert.equal(t.d.machines.flatMap((m) => m.nozzles).find((n) => n.id === nz.id).meter_tag, '2N');
});

test('clearing all past shifts needs the typed words and keeps customers and their ledger', async () => {
  await db.query(`INSERT INTO shifts (shift_date, shift_no, status, rates) VALUES ('2026-12-01', 1, 'locked', '{"Petrol":100,"Diesel":90}'::jsonb), ('2026-12-01', 2, 'draft', '{"Petrol":100,"Diesel":90}'::jsonb)`);
  const c = (await db.query(`INSERT INTO customers (name) VALUES ('Ram') RETURNING id`)).rows[0].id;
  await db.query(`INSERT INTO ledger (customer_id, kind, amount, by_role, shift_id, confirmed_at) VALUES ($1,'debt',100,'sales',(SELECT id FROM shifts LIMIT 1), now())`, [c]);
  assert.notEqual((await adm({ action: 'clear_all_shifts', confirm: 'yes' })).s, 200);
  const d = await adm({ action: 'clear_all_shifts', confirm: 'CLEAR ALL SHIFTS' });
  assert.equal(d.s, 200); assert.equal(d.d.cleared, 2);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM shifts')).rows[0].n, 0);
  const l = (await db.query('SELECT shift_id, confirmed_at FROM ledger')).rows[0]; assert.equal(l.shift_id, null); assert.equal(l.confirmed_at, null);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM customers')).rows[0].n, 1);
});

test('a shift started under the wrong number can be moved one shift ahead, with its collections', async () => {
  await db.query(`INSERT INTO shifts (shift_date, shift_no, status, rates) VALUES ('2026-12-10', 1, 'draft', '{"Petrol":100,"Diesel":90}'::jsonb), ('2026-12-10', 2, 'draft', '{"Petrol":100,"Diesel":90}'::jsonb)`);
  assert.notEqual((await adm({ action: 'move_shift', date: '2026-12-10', no: 1, to_date: '2026-12-10', to_no: 2 })).s, 200);          // taken
  const r = await adm({ action: 'move_shift', date: '2026-12-10', no: 2, to_date: '2026-12-11', to_no: 1 });
  assert.equal(r.s, 200);
  const rows = (await db.query(`SELECT to_char(shift_date,'YYYY-MM-DD') AS d, shift_no AS n FROM shifts ORDER BY shift_date, shift_no`)).rows;
  assert.deepEqual(rows, [{ d: '2026-12-10', n: 1 }, { d: '2026-12-11', n: 1 }]);
});
