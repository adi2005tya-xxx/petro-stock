import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { tr } from '../i18n.js';
import Sheet from '../touch/Sheet.jsx';
import Chips from '../touch/Chips.jsx';
import { Calendar, PickerSheet, TimeSheet } from '../touch/Pickers.jsx';
import { ReminderCard, TodoWide, BankNote, useBankHide } from './RemWide.jsx';
import { SwipeRow } from '../touch/gestures.jsx';
import { CATEGORIES, SNOOZE, TEMPLATES, addDaysStr, groupOf, repeatText, todayStr, useReminders, whenText } from './data.js';
import './reminders.css';

const useWide = () => { const q = '(min-width: 1024px)'; const [w, setW] = useState(() => window.matchMedia(q).matches); useEffect(() => { const m = window.matchMedia(q), f = () => setW(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []); return w; };
const initials = (s) => String(s || '?').trim().slice(0, 1).toUpperCase();
const GROUPS = ['overdue', 'today', 'tomorrow', 'week', 'later'];

/* ---------- one row: round checkbox, title, when. Swipe right = done, swipe left = Snooze / Delete, long-press or right-click = menu, tap = edit, double tap = done ---------- */
function Row({ r, rem, onEdit, onMenu, readOnly, detail }) {
  const tap = useRef(null);
  const fading = rem.leaving.includes(r.id), isDone = r.status === 'done' || fading, auto = !!r.auto;
  const complete = () => { if (fading) return; if (auto) return r.onOpen && r.onOpen(); if (r.status === 'done') rem.reopen(r); else rem.done(r); };
  const onTap = () => {
    if (auto) return r.onOpen && r.onOpen();
    if (tap.current) { clearTimeout(tap.current); tap.current = null; complete(); return; }       // a double tap / double click is a shortcut for done
    tap.current = setTimeout(() => { tap.current = null; if (!readOnly) onEdit(r); }, 260);
  };
  const g = groupOf(r), cls = 'rrow' + (isDone ? ' isdone' : '') + (fading ? ' fading' : '') + (g === 'overdue' && !isDone ? ' late' : '') + (auto ? ' auto' : '');
  const free = auto || readOnly;
  return (
    <div className="rrowwrap" role="listitem" data-rowid={r.id} tabIndex={0}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === ' ') { e.preventDefault(); complete(); } else if ((e.key === 'e' || e.key === 'E') && !free) onEdit(r);
        else if (e.key === 'Delete' && !free) rem.del(r);
      }}>
      <SwipeRow disabled={auto} onRight={auto || r.status === 'done' ? undefined : complete} rightLabel="✓"
        actions={free ? [] : [{ label: tr('rem.snooze'), onClick: () => onMenu(r, 'snooze') }, { label: tr('rem.delete'), tone: 'bad', onClick: () => rem.del(r) }]}
        onLong={free ? undefined : () => onMenu(r)} onTap={onTap}>
        <div className={cls}>
          <button type="button" className={'rcheck' + (isDone ? ' on' : '') + (auto ? ' autoicon' : '')} aria-label={auto ? tr('rem.auto') : tr('rem.done')} aria-pressed={isDone}
            onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); complete(); }}><i aria-hidden="true">{auto ? '⚑' : '✓'}</i></button>
          <span className="rtext"><b>{r.title}</b>
            <small>{auto ? <em className="rauto">{tr('rem.auto')}</em> : whenText(r)}{!auto && r.repeat !== 'none' && <span className="rrep" title={repeatText(r)} aria-label={repeatText(r)}> ↻</span>}{!auto && r.category && ` · ${tr('rem.c.' + r.category)}`}{detail && !auto && r.repeat !== 'none' && ` · ${repeatText(r)}`}</small>{detail && r.note && <small className="rnote">{r.note}</small>}{detail && !auto && <small className="rwho">{tr(r.assigned_to === 'manager' ? 'rem.a.manager' : 'rem.a.owner')}</small>}</span>
          {!auto && r.assigned_to === 'manager' && <span className="ravatar" title={tr('rem.a.manager')}>{initials(tr('rem.a.manager'))}</span>}
        </div>
      </SwipeRow>
    </div>
  );
}

