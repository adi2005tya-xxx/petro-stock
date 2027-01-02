import { query } from './db.js';
import { NOZZLES, TANKS, FUELS, DEFAULT_RATES, ASSUMED_OPENINGS, ASSUMED_STOCK, LAYOUT } from '../../shared/pump.js';

export const r2 = (n) => Math.round(n * 100) / 100;
export const r3 = (n) => Math.round(n * 1000) / 1000;
const sum = (a, f) => a.reduce((s, x) => s + (f(x) || 0), 0);
export const numOrNull = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : NaN; };

export const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const addDay = (d) => new Date(new Date(d + 'T00:00:00Z').getTime() + 86400e3).toISOString().slice(0, 10);

const SHIFT_COLS = `id, to_char(shift_date,'YYYY-MM-DD') AS shift_date, shift_no, status, rates, price_changed, prices_confirmed,
  opened_by, locked_by, locked_at, summary, next_crew, created_at, crew_default, crew_att`;

// What the next shift should look like (date, number, rates, opening readings, opening stock), from the last closed shift.
export async function nextInfo() {
  const last = (await query(`SELECT ${SHIFT_COLS} FROM shifts WHERE status='locked' ORDER BY shift_date DESC, shift_no DESC LIMIT 1`)).rows[0];
  const out = { date: todayIST(), no: 1, rates: DEFAULT_RATES, openings: {}, opening_litres: {}, prev_litres: {}, first: !last };
  // the opening reading typed when the machine was set up is the starting point for a nozzle that has no closed shift yet
  const setup = () => { for (const n of NOZZLES) if (out.openings[n.id] == null) out.openings[n.id] = n.opening ?? ASSUMED_OPENINGS[n.id] ?? null; for (const t of TANKS) if (out.opening_litres[t.id] == null) out.opening_litres[t.id] = ASSUMED_STOCK[t.id] ?? null; };
  if (!last) { setup(); return out; }     // first shift: assume a starting point for now
  Object.assign(out, shiftAfter(last.shift_date, last.shift_no));
  out.rates = last.rates;
  for (const m of (await query('SELECT nozzle_id, closing::float8 AS closing, opening::float8 AS opening FROM shift_meters WHERE shift_id=$1', [last.id])).rows) {
    out.openings[m.nozzle_id] = m.closing; out.prev_litres[m.nozzle_id] = m.closing != null && m.opening != null ? r3(m.closing - m.opening) : null;
  }
  for (const d of (await query('SELECT tank, litres::float8 AS litres FROM shift_dips WHERE shift_id=$1', [last.id])).rows) out.opening_litres[d.tank] = d.litres;
  setup();
  return out;
}

