import { query, tx } from './db.js';
import { BRANDS, BASE_TYPES, UNIT_FOR, UNITS, NEEDS_TANK, MAX_PER_SIDE, standardProducts, nozzleCode } from '../../shared/machine.js';
import { DEFAULT_RATES } from '../../shared/pump.js';
import { mergeSettings } from '../../shared/brand.js';

// Admin "Add machine": the pump's products (fuels sold), and saving / copying a machine with its nozzles.
// Changes apply from the next shift: every row keeps an effective-from date, closed shifts keep the setup they were closed with (used in the next step of this work).
export const MACHINE_ACTIONS = new Set(['seed_products', 'set_product_active', 'add_product', 'save_machine', 'copy_machine']);
const txt = (v, max = 80) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const bad = (error, code = 400) => ({ code, body: { error } });
const nOrNull = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : NaN; };

async function pumpOf(id) { return (await query('SELECT id, settings FROM pumps WHERE id=$1', [Number(id)])).rows[0] || null; }

async function seed(pump) {
  if ((await query('SELECT 1 FROM pump_products WHERE pump_id=$1 LIMIT 1', [pump.id])).rows.length) return;
  const company = mergeSettings(pump.settings).type;
  for (const [name, base] of standardProducts(company)) {
    const always = name === 'Petrol' || name === 'Diesel', rate = DEFAULT_RATES[name] ?? null;
    const r = await query('INSERT INTO pump_products (pump_id, name, base_type, unit, rate, tank_required, is_custom, active) VALUES ($1,$2,$3,$4,$5,$6,false,$7) ON CONFLICT DO NOTHING RETURNING id', [pump.id, name, base, UNIT_FOR[base], rate, !!NEEDS_TANK[base], always]);
    if (r.rows[0] && rate != null) await query('INSERT INTO pump_product_rates (product_id, rate) VALUES ($1,$2)', [r.rows[0].id, rate]);
  }
}

async function firstTank(pumpId, base) { return (await query('SELECT id FROM pump_tanks WHERE pump_id=$1 AND fuel=$2 ORDER BY id LIMIT 1', [pumpId, base])).rows[0]?.id ?? null; }

export async function machineAction(b) {
  switch (b.action) {
    case 'seed_products': {
      const p = await pumpOf(b.pump_id); if (!p) return bad('Pump not found', 404);
      await seed(p); return { body: { ok: true }, pump: p.id };
    }
    case 'set_product_active': {
      const r = await query('UPDATE pump_products SET active=$2 WHERE id=$1 RETURNING pump_id', [Number(b.id), b.active === true]);
      return r.rows[0] ? { body: { ok: true }, pump: r.rows[0].pump_id } : bad('Product not found', 404);
    }
    case 'add_product': {                                                     // "+ Add fuel manually": name, base type, unit, rate, tank
      const p = await pumpOf(b.pump_id); if (!p) return bad('Pump not found', 404);
      const name = txt(b.name, 40); if (!name) return bad('Enter the fuel name');
      if (!BASE_TYPES.includes(b.base_type)) return bad('Choose the base type');
      const unit = UNITS.includes(b.unit) ? b.unit : UNIT_FOR[b.base_type];
      const rate = nOrNull(b.rate); if (rate === null || Number.isNaN(rate) || !(rate > 0)) return bad('Enter the rate per unit');
      if ((await query('SELECT 1 FROM pump_products WHERE pump_id=$1 AND lower(name)=lower($2)', [p.id, name])).rows.length) return bad('A fuel with this name already exists');
      const need = !!NEEDS_TANK[b.base_type];
      let tank = b.tank_id ? Number(b.tank_id) : null;
      if (tank && !(await query('SELECT 1 FROM pump_tanks WHERE id=$1 AND pump_id=$2 AND fuel=$3', [tank, p.id, b.base_type])).rows.length) return bad('Choose a tank of the same type');
      if (!tank && b.new_tank && need) {
        const cap = nOrNull(b.new_tank.capacity_litres); if (Number.isNaN(cap)) return bad('Invalid tank capacity');
        tank = (await query('INSERT INTO pump_tanks (pump_id, name, fuel, capacity_litres) VALUES ($1,$2,$3,$4) RETURNING id', [p.id, txt(b.new_tank.name, 40) || `${name} tank`, b.base_type, cap])).rows[0].id;
      }
      if (need && !tank && !(await firstTank(p.id, b.base_type))) return bad('This fuel needs a tank: choose one or add a new tank');
      const r = await query('INSERT INTO pump_products (pump_id, name, base_type, unit, rate, tank_required, is_custom, active) VALUES ($1,$2,$3,$4,$5,$6,true,true) RETURNING id', [p.id, name, b.base_type, unit, rate, need]);
      await query('INSERT INTO pump_product_rates (product_id, rate) VALUES ($1,$2)', [r.rows[0].id, rate]);
      return { body: { ok: true, product_id: r.rows[0].id, tank_id: tank }, pump: p.id };
    }
    case 'save_machine': return saveMachine(b);
    case 'copy_machine': {
      const m = (await query('SELECT * FROM pump_machines WHERE id=$1', [Number(b.id)])).rows[0]; if (!m) return bad('Machine not found', 404);
      const ns = (await query('SELECT * FROM pump_nozzles WHERE machine_id=$1 ORDER BY side, slot', [m.id])).rows;
      return saveMachine({ pump_id: m.pump_id, name: `${m.name} (copy)`, brand: m.brand, layout_id: m.layout_id,
        nozzles: ns.map((n) => ({ side: n.side, slot: n.slot, name: n.name, product_id: n.product_id, tank_id: n.tank_id, has_own_meter: n.has_own_meter, master_slot: n.master_slot, opening_reading: null })), copy: true });
    }
    default: return null;
  }
}

