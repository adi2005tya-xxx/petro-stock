import { query } from './db.js';
import { applyLayout, shiftsPerDay } from '../../shared/pump.js';
import { mergeSettings } from '../../shared/brand.js';

// The pump's setup as the shift flow uses it: its nozzles (own-meter petrol and diesel nozzles), the tanks, and how many shifts a day.
// Runtime ids are kept apart from the built-in ones: nozzle 1000+id, tank "K"+id, so earlier closed shifts never clash.
// A pump with no machines set up returns null: the built-in layout stays.
const KEEP = new Map();
export async function layoutOf(pumpId) {
  const p = (await query('SELECT settings FROM pumps WHERE id=$1', [pumpId])).rows[0];
  if (!p) return null;
  const set = mergeSettings(p.settings);
  const rows = (await query(`SELECT n.id, n.side, n.slot, n.name, n.code, n.opening_reading::float8 AS opening, n.meter_tag, n.tank_id, m.name AS machine_name, p.base_type AS fuel, p.name AS product
    FROM pump_nozzles n JOIN pump_machines m ON m.id = n.machine_id JOIN pump_products p ON p.id = n.product_id
    WHERE n.pump_id=$1 AND n.active AND n.has_own_meter AND p.base_type IN ('Petrol','Diesel') ORDER BY m.position, m.id, n.side, n.slot`, [pumpId])).rows;
  const tanks = (await query(`SELECT id, name, fuel, capacity_litres::float8 AS cap FROM pump_tanks WHERE pump_id=$1 AND fuel IN ('Petrol','Diesel') ORDER BY id`, [pumpId])).rows;
  const out = { shifts: shiftsPerDay(set.shift_hours), shift_hours: set.shift_hours };
  if (!rows.length) return { ...out, nozzles: [], tanks: [] };
  const names = [...new Set(rows.map((r) => r.machine_name))];
  const firstTank = (f) => (tanks.find((t) => t.fuel === f) || {}).id;
  out.nozzles = rows.map((r) => { const tk = r.tank_id || firstTank(r.fuel); return { id: 1000 + r.id, label: r.name, code: r.code, fuel: r.fuel, side: r.side, slot: r.slot, tank: tk ? 'K' + tk : null, machine: names.indexOf(r.machine_name) + 1, machine_name: r.machine_name, opening: r.opening, tag: r.meter_tag || null }; });
  out.tanks = tanks.map((t) => ({ id: 'K' + t.id, label: t.name, fuel: t.fuel, capacity: t.cap || 20000, height: 250 }));
  return out;
}
// Called at the start of a request that works with shifts: switches this server's NOZZLES / TANKS to the signed-in pump's setup (kept 20 s).
export async function useLayout(user) {
  const id = user && Number(user.pump);
  if (!id) { applyLayout(null); return null; }
  let hit = KEEP.get(id);
  if (!hit || Date.now() - hit.t >= 20000) { hit = { t: Date.now(), l: await layoutOf(id) }; KEEP.set(id, hit); }
  applyLayout(hit.l);
  return hit.l;
}
export const forgetLayout = () => KEEP.clear();
