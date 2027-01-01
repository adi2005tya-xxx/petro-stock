import { query } from './db.js';
import { mergeSettings } from '../../shared/brand.js';
import { SEEDS } from './holiday_seed.js';
import { bankReason } from '../../shared/holidays.js';

// Holiday lists by state and year: kept in the database (the admin adds each year's list; the owner can add, change or remove days for their pump).
// A pump's own changes sit beside the state list: its own rows, and "hidden" marks on state days it has removed or changed.
export const DEFAULT_STATE = 'Maharashtra';
export async function pumpState(pumpId) {
  if (!pumpId) return DEFAULT_STATE;
  const p = (await query('SELECT settings FROM pumps WHERE id=$1', [pumpId])).rows[0];
  return (p && mergeSettings(p.settings).state) || DEFAULT_STATE;
}
export async function ensureSeed(state, year) {
  const seed = SEEDS[state] && SEEDS[state][year];
  if (!seed) return;
  const claimed = (await query('INSERT INTO holiday_years (state, year) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING year', [state, year])).rows.length;       // only the request that claims the year loads it
  if (!claimed) return;
  for (const h of seed) await query('INSERT INTO holidays (pump_id, state, hdate, name, name_hi, name_mr, banks_closed, festival, may_change) VALUES (NULL,$1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING', [state, h.date, h.name_en, h.name_hi, h.name_mr, h.bank, h.festival, h.may_change]);
}
const shape = (r) => ({ id: r.id, date: r.date, name: { en: r.name, hi: r.name_hi || r.name, mr: r.name_mr || r.name }, bank: !!r.banks_closed, festival: !!r.festival, may_change: !!r.may_change, own: r.pump_id != null });
const COLS = "h.id, to_char(h.hdate,'YYYY-MM-DD') AS date, h.name, h.name_hi, h.name_mr, h.banks_closed, h.festival, h.may_change, h.pump_id";
// everything a pump sees for one year: the state's list (minus what the pump removed) plus its own days
export async function holidaysFor(pumpId, year) {
  const state = await pumpState(pumpId);
  await ensureSeed(state, year);
  const listed = (await query('SELECT 1 FROM holiday_years WHERE state=$1 AND year=$2', [state, year])).rows.length > 0;
  const rows = (await query(`SELECT ${COLS} FROM holidays h WHERE EXTRACT(YEAR FROM h.hdate) = $3 AND ((h.pump_id IS NULL AND h.state = $2 AND NOT EXISTS (SELECT 1 FROM holiday_hidden x WHERE x.pump_id = $1 AND x.holiday_id = h.id)) OR h.pump_id = $1) ORDER BY h.hdate, h.id`, [pumpId || 0, state, year])).rows;
  const own = rows.some((r) => r.pump_id != null);
  const seen = new Set(), items = rows.map(shape).filter((h) => { const k = h.date + '|' + h.name.en + '|' + (h.own ? 'own' : 'state'); if (seen.has(k)) return false; seen.add(k); return true; });
  return { year, state, listed: listed || own, items };
}
export async function holidaysBetween(pumpId, from, to) {
  const years = [...new Set([Number(from.slice(0, 4)), Number(to.slice(0, 4))])], out = [];
  for (const y of years) out.push(...(await holidaysFor(pumpId, y)).items);
  return out.filter((h) => h.date >= from && h.date <= to);
}
export { bankReason };

// the owner's changes
export async function saveOwnHoliday(pumpId, b) {
  const nameEn = String(b.name_en || b.name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const date = String(b.date || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw Object.assign(new Error('Choose the date'), { status: 400 });
  if (nameEn.length < 2) throw Object.assign(new Error('Write the name of the holiday'), { status: 400 });
  const v = [date, nameEn, String(b.name_hi || '').trim().slice(0, 80) || null, String(b.name_mr || '').trim().slice(0, 80) || null, (b.bank ?? b.banks_closed) === true, b.festival === true, b.may_change === true];
  if (b.id) {
    const cur = (await query('SELECT id, pump_id FROM holidays WHERE id=$1', [Number(b.id)])).rows[0];
    if (cur && cur.pump_id === pumpId) { await query('UPDATE holidays SET hdate=$2, name=$3, name_hi=$4, name_mr=$5, banks_closed=$6, festival=$7, may_change=$8 WHERE id=$1', [cur.id, ...v]); return; }
    if (cur && cur.pump_id == null) await query('INSERT INTO holiday_hidden (pump_id, holiday_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [pumpId, cur.id]);       // a changed state day: the pump's own copy replaces it
  }
  await query('INSERT INTO holidays (pump_id, hdate, name, name_hi, name_mr, banks_closed, festival, may_change) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [pumpId, ...v]);
}
export async function deleteOwnHoliday(pumpId, id) {
  const cur = (await query('SELECT id, pump_id FROM holidays WHERE id=$1', [Number(id)])).rows[0]; if (!cur) return;
  if (cur.pump_id === pumpId) await query('DELETE FROM holidays WHERE id=$1', [cur.id]);
  else if (cur.pump_id == null) await query('INSERT INTO holiday_hidden (pump_id, holiday_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [pumpId, cur.id]);
}
