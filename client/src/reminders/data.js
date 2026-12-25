import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { tr } from '../i18n.js';
import { toast } from '../ui.jsx';

// ---- ready-made reminders: one tap fills the title, category and repeat (all editable)
export const TEMPLATES = [
  { id: 'bank', category: 'cash', repeat: 'daily' },
  { id: 'tanker', category: 'stock' },
  { id: 'collect', category: 'credit', customer: true },
  { id: 'salary', category: 'staff', repeat: 'monthly' },
  { id: 'stamp', category: 'licence', repeat: 'yearly', before: [30, 7] },
  { id: 'peso', category: 'licence', repeat: 'yearly', before: [30, 7] },
  { id: 'fire', category: 'safety', repeat: 'days', days: 90 },
  { id: 'gen', category: 'maintenance' },
  { id: 'custom', category: '' },
];
export const CATEGORIES = ['cash', 'stock', 'credit', 'staff', 'licence', 'safety', 'maintenance'];

// dates are worked out on the phone's own clock (the pump is in India: IST)
const p2 = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const todayStr = () => ymd(new Date());
export const addDaysStr = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
const hm = (d) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
export const SNOOZE = {
  hour: () => { const d = new Date(Date.now() + 3600e3); return { due_date: ymd(d), due_time: hm(d) }; },
  tomorrow: () => ({ due_date: addDaysStr(todayStr(), 1), due_time: '09:00' }),
  week: () => ({ due_date: addDaysStr(todayStr(), 7), due_time: '09:00' }),
};

// which group a reminder belongs to
export function groupOf(r) {
  const t = todayStr();
  if (r.due_date < t) return 'overdue';
  if (r.due_date === t) return r.due_time && r.due_time < hm(new Date()) ? 'overdue' : 'today';
  if (r.due_date === addDaysStr(t, 1)) return 'tomorrow';
  return r.due_date <= addDaysStr(t, 7) ? 'week' : 'later';
}
export function whenText(r) {
  const t = todayStr(), d = new Date(r.due_date + 'T00:00:00');
  const day = r.due_date === t ? tr('rem.today') : r.due_date === addDaysStr(t, 1) ? tr('rem.tomorrow') : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : '2-digit' });
  return r.due_time ? `${day}, ${new Date('2000-01-01T' + r.due_time).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })}` : day;
}
export const repeatText = (r) => (r.repeat === 'days' ? tr('rem.r.everyN', { n: r.repeat_days }) : tr('rem.r.' + r.repeat));

// The list and its actions, shared by the dashboard panel and the Reminders page
export function useReminders(enabled = true) {
  const [list, setList] = useState(null); const [leaving, setLeaving] = useState([]);
  const alive = useRef(true); useEffect(() => () => { alive.current = false; }, []);
  const call = useCallback(async (body) => {
    try { const d = body ? await api('shifts', { method: 'POST', body }) : await api('shifts?reminders=1'); if (alive.current) setList(d.reminders); return d; }
    catch (e) { toast(e.message, 'bad'); return null; }
  }, []);
  useEffect(() => { if (enabled) call(); }, [enabled, call]);
  const undoable = (message, run) => toast(message, 'ok', { ms: 5000, action: { label: tr('rem.undo'), run } });
  return {
    list, leaving, reload: () => call(), save: (b) => call({ action: 'rem_save', ...b }),
    async done(r) {
      setLeaving((l) => [...l, r.id]); setTimeout(() => alive.current && setLeaving((l) => l.filter((x) => x !== r.id)), 1000);
      const d = await call({ action: 'rem_done', id: r.id }); if (!d) return;
      undoable(tr('rem.doneToast'), () => { setLeaving((l) => l.filter((x) => x !== r.id)); call({ action: 'rem_done', id: r.id, undo: true, next_id: d.next_id }); });
    },
    reopen: (r) => call({ action: 'rem_done', id: r.id, undo: true }),
    snooze: async (r, when) => { if (await call({ action: 'rem_snooze', id: r.id, ...when })) toast(tr('rem.snoozed')); },
    assign: (r, to) => call({ action: 'rem_assign', id: r.id, assigned_to: to }),
    async del(r) { if (await call({ action: 'rem_delete', id: r.id })) undoable(tr('rem.deleted'), () => call({ action: 'rem_delete', id: r.id, restore: true })); },
  };
}
