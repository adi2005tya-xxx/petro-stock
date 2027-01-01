import { query } from './db.js';

// Owner reminders (to-do list). Dispatched from /api/shifts (the project is at its function limit): GET ?reminders=1, POST { action: 'rem_*' }.
// Owner sees every reminder of the pump; a manager sees the ones assigned to the manager role.
export const REPEATS = ['none', 'daily', 'weekly', 'monthly', 'yearly', 'days'];
const COLS = `id, title, note, to_char(due_date,'YYYY-MM-DD') AS due_date, due_time, repeat, repeat_days, remind_before, assigned_to, linked_customer_id, category, status, done_at, done_by, created_by, created_at, lock_show`;
const txt = (v, n) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, n);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v + 'T00:00:00Z'));
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
function addMonths(d, n) { const t = new Date(d + 'T00:00:00Z'), day = t.getUTCDate(); t.setUTCDate(1); t.setUTCMonth(t.getUTCMonth() + n); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); t.setUTCDate(Math.min(day, last)); return t.toISOString().slice(0, 10); }
export const nextDue = (d, repeat, days) => (repeat === 'daily' ? addDays(d, 1) : repeat === 'weekly' ? addDays(d, 7) : repeat === 'monthly' ? addMonths(d, 1) : repeat === 'yearly' ? addMonths(d, 12) : repeat === 'days' ? addDays(d, Math.max(1, days || 1)) : null);

const scope = (user) => (user.role === 'owner' ? { sql: 'pump_id IS NOT DISTINCT FROM $1', vals: [user.pump || null] } : { sql: "pump_id IS NOT DISTINCT FROM $1 AND assigned_to = 'manager'", vals: [user.pump || null] });

export default async function remindersApi(req, res, user) {
  if (!['owner', 'ledger'].includes(user.role)) return res.status(403).json({ error: 'Only the owner or the manager can use reminders' });
  const sc = scope(user), who = user.name || user.role;
  const list = async () => ({ reminders: (await query(`SELECT ${COLS} FROM reminders WHERE ${sc.sql} AND deleted_at IS NULL AND (status = 'open' OR done_at > now() - interval '30 days') ORDER BY due_date, due_time NULLS FIRST, id LIMIT 500`, sc.vals)).rows });
  if (req.method === 'GET') return res.json(await list());
  const b = req.body || {}, id = Number(b.id);
  const mine = async (any) => (await query(`SELECT ${COLS} FROM reminders WHERE id=$1 AND ${sc.sql.replace('$1', '$2')}${any ? '' : ' AND deleted_at IS NULL'}`, [id, ...sc.vals])).rows[0];
  if (b.action === 'rem_save') {
    const title = txt(b.title, 120); if (title.length < 2) return res.status(400).json({ error: 'Write what to remind' });
    const due = isDate(b.due_date) ? b.due_date : null; if (!due) return res.status(400).json({ error: 'Choose the date' });
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(b.due_time || '')) ? b.due_time : null;
    const repeat = REPEATS.includes(b.repeat) ? b.repeat : 'none', rdays = repeat === 'days' ? Math.min(365, Math.max(1, Math.floor(Number(b.repeat_days) || 0))) : null;
    if (repeat === 'days' && !rdays) return res.status(400).json({ error: 'Enter every how many days' });
    const before = [...new Set((Array.isArray(b.remind_before) ? b.remind_before : []).map(Number).filter((n) => [1, 3, 7, 30].includes(n)))].sort((x, y) => y - x);
    const to = ['owner', 'manager'].includes(b.assigned_to) ? b.assigned_to : 'owner';
    if (user.role !== 'owner' && to !== 'manager') return res.status(403).json({ error: 'A manager can only keep reminders for the manager' });
    const cust = b.linked_customer_id ? Number(b.linked_customer_id) : null;
    const v = [title, txt(b.note, 600) || null, due, time, repeat, rdays, before, to, cust, txt(b.category, 40) || null, b.lock_show === true];
    if (id) {
      if (!(await mine())) return res.status(404).json({ error: 'Reminder not found' });
      await query('UPDATE reminders SET title=$2, note=$3, due_date=$4, due_time=$5, repeat=$6, repeat_days=$7, remind_before=$8, assigned_to=$9, linked_customer_id=$10, category=$11, lock_show=$12, status=\'open\', done_at=NULL WHERE id=$1', [id, ...v]);
    } else await query('INSERT INTO reminders (pump_id, title, note, due_date, due_time, repeat, repeat_days, remind_before, assigned_to, linked_customer_id, category, lock_show, created_by) VALUES ($13,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)', [...v, who, user.pump || null]);
    return res.json(await list());
  }
  if (!id) return res.status(400).json({ error: 'id is required' });
  const r = await mine(b.action === 'rem_delete' && b.restore); if (!r) return res.status(404).json({ error: 'Reminder not found' });
  if (b.action === 'rem_done') {
    if (b.undo) {                                             // take the tick back, and remove the repeat that tick made (still open)
      await query("UPDATE reminders SET status='open', done_at=NULL, done_by=NULL WHERE id=$1", [id]);
      await query("UPDATE reminders SET deleted_at=now() WHERE parent_id=$1 AND status='open' AND deleted_at IS NULL", [id]);
      return res.json(await list());
    }
    if (r.status === 'done') return res.json({ ...(await list()), next_id: null });     // ticked twice: nothing more happens
    await query("UPDATE reminders SET status='done', done_at=now(), done_by=$2 WHERE id=$1", [id, who]);
    let next = null;
    const nd = nextDue(r.due_date, r.repeat, r.repeat_days);
    const have = nd ? (await query("SELECT id FROM reminders WHERE parent_id=$1 AND status='open' AND deleted_at IS NULL LIMIT 1", [id])).rows[0] : null;
    if (nd && !have) {                                                 // a repeating reminder: the next one is made now and shows under its future date
      let d = nd; const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
      for (let i = 0; i < 400 && d <= today; i++) d = nextDue(d, r.repeat, r.repeat_days);
      next = (await query('INSERT INTO reminders (pump_id, title, note, due_date, due_time, repeat, repeat_days, remind_before, assigned_to, linked_customer_id, category, created_by, parent_id) SELECT pump_id, title, note, $2, due_time, repeat, repeat_days, remind_before, assigned_to, linked_customer_id, category, created_by, id FROM reminders WHERE id=$1 RETURNING id', [id, d])).rows[0].id;
    }
    return res.json({ ...(await list()), next_id: next });
  }
  if (b.action === 'rem_snooze') {
    if (!isDate(b.due_date)) return res.status(400).json({ error: 'Choose the date' });
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(b.due_time || '')) ? b.due_time : null;
    await query("UPDATE reminders SET due_date=$2, due_time=$3, status='open', done_at=NULL WHERE id=$1", [id, b.due_date, time]);
    return res.json(await list());
  }
  if (b.action === 'rem_assign') {
    if (user.role !== 'owner') return res.status(403).json({ error: 'Only the owner can assign' });
    await query('UPDATE reminders SET assigned_to=$2 WHERE id=$1', [id, b.assigned_to === 'manager' ? 'manager' : 'owner']);
    return res.json(await list());
  }
  if (b.action === 'rem_delete') { await query('UPDATE reminders SET deleted_at=$2 WHERE id=$1', [id, b.restore ? null : new Date().toISOString()]); return res.json(await list()); }
  return res.status(400).json({ error: 'Unknown action' });
}
