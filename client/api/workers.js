import { query, init, errMsg } from './_lib/db.js';
import { authed } from './_lib/auth.js';
import { todayIST } from './_lib/shift.js';
import { teamRoutes } from './_lib/team.js';

const ROLES = ['salesperson', 'manager', 'other'];

export default async function handler(req, res) {
  const user = authed(req, res); if (!user) return;
  try {
    await init();
    if (await teamRoutes(req, res, user)) return;
    if (req.method === 'GET' && req.query.attendance) {            // who worked which shift in a month (a person is present in a shift when they were on a meter or sold something in it)
      const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month || '')) ? String(req.query.month) : todayIST().slice(0, 7);
      const [y, m] = month.split('-').map(Number), from = `${month}-01`, to = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
      let rows = (await query(`SELECT DISTINCT to_char(s.shift_date,'YYYY-MM-DD') AS d, s.shift_no AS n, w.name FROM shifts s JOIN shift_meters x ON x.shift_id = s.id JOIN workers w ON w.id = x.worker_id
          WHERE s.status='locked' AND s.shift_date >= $1::date AND s.shift_date < $2::date
        UNION SELECT DISTINCT to_char(s.shift_date,'YYYY-MM-DD'), s.shift_no, w.name FROM shifts s JOIN shift_extras e ON e.shift_id = s.id JOIN workers w ON w.id = e.worker_id
          WHERE s.status='locked' AND s.shift_date >= $1::date AND s.shift_date < $2::date ORDER BY 1, 2, 3`, [from, to])).rows;
      // shifts that have a saved attendance use it (who was chosen on the Salesperson step); older shifts keep the meter-based count
      const att = (await query(`SELECT to_char(s.shift_date,'YYYY-MM-DD') AS d, s.shift_no AS n, w.name, s.crew_default AS def, a.extra FROM shift_attendance a JOIN shifts s ON s.id=a.shift_id JOIN workers w ON w.id=a.worker_id
          WHERE s.status='locked' AND s.shift_date >= $1::date AND s.shift_date < $2::date ORDER BY 1, 2, 3`, [from, to])).rows;
      const recorded = (await query(`SELECT to_char(shift_date,'YYYY-MM-DD') AS d, shift_no AS n, crew_default AS def FROM shifts WHERE status='locked' AND crew_att IS NOT NULL AND shift_date >= $1::date AND shift_date < $2::date ORDER BY 1, 2`, [from, to])).rows;
      const have = new Set(recorded.map((r) => r.d + '#' + r.n));
      rows = [...rows.filter((r) => !have.has(r.d + '#' + r.n)), ...att.map((r) => ({ d: r.d, n: r.n, name: r.name }))];
      const cnt = new Map(); for (const r of att) cnt.set(r.d + '#' + r.n, (cnt.get(r.d + '#' + r.n) || []).concat(r.name));
      const short = recorded.filter((r) => r.def != null && (cnt.get(r.d + '#' + r.n) || []).length < r.def).map((r) => ({ date: r.d, shift: r.n, present: (cnt.get(r.d + '#' + r.n) || []).length, default: r.def, names: cnt.get(r.d + '#' + r.n) || [] }));
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate(), today = todayIST();
      if (user.role === 'sales') {                                    // a salesperson sees their own month
        const mine = String(user.name || '').trim().toLowerCase();
        const mark = {}; for (const r of rows) if (mine && r.name.toLowerCase() === mine) (mark[r.d] ||= {})[r.n] = true;
        const days = Array.from({ length: last }, (_, i) => { const d = `${month}-${String(i + 1).padStart(2, '0')}`; return { date: d, 1: !!(mark[d] && mark[d][1]), 2: !!(mark[d] && mark[d][2]) }; });
        const day = days.filter((x) => x[1]).length, night = days.filter((x) => x[2]).length;
        return res.json({ month, today, mine: true, name: user.name || null, days, day, night, total: day + night });
      }
      const byDay = {}; for (const r of rows) ((byDay[r.d] ||= { 1: [], 2: [] })[r.n] ||= []).push(r.name);
      const days = Array.from({ length: last }, (_, i) => { const d = `${month}-${String(i + 1).padStart(2, '0')}`; return { date: d, 1: (byDay[d] && byDay[d][1]) || [], 2: (byDay[d] && byDay[d][2]) || [] }; });
      const tot = new Map(); for (const r of rows) { const t = tot.get(r.name) || { name: r.name, day: 0, night: 0 }; if (r.n === 1) t.day++; else t.night++; tot.set(r.name, t); }
      const totals = [...tot.values()].map((t) => ({ ...t, total: t.day + t.night })).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
      return res.json({ month, today, mine: false, days, totals, short, shifts: new Set(rows.map((r) => r.d + '#' + r.n)).size });
    }
    if (req.method === 'GET') {
      const r = await query('SELECT id, name, role, phone, active FROM workers ORDER BY active DESC, lower(name)');
      return res.json({ workers: r.rows });
    }
    if (!['stock', 'ledger', 'owner'].includes(user.role)) return res.status(403).json({ error: 'Your role cannot do this' });
    const b = req.body || {};
    if (req.method === 'POST') {
      const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
      const phone = String(b.phone || '').replace(/[^\d+]/g, '').slice(0, 15) || null;
      if (name.length < 2) return res.status(400).json({ error: 'Enter the worker name' });
      try {
        const r = await query('INSERT INTO workers (name, role, phone) VALUES ($1,$2,$3) RETURNING id, name, role, phone, active', [name, ROLES.includes(b.role) ? b.role : 'salesperson', phone]);
        return res.status(201).json({ worker: r.rows[0] });
      } catch (e) { if (e.code === '23505') return res.status(409).json({ error: 'A worker with this name already exists' }); throw e; }
    }
    if (req.method === 'PATCH') {
      const sets = [], vals = [Number(b.id)];
      if (typeof b.active === 'boolean') { vals.push(b.active); sets.push(`active=$${vals.length}`); }
      if (typeof b.name === 'string' && b.name.trim().length >= 2) { vals.push(b.name.trim().replace(/\s+/g, ' ').slice(0, 60)); sets.push(`name=$${vals.length}`); }
      if (typeof b.phone === 'string') { vals.push(b.phone.replace(/[^\d+]/g, '').slice(0, 15) || null); sets.push(`phone=$${vals.length}`); }
      if (b.role && ROLES.includes(b.role)) { vals.push(b.role); sets.push(`role=$${vals.length}`); }
      if (!sets.length) return res.status(400).json({ error: 'Nothing to change' });
      try {
        const r = await query(`UPDATE workers SET ${sets.join(', ')} WHERE id=$1 RETURNING id, name, role, phone, active`, vals);
        return r.rows[0] ? res.json({ worker: r.rows[0] }) : res.status(404).json({ error: 'Worker not found' });
      } catch (e) { if (e.code === '23505') return res.status(409).json({ error: 'A worker with this name already exists' }); throw e; }
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (e) { console.error(e); res.status(500).json({ error: errMsg(e) }); }
}
