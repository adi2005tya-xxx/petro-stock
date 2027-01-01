import { query } from './db.js';
import { mergeSettings, leftLogo, placeLine } from '../../shared/brand.js';
import { DEFAULT_RATES, TANKS } from '../../shared/pump.js';
import { useLayout } from './layout.js';
import { holidaysBetween } from './holidays.js';
import { isBankClosed, itemsOn, hideOnClosedDay } from '../../shared/holidays.js';

// What the lock screen may show BEFORE the PIN. It is sent only to a device where this person has already signed in (a saved PIN for that device),
// and only the things the screen itself draws: names of the pump, the date and prices, tank LEVELS (never litres), the kind of work waiting (never amounts,
// never customer or worker names) and the reminders the owner switched on for the lock screen. Everything else stays behind the PIN.
const IST = () => new Date(Date.now() + 5.5 * 3600e3);
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => iso(new Date(Date.parse(s + 'T00:00:00Z') + n * 86400e3));
// bank closing days: every Sunday, the 2nd and 4th Saturday, and the listed bank holidays (the same list the reminder calendar uses)
export const bankClosed = (date, holidays = []) => isBankClosed(date, holidays.map((h) => ({ ...h, bank: h.bank ?? h.banks_closed })));
export async function lockInfo(username, deviceId) {
  const u = (await query(`SELECT u.id, u.role, u.name, u.pump_id, p.name AS pump_name, p.settings FROM pump_users u JOIN pumps p ON p.id = u.pump_id JOIN device_pins d ON d.user_id = u.id AND d.device_id = $2
    WHERE u.username = $1 AND u.active AND p.active`, [String(username || '').trim().toLowerCase(), deviceId])).rows[0];
  if (!u) return null;                                                                     // an unknown device gets the normal login
  const now = IST(), today = iso(now), hour = now.getUTCHours();
  const set = mergeSettings(u.settings);
  const out = { name: u.name, kind: u.role, pump: { name: set.heading || u.pump_name, place: placeLine(set), logo: leftLogo(set) || '' }, today, shift: hour >= 6 && hour < 18 ? 'day' : 'night' };
  const last = (await query(`SELECT rates FROM shifts ORDER BY shift_date DESC, shift_no DESC LIMIT 1`)).rows[0];
  const rates = (last && last.rates) || DEFAULT_RATES;
  out.prices = { Petrol: Number(rates.Petrol) || null, Diesel: Number(rates.Diesel) || null };
  const hs = await holidaysBetween(u.pump_id, today, addDays(today, 7));
  out.week = Array.from({ length: 7 }, (_, i) => { const date = addDays(today, i), on = itemsOn(date, hs), named = on.find((h) => h.bank), fest = on.find((h) => h.festival && !h.bank); return { date, dow: new Date(date + 'T00:00:00Z').getUTCDay(), today: i === 0, holiday: named ? named.name : null, festival: fest ? fest.name : null, bank: isBankClosed(date, hs) }; });
  if (u.role === 'worker') { delete out.week; return out; }                                  // a worker: the date card only
  if (u.role === 'manager') {                                                                // a manager: their next job, the unfinished shift and the step it is at
    delete out.week;
    const d = (await query(`SELECT id, crew_att FROM shifts WHERE status='draft' ORDER BY id DESC LIMIT 1`)).rows[0];
    if (d) {
      const n = async (sql) => (await query(sql, [d.id])).rows[0].n;
      const att = d.crew_att;
      const step = (await n('SELECT count(*)::int AS n FROM shift_dips WHERE shift_id=$1 AND litres IS NULL')) ? 'dip'
        : (await n('SELECT count(*)::int AS n FROM shift_meters WHERE shift_id=$1 AND closing IS NULL')) ? 'meters'
        : !att || !(att.slots || []).every((x) => x !== null) || !att.confirmed ? 'crew' : 'report';
      out.next = { kind: 'continue', step };
    } else out.next = null;
    return out;
  }
  // tanks: a level bar and Good / Low, from the latest dip; older than 24 hours = "Reading needed"
  await useLayout({ pump: u.pump_id });
  const low = Object.fromEntries((await query('SELECT tank_id, pct FROM tank_low WHERE pump_id=$1', [u.pump_id])).rows.map((r) => [r.tank_id, r.pct]));
  out.tanks = [];
  for (const t of TANKS) {
    const r = (await query(`SELECT d.litres::float8 AS litres, COALESCE(s.locked_at, s.created_at) AS at FROM shift_dips d JOIN shifts s ON s.id = d.shift_id WHERE d.tank=$1 AND d.litres IS NOT NULL ORDER BY s.shift_date DESC, s.shift_no DESC LIMIT 1`, [t.id])).rows[0];
    const fresh = r && Date.now() - new Date(r.at).getTime() < 24 * 3600e3;
    const pct = r && t.capacity ? Math.max(0, Math.min(100, Math.round((r.litres / t.capacity) * 100))) : null;
    out.tanks.push({ id: t.id, name: t.label, fuel: t.fuel, state: !fresh ? 'needed' : pct < (low[t.id] ?? 15) ? 'low' : 'good', pct: fresh ? pct : null, at: fresh ? new Date(r.at).toISOString() : null });
  }
  // what needs the owner: only the kind of work and how many, never an amount or a name
  const jobs = [];
  const toApprove = (await query(`SELECT count(*)::int AS n FROM shifts WHERE status='locked' AND tallied_at IS NULL`)).rows[0].n;
  if (toApprove) jobs.push({ kind: 'approve', n: toApprove, urgency: 1 });
  const short = (await query(`SELECT count(*)::int AS n FROM (SELECT s.id FROM shifts s JOIN shift_tally t ON t.shift_id = s.id WHERE s.tallied_at IS NOT NULL AND s.tallied_at > now() - interval '7 days' GROUP BY s.id HAVING SUM(t.handed - t.needed) < 0) x`)).rows[0].n;
  if (short) jobs.push({ kind: 'shortage', n: short, urgency: 2 });
  for (let i = 1; i <= 2; i++) { const d = addDays(today, i); if (bankClosed(d, hs)) { jobs.push({ kind: 'bank', date: d, urgency: 3 }); break; } }
  out.jobs = jobs.sort((a, b) => a.urgency - b.urgency);
  // reminders for today and tomorrow; a private one only shows as a count
  let rem = (await query(`SELECT id, title, note, repeat, to_char(due_date,'YYYY-MM-DD') AS due_date, due_time, lock_show FROM reminders WHERE pump_id IS NOT DISTINCT FROM $1 AND status='open' AND deleted_at IS NULL AND due_date >= $2::date AND due_date <= ($2::date + 1) ORDER BY due_date, due_time NULLS FIRST, id`, [u.pump_id, today])).rows;
  const skip = (r) => hideOnClosedDay(r, today, hs);       // a daily bank reminder waits for the next open bank day
  rem = rem.filter((r) => !skip(r));
  out.reminders = rem.filter((r) => r.lock_show).map((r) => ({ id: r.id, title: r.title, date: r.due_date, time: r.due_time }));
  out.private = rem.filter((r) => !r.lock_show).length;
  return out;
}