// the usual testing litres: one value for the pump, and a value for any nozzle that differs
export async function testingDefaults() {
  const def = (await query('SELECT default_litres::float8 AS d FROM testing_settings ORDER BY pump_id LIMIT 1')).rows[0];
  const d = def ? def.d : 5, per = {};
  for (const r of (await query('SELECT nozzle_id, litres::float8 AS litres FROM test_defaults')).rows) per[r.nozzle_id] = r.litres;
  return { default_litres: d, nozzles: Object.fromEntries(NOZZLES.map((n) => [n.id, per[n.id] ?? d])) };
}
// ---- workers on the shift (attendance): the owner's default headcount for Day and Night, copied onto each new shift so a later change never touches old ones ----
export async function crewCounts() {
  const r = (await query('SELECT day_count, night_count FROM crew_settings WHERE id=1')).rows[0];
  return { day: r ? r.day_count : 2, night: r ? r.night_count : 2 };
}
// The owner's default for who handles what: worker box 1 takes Petrol, box 2 takes Diesel (by product), or box i takes the machines listed (by machine).
export async function crewRule() {
  const r = (await query('SELECT rule FROM crew_settings WHERE id=1')).rows[0];
  const rule = r && r.rule;
  if (rule && rule.mode === 'none') return null;                                                  // the owner switched it off
  if (rule && ['product', 'machine'].includes(rule.mode) && Array.isArray(rule.rows) && rule.rows.some((x) => x && x.targets && x.targets.length)) return rule;
  const products = [...new Set(NOZZLES.map((n) => n.fuel))];                                       // nothing saved: worker 1 = the first product (Petrol, MS), worker 2 = the second (Diesel, HSD)
  return products.length >= 2 ? { mode: 'product', rows: products.map((p) => ({ targets: [p] })), isDefault: true } : null;
}
const nozzleTarget = (rule, n) => (rule.mode === 'product' ? n.fuel : String(n.machine));
// puts the right worker on every nozzle from the boxes (the manager no longer picks them one by one)
export async function applyCrewRule(shiftId, slots) {
  const rule = await crewRule(); if (!rule) return false;
  for (const n of NOZZLES) {
    const i = rule.rows.findIndex((row) => row && (row.targets || []).map(String).includes(nozzleTarget(rule, n)));
    if (i < 0) continue;
    const w = slots && Number(slots[i]) > 0 ? Number(slots[i]) : null;
    await query('UPDATE shift_meters SET worker_id=$3 WHERE shift_id=$1 AND nozzle_id=$2', [shiftId, n.id, w]);
  }
  return true;
}
// what the rule says, in words, for the Salesperson step: [{ box, targets: ['Petrol'] }]
export async function crewAssign() {
  const rule = await crewRule(); if (!rule) return null;
  const label = (t) => (rule.mode === 'machine' ? ((NOZZLES.find((n) => String(n.machine) === String(t)) || {}).machine_name || 'Machine ' + t) : t);
  return { mode: rule.mode, rows: rule.rows.map((r, i) => ({ box: i + 1, targets: ((r && r.targets) || []).map(label) })).filter((r) => r.targets.length) };
}
export const crewDefaultFor = (no, c) => (Number(no) === 1 ? c.day : c.night);
const presentIds = (att) => [...(att.slots || []).filter((x) => x > 0), ...(att.extra || [])].map(Number);          // every box with a name counts, the same person in two boxes counts twice
// what the Salesperson step shows: the boxes, the extra workers, and whether the manager has confirmed them
async function crewOf(s) {
  const def = s.crew_default ?? crewDefaultFor(s.shift_no, await crewCounts());
  if (s.status === 'locked') {
    const rows = (await query('SELECT a.worker_id, a.extra, w.name FROM shift_attendance a JOIN workers w ON w.id=a.worker_id WHERE a.shift_id=$1 ORDER BY a.extra, w.name', [s.id])).rows;
    return { default: s.crew_default ?? null, present: rows.length, extra: Math.max(0, rows.length - (s.crew_default ?? rows.length)), names: rows.map((r) => r.name), recorded: !!s.crew_att };
  }
  let att = s.crew_att, prefilled = false;
  if (!att) {                                       // nothing saved yet: offer the workers chosen as "Next shift workers" last time, to be checked and confirmed
    const last = (await query(`SELECT next_crew FROM shifts WHERE status='locked' AND (shift_date, shift_no) < ($1::date, $2) ORDER BY shift_date DESC, shift_no DESC LIMIT 1`, [s.shift_date, s.shift_no])).rows[0];
    const nc = (last && last.next_crew) || {}, keys = Object.keys(nc), people = keys.some((k) => /^p\d+$/.test(k));
    const ids = people ? keys.filter((k) => /^p\d+$/.test(k)).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))).map((k) => Number(nc[k])).filter(Boolean) : [...new Set(keys.sort((a, b) => a - b).map((k) => Number(nc[k])).filter(Boolean))];
    const ok = ids.length ? new Set((await query('SELECT id FROM workers WHERE id = ANY($1::int[]) AND active', [ids])).rows.map((r) => r.id)) : new Set();
    const pre = ids.filter((i) => ok.has(i));
    att = { slots: Array.from({ length: def }, (_, i) => pre[i] ?? null), extra: pre.slice(def), confirmed: false }; prefilled = pre.length > 0;
  }
  const slots = Array.from({ length: def }, (_, i) => (att.slots || [])[i] ?? null);
  const present = presentIds({ slots, extra: att.extra || [] }).length;
  const nextNo = Number(s.shift_no) < LAYOUT.shifts ? Number(s.shift_no) + 1 : 1;
  return { assign: await crewAssign(), default: def, nextDefault: crewDefaultFor(nextNo, await crewCounts()), slots, extra: att.extra || [], confirmed: !!att.confirmed, prefilled, present, extraCount: Math.max(0, present - def), complete: slots.every((x) => x !== null) && present >= 1 };
}
// at closing: the attendance is written down (rows for the report, a history line when it changed). Returns a remark when something is missing.
export async function saveAttendance(id, user, reason) {
  const s = (await query('SELECT crew_default, crew_att FROM shifts WHERE id=$1', [id])).rows[0];
  if (!s || s.crew_default == null) return null;                                           // a shift started before this feature: nothing to record
  const att = s.crew_att; const remarks = [];
  const ids = att ? presentIds(att) : [];
  const before = (await query('SELECT w.name, a.extra FROM shift_attendance a JOIN workers w ON w.id=a.worker_id WHERE a.shift_id=$1 ORDER BY w.name', [id])).rows;
  await query('DELETE FROM shift_attendance WHERE shift_id=$1', [id]);
  const inSlots = att ? (att.slots || []).filter((x) => x > 0).length : 0;
  for (let i = 0; i < ids.length; i++) await query('INSERT INTO shift_attendance (shift_id, worker_id, extra) VALUES ($1,$2,$3)', [id, ids[i], i >= inSlots]);
  const after = (await query('SELECT w.name, a.extra FROM shift_attendance a JOIN workers w ON w.id=a.worker_id WHERE a.shift_id=$1 ORDER BY w.name', [id])).rows;
  if (JSON.stringify(before) !== JSON.stringify(after)) await query('INSERT INTO attendance_log (shift_id, by_name, role, reason, before, after) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb)', [id, user.name || null, user.role, reason || null, JSON.stringify(before), JSON.stringify(after)]);
  if (!att) remarks.push('Attendance was not entered for this shift.');
  else {
    const empty = (att.slots || []).filter((x) => x === null || x === undefined).length;
    if (empty) remarks.push(`Attendance: ${empty} worker box${empty === 1 ? ' was' : 'es were'} left empty.`);
    if (!ids.length) remarks.push('Attendance: nobody was marked present.');
    else if (!att.confirmed) remarks.push('Attendance: the worker names were not confirmed.');
  }
  return { remarks, present: ids.length, default: s.crew_default, names: after.map((r) => r.name) };
}
export async function loadShift(id) {
  const s = (await query(`SELECT ${SHIFT_COLS} FROM shifts WHERE id=$1`, [id])).rows[0];
  if (!s) return null;
  if (s.status !== 'locked') {         // a shift that began before the pump's setup changed: give the new nozzles and tanks their rows, so the steps can be completed
    const have = (await query('SELECT (SELECT count(*)::int FROM shift_meters WHERE shift_id=$1) AS m, (SELECT count(*)::int FROM shift_dips WHERE shift_id=$1) AS d', [id])).rows[0];
    if (have.m < NOZZLES.length) for (const n of NOZZLES) await query('INSERT INTO shift_meters (shift_id, nozzle_id, opening) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [id, n.id, n.opening ?? null]);
    if (have.d < TANKS.length) for (const t of TANKS) await query('INSERT INTO shift_dips (shift_id, tank) VALUES ($1,$2) ON CONFLICT DO NOTHING', [id, t.id]);
  }
  const q_meters = query(`SELECT m.nozzle_id, m.opening::float8 AS opening, m.closing::float8 AS closing, m.worker_id, m.test_litres::float8 AS test_litres, m.test_is_default, (st.status = 'not_in_use') AS not_in_use, st.reason AS unused_reason, m.source, m.opening_source, m.reset_reason, m.reset_by, (m.photo IS NOT NULL) AS has_photo, w.name AS worker
    FROM shift_meters m LEFT JOIN workers w ON w.id = m.worker_id LEFT JOIN nozzle_shift_status st ON st.shift_id = m.shift_id AND st.nozzle_id = m.nozzle_id WHERE m.shift_id=$1 ORDER BY m.nozzle_id`, [id]).then((r) => r.rows);
  const q_dips = query(`SELECT tank, dip::float8 AS dip, litres::float8 AS litres, opening_litres::float8 AS opening_litres, source, opening_source FROM shift_dips WHERE shift_id=$1 ORDER BY tank`, [id]).then((r) => r.rows);
  const q_receipts = query(`SELECT id, tank, litres::float8 AS litres, note FROM shift_receipts WHERE shift_id=$1 ORDER BY id`, [id]).then((r) => r.rows);
  const q_extras = query(`SELECT e.id, e.item, e.amount::float8 AS amount, e.worker_id, w.name AS worker
    FROM shift_extras e LEFT JOIN workers w ON w.id = e.worker_id WHERE e.shift_id=$1 ORDER BY e.id`, [id]).then((r) => r.rows);
  const where = s.status === 'draft' ? '(l.shift_id = $1 OR l.confirmed_at IS NULL)' : 'l.shift_id = $1';
  const q_entries = query(`SELECT l.id, l.customer_id, c.name, l.kind, l.fuel, l.litres::float8 AS litres, l.amount::float8 AS amount, l.method, l.note,
      l.by_role, l.by_name, l.created_at, (l.shift_id = $1 AND l.confirmed_at IS NOT NULL) AS confirmed, (l.notified_at IS NOT NULL) AS notified, (l.edited_at IS NOT NULL) AS edited
    FROM ledger l JOIN customers c ON c.id = l.customer_id
    WHERE NOT l.voided AND NOT c.hidden AND ${where} ORDER BY l.created_at, l.id`, [id]).then((r) => r.rows);
  const q_prev = nextInfoBefore(s), q_avg = tankAverages(s), q_tdef = testingDefaults();
  const q_crew = s.status !== 'locked' ? query(`SELECT m.nozzle_id, m.worker_id FROM shift_meters m WHERE m.worker_id IS NOT NULL AND m.shift_id = (SELECT id FROM shifts WHERE status='locked' AND (shift_date, shift_no) < ($1::date, $2::int) ORDER BY shift_date DESC, shift_no DESC LIMIT 1)`, [s.shift_date, s.shift_no]).then((r) => r.rows, () => []) : Promise.resolve([]);
  const [meters, dips, receipts, extras, entries, prev, tank_avg, tdef, crewRows] = await Promise.all([q_meters, q_dips, q_receipts, q_extras, q_entries, q_prev, q_avg, q_tdef, q_crew]);       // one round trip's wait instead of nine in a row
  const data = { shift: s, meters, dips, receipts, extras, entries };
  const summary = s.status === 'locked' && s.summary ? s.summary : buildSummary(data);
  // who was on each nozzle in the latest closed shift before this one (for "Same as last shift")
  const prev_crew = {};
  for (const r of crewRows) prev_crew[r.nozzle_id] = r.worker_id;
  const testing = { due: s.shift_no === 1, ...tdef };
  const crew = await crewOf(s);
  return { ...data, crew, testing, prev_crew, prev_litres: prev, tank_avg, summary, tally: s.status === 'locked' ? await loadTally(id, summary) : null };
}

// The owner's cash count for a closed shift: what each worker needed to hand in (from the closed summary) and what the owner counted.
// Closed shifts saved before worker figures existed have no `workers`: work them out from the meters (same rule as buildSummary).
function workersOf(s) {
  if (s && Array.isArray(s.workers) && s.workers.length) return s.workers.map((w) => ({ worker_id: w.worker_id ?? null, name: w.name, collection: w.collection }));
  if (!s || !Array.isArray(s.meters)) return [];
  const m = new Map(); const W = (k) => { if (!m.has(k)) m.set(k, { name: k, sales: 0, credit: 0 }); return m.get(k); };
  for (const f of FUELS) {
    const rs = s.meters.filter((r) => r.fuel === f && r.litres != null), L = sum(rs, (r) => r.litres), d = (s.debt && s.debt[f] && s.debt[f].amount) || 0;
    for (const r of rs) { const w = W(r.worker || 'Whole shift'); w.sales += r.amount || 0; w.credit += L > 0 ? (d * r.litres) / L : rs.length ? d / rs.length : 0; }
  }
  for (const e of (s.extras && s.extras.items) || []) W(e.worker || 'Whole shift').sales += e.amount || 0;
  return [...m.values()].map((w) => ({ worker_id: null, name: w.name, collection: r2(w.sales - w.credit) }));
}
export const DENOMS = [500, 200, 100, 50, 20, 10];
// the shift after (date, no): the next shift of the same day, or shift 1 of the next day after the last one (1 to 4 shifts a day, set under Machines)
export const shiftAfter = (date, no) => (no < LAYOUT.shifts ? { date, no: no + 1 } : { date: addDay(date), no: 1 });
// Every cash collection (instalment) the owner has taken from the people of one shift, oldest first
export async function collectionsFor(date, no) {
  return (await query('SELECT id, worker_name, seq, notes, other::float8 AS other, total::float8 AS total, note, by_name, created_at, COALESCE(collected_at, created_at) AS collected_at FROM collections WHERE shift_date=$1 AND shift_no=$2 ORDER BY worker_name, seq', [date, no])).rows;
}
// The shift that is running now (the one not closed yet) and who is on it: the crew chosen when the last shift was closed, else its meters' salespeople.
export async function currentShift() {
  const d = (await query(`SELECT id, to_char(shift_date,'YYYY-MM-DD') AS date, shift_no AS no FROM shifts WHERE status='draft' ORDER BY id DESC LIMIT 1`)).rows[0];
  let date, no, names = [];
  if (d) { date = d.date; no = d.no; names = (await query('SELECT DISTINCT w.name FROM shift_meters m JOIN workers w ON w.id=m.worker_id WHERE m.shift_id=$1 ORDER BY w.name', [d.id])).rows.map((r) => r.name); }
  else { const info = await nextInfo(); date = info.date; no = info.no; }
  if (!names.length) {
    const last = (await query(`SELECT next_crew FROM shifts WHERE status='locked' ORDER BY shift_date DESC, shift_no DESC LIMIT 1`)).rows[0];
    const ids = last && last.next_crew ? [...new Set(Object.values(last.next_crew).map(Number).filter(Boolean))] : [];
    if (ids.length) names = (await query('SELECT DISTINCT name FROM workers WHERE id = ANY($1::int[]) ORDER BY name', [ids])).rows.map((r) => r.name);
  }
  return { date, no, open: !!d, draft_id: d ? d.id : null, names };
}
export async function loadTally(id, summary) {
  const sx = (await query(`SELECT to_char(shift_date,'YYYY-MM-DD') AS d, shift_no AS n FROM shifts WHERE id=$1`, [id])).rows[0];
  const colls = sx ? await collectionsFor(sx.d, sx.n) : [];
  const rows = (await query('SELECT worker_name, needed::float8 AS needed, handed::float8 AS handed, note FROM shift_tally WHERE shift_id=$1', [id])).rows;
  const sh = (await query('SELECT tallied_at, tallied_by, tally_signature FROM shifts WHERE id=$1', [id])).rows[0] || {};
  const base = workersOf(summary);
  for (const n of new Set(colls.map((c) => c.worker_name))) if (!base.some((w) => w.name === n)) base.push({ worker_id: null, name: n, collection: 0, extra: true });     // someone who paid in but is not on the meters
  const list = base.map((w) => {
    const r = rows.find((x) => x.worker_name === w.name), mine = colls.filter((c) => c.worker_name === w.name);
    const collected = mine.length ? r2(sum(mine, (c) => c.total)) : null;                       // instalments add up; without any, the old typed figure (if any) counts
    return { worker_id: w.worker_id, name: w.name, needed: w.collection, handed: collected !== null ? collected : r ? r.handed : null, note: r ? r.note || '' : '', collections: mine, extra: !!w.extra };
  });
  return { rows: list, tallied_at: sh.tallied_at || null, tallied_by: sh.tallied_by || null, signature: sh.tally_signature || null };
}

// typical litres sold per shift from each tank: the average of the last 14 closed shifts (used to judge the tank reading)
async function tankAverages(s) {
  const r = (await query(`SELECT m.nozzle_id, (m.closing - m.opening)::float8 AS litres FROM shift_meters m JOIN shifts x ON x.id = m.shift_id
    WHERE x.status='locked' AND m.closing IS NOT NULL AND m.opening IS NOT NULL AND m.closing >= m.opening AND (x.shift_date, x.shift_no) < ($1::date, $2)
    ORDER BY x.shift_date DESC, x.shift_no DESC LIMIT 40`, [s.shift_date, s.shift_no])).rows;
  const out = {};
  for (const n of NOZZLES) { const v = r.filter((x) => x.nozzle_id === n.id).slice(0, 14).map((x) => x.litres); if (v.length) out[n.tank] = Math.round(v.reduce((a, b) => a + b, 0) / v.length); }
  return out;
}

// litres per nozzle in the shift before this one (used to flag odd numbers)
async function nextInfoBefore(s) {
  const r = (await query(`SELECT m.nozzle_id, (m.closing - m.opening)::float8 AS litres FROM shift_meters m JOIN shifts x ON x.id = m.shift_id
    WHERE x.status='locked' AND (x.shift_date, x.shift_no) < ($1::date, $2) ORDER BY x.shift_date DESC, x.shift_no DESC LIMIT 4`, [s.shift_date, s.shift_no])).rows;
  const out = {}; for (const m of r) if (out[m.nozzle_id] === undefined) out[m.nozzle_id] = m.litres;
  return out;
}

export function buildSummary({ shift, meters, dips, receipts, extras, entries }) {
  const rates = shift.rates;
  const rows = NOZZLES.map((n) => {
    const m = meters.find((x) => x.nozzle_id === n.id) || {};
    const ok = m.closing != null && m.opening != null;
    const unused = !!m.not_in_use;
    const through = ok ? (m.reset_reason && m.closing < m.opening ? r3(m.closing) : r3(m.closing - m.opening)) : null;       // litres through the meter (a reset meter counts again from zero)
    const test = unused ? 0 : Math.min(Number(m.test_litres) || 0, through == null ? Infinity : through);
    const litres = through === null ? null : r3(through - test);                                                           // sold
    return { nozzle_id: n.id, label: n.label, machine_name: n.machine_name || null, fuel: n.fuel, tank: n.tank, test, unused, through, opening: m.opening ?? null, closing: m.closing ?? null, litres,
      rate: rates[n.fuel], amount: litres === null ? null : r2(litres * rates[n.fuel]), worker_id: m.worker_id ?? null, worker: m.worker ?? null, source: m.source ?? null, reset: m.reset_reason || null, has_photo: !!m.has_photo, opening_assumed: m.opening_source === 'assumed' };
  });
  const fuelTotals = {};
  for (const f of FUELS) { const rs = rows.filter((r) => r.fuel === f && r.litres !== null); fuelTotals[f] = { litres: r3(sum(rs, (r) => r.litres)), amount: r2(sum(rs, (r) => r.amount)) }; }
  const machines = [...new Set(NOZZLES.map((n) => n.machine))].map((mn) => {
    const rs = rows.filter((r) => NOZZLES.find((n) => n.id === r.nozzle_id).machine === mn);
    return { machine: mn, amount: r2(sum(rs.filter((r) => r.amount !== null), (r) => r.amount)), rows: rs.map((r) => ({ label: r.label, fuel: r.fuel, litres: r.litres, amount: r.amount, worker: r.worker })) };
  });
  const stock = TANKS.map((t) => {
    const d = dips.find((x) => x.tank === t.id) || {};
    const rec = r2(sum(receipts.filter((r) => r.tank === t.id), (r) => r.litres));
    const sold = r3(sum(rows.filter((r) => r.tank === t.id && r.litres !== null), (r) => r.litres));
    const opening = d.opening_litres ?? null;
    const expected = opening === null ? null : r2(opening + rec - sold);
    return { tank: t.id, label: t.label, fuel: t.fuel, opening_assumed: d.opening_source === 'assumed', opening_litres: opening, receipts: rec, sold, expected, dip: d.dip ?? null, litres: d.litres ?? null,
      variance: d.litres != null && expected !== null ? r2(d.litres - expected) : null };
  });
  const confirmed = entries.filter((e) => e.confirmed);
  const byCust = new Map(), givers = new Map();                      // givers: who recorded the credit (several people can give credit in one shift)
  for (const e of confirmed.filter((x) => x.kind === 'debt')) {
    if (!byCust.has(e.customer_id)) byCust.set(e.customer_id, { customer_id: e.customer_id, name: e.name, Petrol: { litres: 0, amount: 0 }, Diesel: { litres: 0, amount: 0 }, total: 0 });
    const c = byCust.get(e.customer_id), f = FUELS.includes(e.fuel) ? e.fuel : null;
    if (f) { c[f].litres = r3(c[f].litres + (e.litres || 0)); c[f].amount = r2(c[f].amount + e.amount); }
    c.total = r2(c.total + e.amount);
    const who = e.by_name || (e.by_role === 'sales' ? 'Sales (no name)' : e.by_role === 'owner' ? 'Owner' : 'Manager (no name)');
    (c.by = c.by || []).includes(who) || c.by.push(who);
    const g = givers.get(who) || { name: who, count: 0, amount: 0 }; g.count += 1; g.amount = r2(g.amount + e.amount); givers.set(who, g);
  }
  const customers = [...byCust.values()].sort((a, b) => a.name.localeCompare(b.name));
  const debt = { customers, Petrol: { litres: r3(sum(customers, (c) => c.Petrol.litres)), amount: r2(sum(customers, (c) => c.Petrol.amount)) },
    Diesel: { litres: r3(sum(customers, (c) => c.Diesel.litres)), amount: r2(sum(customers, (c) => c.Diesel.amount)) }, total: r2(sum(customers, (c) => c.total)),
    byGiver: [...givers.values()].sort((a, b) => b.amount - a.amount),
    entries: confirmed.filter((x) => x.kind === 'debt').map((e) => ({ name: e.name, fuel: FUELS.includes(e.fuel) ? e.fuel : null, litres: e.litres ?? null, amount: e.amount, by: e.by_name || null })) };
  const pay = confirmed.filter((x) => x.kind === 'payment');
  const payments = { cash: r2(sum(pay.filter((p) => p.method === 'cash'), (p) => p.amount)), online: r2(sum(pay.filter((p) => p.method === 'online'), (p) => p.amount)),
    items: pay.map((p) => ({ name: p.name, method: p.method, amount: p.amount })) };
  // Worker-wise: sales = fuel on their meters + oil/lubricant they sold; credit = the credit given on those fuels (shared by litres when several
  // people work the same fuel); collection = sales - credit.
  const wmap = new Map(); const W = (id, name) => { const k = id || 0; if (!wmap.has(k)) wmap.set(k, { worker_id: id || null, name: name || 'Whole shift', fuel: 0, extras: 0, credit: 0 }); return wmap.get(k); };
  for (const f of FUELS) {
    const rs = rows.filter((r) => r.fuel === f && r.litres !== null);
    const L = sum(rs, (r) => r.litres);
    for (const r of rs) {
      const w = W(r.worker_id, r.worker); w.fuel += r.amount;
      w.credit += L > 0 ? (debt[f].amount * r.litres) / L : rs.length ? debt[f].amount / rs.length : 0;
    }
  }
  for (const e of extras) W(e.worker_id, e.worker).extras += e.amount;
  const workers = [...wmap.values()].map((w) => ({ worker_id: w.worker_id, name: w.name, fuel: r2(w.fuel), extras: r2(w.extras), sales: r2(w.fuel + w.extras), credit: r2(w.credit), collection: r2(w.fuel + w.extras - w.credit) }));
  const extrasTotal = r2(sum(extras, (e) => e.amount));
  const fuel = r2(sum(FUELS, (f) => fuelTotals[f].amount));
  const sales = r2(fuel + extrasTotal);
  const assumed = [...rows.filter((r) => r.opening_assumed).map((r) => r.label + ' opening reading'), ...stock.filter((t) => t.opening_assumed).map((t) => t.label + ' opening stock')];
  return { shift: { date: shift.shift_date, no: shift.shift_no }, assumed, rates, stock, meters: rows, machines, fuelTotals, workers,
    extras: { items: extras.map((e) => ({ item: e.item, amount: e.amount, worker: e.worker })), total: extrasTotal },
    debt, payments, totals: { fuel, extras: extrasTotal, sales, debt: debt.total, after_debt: r2(sales - debt.total) } };
}

// Problems that stop a shift from being locked
export function lockProblems(data) {
  const p = [], { shift, meters, dips, entries } = data;
  if (!shift.prices_confirmed) p.push('Confirm the prices');
  for (const n of NOZZLES) {
    const m = meters.find((x) => x.nozzle_id === n.id) || {};
    if (m.not_in_use) continue;
    if (m.opening != null && m.closing != null && Number(m.test_litres) > m.closing - m.opening + 1e-9 && !m.reset_reason) p.push(`${n.label}: testing is more than the litres through the meter`);
    if (m.opening == null) p.push(`${n.label}: opening reading is missing`);
    if (m.closing == null) p.push(`${n.label}: closing reading is missing`);
    else if (m.opening != null && m.closing < m.opening && !m.reset_reason) p.push(`${n.label}: closing is lower than opening`);
  }
  for (const t of TANKS) {
    const d = dips.find((x) => x.tank === t.id) || {};
    if (d.litres == null) p.push(`${t.label}: enter the dip`);
    if (d.opening_litres == null) p.push(`${t.label}: opening stock is missing`);
  }
  const open = entries.filter((e) => !e.confirmed && !(e.kind === 'payment' && e.by_role === 'owner')).length;      // the owner's payments are not the manager's to confirm
  if (open) p.push(`${open} debt/payment entr${open === 1 ? 'y is' : 'ies are'} not confirmed yet`);
  return p;
}