/* ---------- the menu on a row: Edit, Snooze, Assign, Delete ---------- */
function Menu({ r, mode, rem, role, onEdit, onClose }) {
  const [view, setView] = useState(mode === 'snooze' ? 'snooze' : 'main'); const [date, setDate] = useState(addDaysStr(todayStr(), 1));
  const go = (fn) => () => { onClose(); fn(); };
  return (
    <Sheet title={r.title} onClose={onClose}>
      <div className="rmenu">
        {view === 'main' && (<>
          <button type="button" onClick={go(() => onEdit(r))}>{tr('rem.edit')}</button>
          <button type="button" onClick={() => setView('snooze')}>{tr('rem.snooze')} ›</button>
          {role === 'owner' && <button type="button" onClick={() => setView('assign')}>{tr('rem.assign')} ›</button>}
          <button type="button" className="bad" onClick={go(() => rem.del(r))}>{tr('rem.delete')}</button></>)}
        {view === 'snooze' && (<>
          {[['hour', 'rem.snooze1h'], ['tomorrow', 'rem.snoozeTom'], ['week', 'rem.snoozeWeek']].map(([k, key]) => <button key={k} type="button" onClick={go(() => rem.snooze(r, SNOOZE[k]()))}>{tr(key)}</button>)}
          <b>{tr('rem.snoozeDate')}</b><Calendar value={date} min={todayStr()} onChange={setDate} holidays />
          <button type="button" className="primary" onClick={go(() => rem.snooze(r, { due_date: date, due_time: null }))}>{tr('touch.done')}</button></>)}
        {view === 'assign' && ['owner', 'manager'].map((a) => <button key={a} type="button" className={r.assigned_to === a ? 'on' : ''} onClick={go(() => rem.assign(r, a))}>{r.assigned_to === a ? '✓ ' : ''}{tr('rem.a.' + a)}</button>)}
      </div>
    </Sheet>
  );
}