async function saveMachine(b) {
  const p = await pumpOf(b.pump_id); if (!p) return bad('Pump not found', 404);
  const name = txt(b.name, 40); if (!name) return bad('Enter the machine name');
  const brand = BRANDS.includes(b.brand) ? b.brand : null;
  const list = Array.isArray(b.nozzles) ? b.nozzles : [];
  if (!list.length) return bad('Add at least one nozzle');
  const seen = new Set(), count = { A: 0, B: 0 };
  const products = new Map((await query('SELECT id, name, base_type, tank_required, active FROM pump_products WHERE pump_id=$1', [p.id])).rows.map((r) => [r.id, r]));
  const tanks = new Map((await query('SELECT id, fuel FROM pump_tanks WHERE pump_id=$1', [p.id])).rows.map((r) => [r.id, r]));
  const rows = [];
  for (const n of list) {
    const side = n.side === 'B' ? 'B' : 'A', slot = Number(n.slot);
    if (!Number.isInteger(slot) || slot < 0 || slot >= MAX_PER_SIDE) return bad(`At most ${MAX_PER_SIDE} nozzles per side`);
    if (seen.has(side + slot)) return bad('Two nozzles share one place'); seen.add(side + slot); count[side]++;
    const prod = products.get(Number(n.product_id));
    const label = `${side}${slot + 1}`;
    if (!prod || !prod.active) return bad(`Nozzle ${label}: choose a fuel`);
    let tank = n.tank_id ? Number(n.tank_id) : null;
    if (tank && !(tanks.get(tank) && tanks.get(tank).fuel === prod.base_type)) return bad(`Nozzle ${label}: choose a tank of the same type as the fuel`);
    if (!tank && prod.tank_required) tank = await firstTank(p.id, prod.base_type);
    if (!tank && prod.tank_required) return bad(`Nozzle ${label}: ${prod.name} needs a tank. Add a tank first.`);
    const own = n.has_own_meter !== false;
    const opening = nOrNull(n.opening_reading);
    if (Number.isNaN(opening)) return bad(`Nozzle ${label}: invalid opening reading`);
    if (own && opening === null && !b.copy) return bad(`Nozzle ${label}: enter the opening meter reading`);
    rows.push({ side, slot, name: txt(n.name, 40) || `${prod.base_type} ${slot + 1}`, product_id: prod.id, base: prod.base_type, tank, own, opening: own ? opening : null, master_slot: !own && /^[AB][1-4]$/.test(String(n.master_slot || '')) ? n.master_slot : null });
  }
  if (count.A > MAX_PER_SIDE || count.B > MAX_PER_SIDE) return bad(`At most ${MAX_PER_SIDE} nozzles per side`);
  const sat = rows.find((r) => !r.own && !r.master_slot && !rows.some((m) => m.own)); if (sat) return bad('A nozzle without its own meter needs a master nozzle');
  rows.sort((a, c) => (a.side + a.slot).localeCompare(c.side + c.slot));

  const id = await tx(async (q) => {
    const pos = (await q('SELECT COALESCE(MAX(position),-1)+1 AS p FROM pump_machines WHERE pump_id=$1', [p.id])).rows[0].p;
    const mid = (await q('INSERT INTO pump_machines (pump_id, name, position, brand, layout_id) VALUES ($1,$2,$3,$4,$5) RETURNING id', [p.id, name, pos, brand, txt(b.layout_id, 20) || null])).rows[0].id;
    let order = 0;
    for (const r of rows) {
      await q('INSERT INTO pump_nozzles (pump_id, machine_id, side, slot, code, name, product_id, tank_id, has_own_meter, master_slot, opening_reading) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
        [p.id, mid, r.side, r.slot, nozzleCode(pos + 1, r.side, r.slot), r.name, r.product_id, r.tank, r.own, r.master_slot, r.opening]);
      // the plain meter list (used on reports and the sign-in page) keeps working for petrol and diesel
      if (r.own && (r.base === 'Petrol' || r.base === 'Diesel')) await q('INSERT INTO pump_meters (pump_id, machine_id, name, fuel, tank_id, position) VALUES ($1,$2,$3,$4,$5,$6)', [p.id, mid, r.name, r.base, r.tank, order++]);
    }
    return mid;
  });
  return { body: { ok: true, machine_id: id }, pump: p.id };
}