/* ---------- add / edit: a side sheet on a laptop, a bottom sheet on a phone; calendar, wheels and chips, no typing for choices ---------- */
function Form({ initial, role, onSave, onClose }) {
  const [f, setF] = useState(() => ({ title: '', note: '', due_date: todayStr(), due_time: null, repeat: 'none', repeat_days: 30, remind_before: [], assigned_to: role === 'owner' ? 'owner' : 'manager', linked_customer_id: null, category: '', lock_show: false, ...initial }));
  const [custs, setCusts] = useState([]); const [pickCust, setPickCust] = useState(false); const [time, setTime] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [tpl, setTpl] = useState(initial && initial.tpl);
  const set = (o) => setF((x) => ({ ...x, ...o }));
  useEffect(() => { api('customers').then((d) => setCusts(d.customers || [])).catch(() => {}); }, []);
  const pick = (id) => { const t = TEMPLATES.find((x) => x.id === id); setTpl(id); set({ title: id === 'custom' ? f.title : tr('rem.t.' + id), category: t.category, repeat: t.repeat || 'none', repeat_days: t.days || f.repeat_days, remind_before: t.before || [] }); if (t.customer && !f.linked_customer_id) setPickCust(true); };
  const cust = custs.find((c) => c.id === f.linked_customer_id);
  async function save() { setBusy(true); setErr(''); const ok = await onSave({ ...f }); setBusy(false); if (ok) onClose(); else setErr(tr('rem.saveFail')); }
  return (
    <Sheet title={f.id ? tr('rem.editTitle') : tr('rem.new')} onClose={onClose} footer={<>{err && <p className="err">{err}</p>}<button type="button" className="primary big" disabled={busy || f.title.trim().length < 2} onClick={save}>{tr('rem.save')}</button></>}>
      <label className="lbl">{tr('rem.f.title')}<input autoFocus value={f.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} /></label>
      <Chips scroll label={tr('rem.f.template')} value={tpl} onChange={pick} options={TEMPLATES.map((t) => ({ value: t.id, label: tr('rem.t.' + t.id) }))} />
      <b>{tr('rem.f.date')}</b><Calendar value={f.due_date} onChange={(d) => set({ due_date: d })} holidays />
      <BankNote date={f.due_date} title={f.title} note={f.note} onUse={(d) => set({ due_date: d })} />
      <b>{tr('rem.f.time')}</b>
      <div className="tchips"><button type="button" className={'tchip' + (!f.due_time ? ' on' : '')} onClick={() => set({ due_time: null })}>{tr('rem.f.noTime')}</button><button type="button" className={'tchip' + (f.due_time ? ' on' : '')} onClick={() => setTime(true)}>{f.due_time ? new Date('2000-01-01T' + f.due_time).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }) : '🕘 ' + tr('touch.pickTime')}</button></div>
      <b>{tr('rem.f.repeat')}</b>
      <Chips label={tr('rem.f.repeat')} value={f.repeat} onChange={(v) => set({ repeat: v })} options={['none', 'daily', 'weekly', 'monthly', 'yearly', 'days'].map((x) => ({ value: x, label: tr(x === 'days' ? 'rem.r.days' : 'rem.r.' + x) }))} />
      {f.repeat === 'days' && <label className="lbl">{tr('rem.f.days')}<input inputMode="numeric" value={f.repeat_days} onChange={(e) => set({ repeat_days: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></label>}
      <b>{tr('rem.f.before')}</b>
      <Chips multi label={tr('rem.f.before')} value={f.remind_before} onChange={(v) => set({ remind_before: v })} options={[1, 7, 30].map((n) => ({ value: n, label: tr('rem.b.' + n) }))} />
      {role === 'owner' && (<><b>{tr('rem.f.assign')}</b>
        <Chips label={tr('rem.f.assign')} value={f.assigned_to} onChange={(v) => set({ assigned_to: v })} options={['owner', 'manager'].map((a) => ({ value: a, label: tr('rem.a.' + a), icon: initials(tr('rem.a.' + a)) }))} /></>)}
      <b>{tr('rem.f.customer')}</b>
      <div className="tchips"><button type="button" className={'tchip' + (cust ? ' on' : '')} onClick={() => setPickCust(true)}>{cust ? cust.name : '🔍 ' + tr('rem.f.search')}</button>{cust && <button type="button" className="tchip" aria-label="Remove customer" onClick={() => set({ linked_customer_id: null })}>✕</button>}</div>
      {role === 'owner' && <label className="switchrow"><span><b>{tr('rem.f.lock')}</b><small>{tr('rem.f.lockHint')}</small></span><input type="checkbox" role="switch" data-testid="rem-lock-show" checked={!!f.lock_show} onChange={(e) => set({ lock_show: e.target.checked })} /></label>}
      <label className="lbl">{tr('rem.f.note')}<textarea rows={3} value={f.note || ''} maxLength={600} onChange={(e) => set({ note: e.target.value })} /></label>
      {time && <TimeSheet value={f.due_time || '09:00'} onPick={(v) => set({ due_time: v || null })} onClose={() => setTime(false)} />}
      {pickCust && <PickerSheet title={tr('rem.f.customer')} items={custs.map((c) => ({ id: c.id, name: c.name, sub: c.phone, photo: c.photo }))} onPick={(c) => set({ linked_customer_id: c.id })} onClose={() => setPickCust(false)} />}
    </Sheet>
  );
}

function useUi(rem, role) {
  const [sheet, setSheet] = useState(null); const [menu, setMenu] = useState(null);
  const ui = {
    openNew: (init) => setSheet({ initial: init || {} }), openEdit: (r) => setSheet({ initial: { ...r } }), openMenu: (r, mode) => setMenu({ r, mode }),
    node: (<>
      {sheet && <Form initial={sheet.initial} role={role} onSave={async (b) => !!(await rem.save(b))} onClose={() => setSheet(null)} />}
      {menu && <Menu r={menu.r} mode={menu.mode} rem={rem} role={role} onEdit={ui.openEdit} onClose={() => setMenu(null)} />}
    </>),
  };
  return ui;
}
function listKeys(e) {                                      // arrow keys move between rows
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const rows = [...e.currentTarget.querySelectorAll('[data-rowid]')], i = rows.indexOf(document.activeElement);
  if (i < 0 && e.key === 'ArrowUp') return;
  e.preventDefault(); (rows[i + (e.key === 'ArrowDown' ? 1 : -1)] || rows[i]) && (rows[i + (e.key === 'ArrowDown' ? 1 : -1)] || rows[i]).focus();
}

/* ---------- the To-do panel: groups, quick add, template chips ---------- */
export function RemindersPanel({ rem, autos = [], role = 'owner', limit = 0, onSeeAll, className = '', title, soon = false }) {
  const ui = useUi(rem, role); const [text, setText] = useState(''); const [later, setLater] = useState(false);
  const visible = useBankHide();
  const open = useMemo(() => [...autos, ...(rem.list || []).filter((r) => (r.status === 'open' || rem.leaving.includes(r.id)) && visible(r))], [rem.list, rem.leaving, autos, visible]);
  const by = (g) => open.filter((r) => (r.auto ? 'today' : groupOf(r)) === g);
  const GS = soon ? GROUPS.filter((g) => g !== 'week' && g !== 'later') : GROUPS, hidden = soon ? by('week').length + by('later').length : 0;
  const urgent = [...by('overdue'), ...by('today')].filter((r) => !rem.leaving.includes(r.id)).length;
  const quick = async () => { const t = text.trim(); if (t.length < 2) return; if (await rem.save({ title: t, due_date: todayStr(), assigned_to: role === 'owner' ? 'owner' : 'manager' })) setText(''); };
  let shown = 0; const room = limit || 1e9;
  return (
    <section className={'rpanel ' + className} aria-label={tr('rem.title')} data-testid="todo-panel">
      <header className="rhead"><h3>{title || tr('rem.title')}{urgent > 0 && <span className="rcount" aria-label={`${urgent}`}>{urgent}</span>}</h3><button type="button" className="rbtn" data-testid="todo-add" onClick={() => ui.openNew()}>{tr('rem.add')}</button></header>
      <form className="rquick" onSubmit={(e) => { e.preventDefault(); quick(); }}>
        <input value={text} placeholder={tr('rem.quick')} aria-label={tr('rem.quick')} maxLength={120} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="rok" aria-label={tr('rem.save')} disabled={text.trim().length < 2}>✓</button></form>
      <div className="tchips scroll rtpl">{TEMPLATES.filter((t) => t.id !== 'custom').map((t) => <button key={t.id} type="button" className="tchip" onClick={() => ui.openNew({ tpl: t.id, title: tr('rem.t.' + t.id), category: t.category, repeat: t.repeat || 'none', repeat_days: t.days || 30, remind_before: t.before || [] })}>{tr('rem.t.' + t.id)}</button>)}</div>
      <div className="rlist" role="list" onKeyDown={listKeys}>
        {open.length - hidden === 0 && <p className="rempty">{tr('rem.none')}</p>}
        {GS.map((g) => {
          const rows = by(g); if (!rows.length) return null;
          if (g === 'later' && !later && !limit) return <button key={g} type="button" className="rgrouptoggle" onClick={() => setLater(true)}>{tr('rem.later')} · {rows.length} ›</button>;
          const take = rows.slice(0, Math.max(0, room - shown)); shown += take.length; if (!take.length) return null;
          return (
            <div key={g} className={'rgroup ' + g}><h4><i className={'rdot ' + g} aria-hidden="true" />{tr('rem.' + g)}{g === 'later' && !limit && <button type="button" className="rcollapse" aria-label="Collapse" onClick={() => setLater(false)}>‹</button>}</h4>
              {take.map((r) => <Row key={r.id} r={r} rem={rem} onEdit={ui.openEdit} onMenu={ui.openMenu} />)}</div>);
        })}
      </div>
      {onSeeAll && <button type="button" className="rseeall" onClick={onSeeAll}>{tr('rem.seeAll')}{(soon ? hidden > 0 : open.length > limit && limit) ? ` (${open.length})` : ''}</button>}
      {ui.node}
    </section>
  );
}

/* ---------- the Reminders page: everything, with filters and search ---------- */
export function RemindersPage({ rem, autos = [], role = 'owner', onBack }) {
  const wide = useWide();
  return wide ? <RemindersWide rem={rem} autos={autos} role={role} onBack={onBack} /> : <RemindersNarrow rem={rem} autos={autos} role={role} onBack={onBack} />;
}
// laptop: the new-reminder card is always open at the top (and is used for editing too), the to-do list in three columns under it
function RemindersWide({ rem, autos, role, onBack }) {
  const [editing, setEditing] = useState(null); const [menu, setMenu] = useState(null);
  const edit = (r) => { setEditing({ ...r }); try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch { /* ignore */ } };
  return (
    <section className="rpage rwide" data-testid="todo-page">
      <header className="rhead">{onBack && <button type="button" className="rbtn ghost" onClick={onBack}>← {tr('rem.back')}</button>}<h3>{tr('rem.title')}</h3></header>
      <ReminderCard key={editing ? editing.id : 'new'} rem={rem} role={role} editing={editing} onDone={() => setEditing(null)} />
      <TodoWide rem={rem} role={role} autos={autos} Row={Row} onEdit={edit} onMenu={(r, mode) => setMenu({ r, mode })} />
      {menu && <Menu r={menu.r} mode={menu.mode} rem={rem} role={role} onEdit={edit} onClose={() => setMenu(null)} />}
    </section>
  );
}
function RemindersNarrow({ rem, autos = [], role = 'owner', onBack }) {
  const ui = useUi(rem, role); const visible = useBankHide(); const [flt, setFlt] = useState('open'); const [cat, setCat] = useState(''); const [q, setQ] = useState('');
  const rows = [...(flt === 'open' ? autos : []), ...(rem.list || [])].filter((r) => {
    if (r.auto) return !q && !cat;
    if (flt !== 'done' && !visible(r)) return false;
    if (flt === 'done' ? r.status !== 'done' : r.status !== 'open') return false;
    if (flt === 'mine' && r.assigned_to !== 'owner') return false;
    if (flt === 'manager' && r.assigned_to !== 'manager') return false;
    if (cat && r.category !== cat) return false;
    return !q || (r.title + ' ' + (r.note || '')).toLowerCase().includes(q.toLowerCase());
  });
  return (
    <section className="rpage" data-testid="todo-page">
      <header className="rhead">{onBack && <button type="button" className="rbtn ghost" onClick={onBack}>← {tr('rem.back')}</button>}<h3>{tr('rem.title')}</h3><button type="button" className="rbtn" onClick={() => ui.openNew()}>{tr('rem.add')}</button></header>
      <input type="search" className="rsearch" placeholder={tr('rem.search')} aria-label={tr('rem.search')} value={q} onChange={(e) => setQ(e.target.value)} />
      <Chips scroll label="Filter" value={flt} onChange={setFlt} options={['open', 'done', 'mine', 'manager'].filter((k) => role === 'owner' || k === 'open' || k === 'done').map((k) => ({ value: k, label: tr('rem.fl.' + k) }))} />
      <Chips scroll label={tr('rem.fl.cat')} value={cat} onChange={(v) => setCat(cat === v ? '' : v)} options={CATEGORIES.map((c) => ({ value: c, label: tr('rem.c.' + c) }))} />
      <div className="rlist" role="list" onKeyDown={listKeys}>
        {!rows.length && <p className="rempty">{tr('rem.none')}</p>}
        {flt === 'open' ? GROUPS.map((g) => { const gr = rows.filter((r) => (r.auto ? 'today' : groupOf(r)) === g); if (!gr.length) return null; return <div key={g} className={'rgroup ' + g}><h4><i className={'rdot ' + g} aria-hidden="true" />{tr('rem.' + g)}<span className="rgcount">{gr.length}</span></h4>{gr.map((r) => <Row key={r.id} r={r} rem={rem} detail onEdit={ui.openEdit} onMenu={ui.openMenu} />)}</div>; })
          : rows.map((r) => <Row key={r.id} r={r} rem={rem} detail onEdit={ui.openEdit} onMenu={ui.openMenu} />)}</div>
      {ui.node}
    </section>
  );
}

// the Reminders screen on the side menu
export function RemindersTab() { const rem = useReminders(); return <RemindersPage rem={rem} role="owner" />; }
