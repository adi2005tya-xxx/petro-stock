import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { tr, lang } from '../i18n.js';
import Chips from '../touch/Chips.jsx';
import { Calendar, PickerSheet } from '../touch/Pickers.jsx';
import { useHolidayYear, whyClosed, bankReason, isBankTopic, suggestBankDay, hideOnClosedDay } from '../holidays.js';
import { CATEGORIES, TEMPLATES, addDaysStr, groupOf, todayStr } from './data.js';

// On a laptop the Reminders page has the new-reminder card always open at the top (Date | What | Remind me), and the to-do list in three columns below it.
// (The phone keeps the sheet.)
const SPEECH = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
const LANG = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' };
const initials = (s) => String(s || '?').trim().slice(0, 1).toUpperCase();

// On a bank closed day: say why; for a reminder about the bank, offer the previous open day (or the next if that is past). The date is never changed by itself.
export function BankNote({ date, title, note, onUse }) {
  const hol = useHolidayYear(Number(String(date).slice(0, 4)));
  if (!hol) return null;
  const r = bankReason(date, hol.items); if (!r) return null;
  const pick = isBankTopic(title, note) ? suggestBankDay(date, hol.items, todayStr()) : null;
  return (
    <div className="banknote" role="status" data-testid="bank-note">
      <b>{tr('hol.closedWhy', { why: whyClosed(r) })}</b>
      {pick && <div className="suggest"><span>{tr('hol.suggest', { d: new Date(pick + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) })}</span><button type="button" className="primary" data-testid="bank-use" onClick={() => onUse(pick)}>{tr('hol.use')}</button></div>}
    </div>
  );
}

// a daily bank reminder is not shown on a bank closed day: it shows again on the next open day
export function useBankHide() {
  // (the rule itself is shared with the lock screen: hideOnClosedDay)
  const hol = useHolidayYear(new Date().getFullYear());
  return (r) => !(hol && hideOnClosedDay(r, todayStr(), hol.items));
}

const blank = (role) => ({ title: '', note: '', due_date: todayStr(), due_time: null, repeat: 'none', repeat_days: 30, remind_before: [], assigned_to: role === 'owner' ? 'owner' : 'manager', linked_customer_id: null, category: '', lock_show: false });
export function ReminderCard({ rem, role, editing, onDone }) {
  const [f, setF] = useState(() => ({ ...blank(role), ...(editing || {}) }));
  const [more, setMore] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [tpl, setTpl] = useState(null);
  const [custs, setCusts] = useState([]); const [pickCust, setPickCust] = useState(false); const [listening, setListening] = useState(false);
  const titleRef = useRef(null), noteRef = useRef(null), target = useRef('title'), rec = useRef(null);
  const set = (o) => setF((x) => ({ ...x, ...o }));
  useEffect(() => { setF({ ...blank(role), ...(editing || {}) }); setErr(''); }, [editing && editing.id]);      // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api('customers').then((d) => setCusts(d.customers || [])).catch(() => {}); }, []);
  const day = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  const near = f.remind_before.includes(1) ? 1 : f.remind_before.includes(3) ? 3 : 0;
  const extra = f.remind_before.filter((n) => n === 7 || n === 30);
  const setNear = (n) => set({ remind_before: [...(n ? [n] : []), ...extra] });
  const timeText = f.due_time ? new Date('2000-01-01T' + f.due_time).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }) : '';
  const confirm = tr('rem.confirm', { when: day(f.due_date) + (timeText ? ' ' + timeText : '') }) + (near ? ' ' + tr('rem.confirmBefore', { n: near, d: day(addDaysStr(f.due_date, -near)) }) : '');
  const cust = custs.find((c) => c.id === f.linked_customer_id);
  const pickTpl = (id) => { const t = TEMPLATES.find((x) => x.id === id); setTpl(id); set({ title: id === 'custom' ? f.title : tr('rem.t.' + id), category: t.category, repeat: t.repeat || 'none', repeat_days: t.days || f.repeat_days, remind_before: t.before || [] }); if (t.customer && !f.linked_customer_id) setPickCust(true); };
  function speak() {
    if (!SPEECH) return; if (listening && rec.current) { rec.current.stop(); return; }
    const r = new SPEECH(); rec.current = r; r.lang = LANG[lang()] || 'en-IN'; r.interimResults = false; r.maxAlternatives = 1;
    r.onresult = (e) => { const t = Array.from(e.results).map((x) => x[0].transcript).join(' ').trim(); if (!t) return; if (target.current === 'note') set({ note: ((f.note ? f.note + ' ' : '') + t).slice(0, 600) }); else set({ title: ((f.title ? f.title + ' ' : '') + t).slice(0, 120) }); };
    r.onend = () => setListening(false); r.onerror = () => setListening(false);
    try { r.start(); setListening(true); } catch { setListening(false); }
  }
  async function save() { setBusy(true); setErr(''); const ok = await rem.save({ ...f }); setBusy(false); if (ok) { setF(blank(role)); setTpl(null); onDone && onDone(); } else setErr(tr('rem.saveFail')); }
  return (
    <section className="rcard" data-testid="rem-card" aria-label={f.id ? tr('rem.editTitle') : tr('rem.new')}>
      <div className="rcard-head"><h3>{f.id ? tr('rem.editTitle') : tr('rem.new')}</h3>{f.id && <button type="button" className="rbtn ghost" data-testid="rem-cancel" onClick={() => { setF(blank(role)); onDone && onDone(); }}>{tr('hol.cancel')}</button>}</div>
      <div className="rcols">
        <div className="rcol date"><b>{tr('rem.col.date')}</b><Calendar value={f.due_date} onChange={(d) => set({ due_date: d })} holidays compact /></div>
        <div className="rcol what"><b>{tr('rem.col.what')}</b>
          <label className="lbl">{tr('rem.f.title')}<input ref={titleRef} data-testid="rem-title" value={f.title} maxLength={120} onFocus={() => { target.current = 'title'; }} onChange={(e) => set({ title: e.target.value })} /></label>
          <label className="lbl">{tr('rem.desc')}<textarea ref={noteRef} rows={5} data-testid="rem-desc" value={f.note || ''} maxLength={600} onFocus={() => { target.current = 'note'; }} onChange={(e) => set({ note: e.target.value })} /></label>
          {SPEECH && <button type="button" className={'speakbtn' + (listening ? ' on' : '')} data-testid="rem-speak" onClick={speak} aria-pressed={listening}>🎙 {listening ? tr('rem.listening') : tr('rem.speak')}</button>}
        </div>
        <div className="rcol when"><b>{tr('rem.col.remind')}</b>
          <div className="radios" role="radiogroup" aria-label={tr('rem.col.remind')}>{[[0, 'rem.same'], [1, 'rem.b1'], [3, 'rem.b3']].map(([n, l]) => <label key={n} className={'radio' + (near === n ? ' on' : '')}><input type="radio" name="near" checked={near === n} onChange={() => setNear(n)} data-testid={'near-' + n} />{tr(l)}</label>)}</div>
          <label className="lbl">{tr('rem.f.time')}<span className="timerow"><input type="time" data-testid="rem-time" value={f.due_time || ''} onChange={(e) => set({ due_time: e.target.value || null })} />{f.due_time && <button type="button" className="mini" aria-label={tr('rem.f.noTime')} onClick={() => set({ due_time: null })}>✕</button>}</span></label>
          <BankNote date={f.due_date} title={f.title} note={f.note} onUse={(d) => set({ due_date: d })} />
          <p className="rconfirm" data-testid="rem-confirm" role="status">{confirm}</p>
          {err && <p className="err" role="alert">{err}</p>}
          <button type="button" className="primary big" data-testid="rem-set" disabled={busy || f.title.trim().length < 2} onClick={save}>{f.id ? tr('rem.save') : tr('rem.set')}</button>
        </div>
      </div>
      <button type="button" className="ghost rmore" data-testid="rem-more" aria-expanded={more} onClick={() => setMore(!more)}>{more ? '▾' : '▸'} {tr('rem.more')}</button>
      {more && (
        <div className="rmoreopts" data-testid="rem-moreopts">
          <div><b>{tr('rem.f.repeat')}</b><Chips label={tr('rem.f.repeat')} value={f.repeat} onChange={(v) => set({ repeat: v })} options={['none', 'daily', 'weekly', 'monthly', 'yearly', 'days'].map((x) => ({ value: x, label: tr(x === 'days' ? 'rem.r.days' : 'rem.r.' + x) }))} />
            {f.repeat === 'days' && <label className="lbl">{tr('rem.f.days')}<input inputMode="numeric" value={f.repeat_days} onChange={(e) => set({ repeat_days: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></label>}</div>
          <div><b>{tr('rem.f.template')}</b><Chips scroll label={tr('rem.f.template')} value={tpl} onChange={pickTpl} options={TEMPLATES.map((t) => ({ value: t.id, label: tr('rem.t.' + t.id) }))} /></div>
          <div><b>{tr('rem.f.before')}</b><Chips multi label={tr('rem.f.before')} value={extra} onChange={(v) => set({ remind_before: [...(near ? [near] : []), ...v] })} options={[7, 30].map((n) => ({ value: n, label: tr('rem.b.' + n) }))} /></div>
          {role === 'owner' && <div><b>{tr('rem.f.assign')}</b><Chips label={tr('rem.f.assign')} value={f.assigned_to} onChange={(v) => set({ assigned_to: v })} options={['owner', 'manager'].map((a) => ({ value: a, label: tr(a === 'manager' ? 'rem.forManager' : 'rem.a.' + a), icon: initials(tr('rem.a.' + a)) }))} /></div>}
          <div><b>{tr('rem.f.customer')}</b><div className="tchips"><button type="button" className={'tchip' + (cust ? ' on' : '')} onClick={() => setPickCust(true)}>{cust ? cust.name : '🔍 ' + tr('rem.f.search')}</button>{cust && <button type="button" className="tchip" aria-label="Remove customer" onClick={() => set({ linked_customer_id: null })}>✕</button>}</div></div>
          {role === 'owner' && <label className="switchrow"><span><b>{tr('rem.f.lock')}</b><small>{tr('rem.f.lockHint')}</small></span><input type="checkbox" role="switch" data-testid="rem-lock-show" checked={!!f.lock_show} onChange={(e) => set({ lock_show: e.target.checked })} /></label>}
        </div>)}
      {pickCust && <PickerSheet title={tr('rem.f.customer')} items={custs.map((c) => ({ id: c.id, name: c.name, sub: c.phone, photo: c.photo }))} onPick={(c) => set({ linked_customer_id: c.id })} onClose={() => setPickCust(false)} />}
    </section>
  );
}

// ---- the to-do list in three columns: Do now (late + today), Next 7 days, Later; a search box and one Filter button ----
export function TodoWide({ rem, role, autos = [], Row, onEdit, onMenu }) {
  const [q, setQ] = useState(''); const [flt, setFlt] = useState('open'); const [cat, setCat] = useState(''); const [pop, setPop] = useState(false);
  const visible = useBankHide(); const popRef = useRef(null);
  useEffect(() => { if (!pop) return undefined; const f = (e) => { if (popRef.current && !popRef.current.contains(e.target)) setPop(false); }; document.addEventListener('pointerdown', f); return () => document.removeEventListener('pointerdown', f); }, [pop]);
  const rows = useMemo(() => [...(flt === 'open' ? autos : []), ...(rem.list || [])].filter((r) => {
    if (r.auto) return !q && !cat;
    if (flt === 'done' ? r.status !== 'done' : r.status !== 'open' && !rem.leaving.includes(r.id)) return false;
    if (flt === 'mine' && r.assigned_to !== 'owner') return false;
    if (flt === 'manager' && r.assigned_to !== 'manager') return false;
    if (cat && r.category !== cat) return false;
    if (flt !== 'done' && !visible(r)) return false;
    return !q || (r.title + ' ' + (r.note || '')).toLowerCase().includes(q.toLowerCase());
  }), [rem.list, rem.leaving, autos, q, flt, cat, visible]);
  const g = (r) => (r.auto ? 'today' : groupOf(r));
  const cols = flt === 'done' ? [['done', 'rem.fl.done', rows]] : [['now', 'rem.col.now', rows.filter((r) => ['overdue', 'today'].includes(g(r)))], ['next', 'rem.col.next', rows.filter((r) => ['tomorrow', 'week'].includes(g(r)))], ['later', 'rem.later', rows.filter((r) => g(r) === 'later')]];
  const t = todayStr(); const doneToday = (rem.list || []).filter((r) => r.status === 'done' && r.done_at && new Date(r.done_at).toLocaleDateString('en-CA') === t).length;
  const nowRows = cols[0][2].length, total = flt === 'done' ? 0 : doneToday + nowRows;
  const active = (flt !== 'open' ? 1 : 0) + (cat ? 1 : 0);
  return (
    <section className="rtodo" data-testid="todo-wide">
      <div className="rtodo-bar">
        <input type="search" className="rsearch" placeholder={tr('rem.search')} aria-label={tr('rem.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="rfilter" ref={popRef}><button type="button" className={'rbtn' + (active ? ' on' : '')} data-testid="rem-filter" aria-expanded={pop} onClick={() => setPop(!pop)}>{tr('rem.filter')}{active ? ` (${active})` : ''} ▾</button>
          {pop && <div className="rfilterpop" data-testid="rem-filterpop"><b>{tr('rem.filter')}</b>
            <Chips scroll label="Filter" value={flt} onChange={setFlt} options={['open', 'done', 'mine', 'manager'].filter((k) => role === 'owner' || k === 'open' || k === 'done').map((k) => ({ value: k, label: tr('rem.fl.' + k) }))} />
            <b>{tr('rem.fl.cat')}</b><Chips scroll label={tr('rem.fl.cat')} value={cat} onChange={(v) => setCat(cat === v ? '' : v)} options={CATEGORIES.map((c) => ({ value: c, label: tr('rem.c.' + c) }))} />
            <button type="button" className="ghost" onClick={() => { setFlt('open'); setCat(''); }}>{tr('rem.clearFilters')}</button></div>}</div>
      </div>
      <div className={'rtcols' + (flt === 'done' ? ' one' : '')}>
        {cols.map(([k, label, list]) => (
          <div key={k} className={'rtcol ' + k} data-testid={'col-' + k}>
            <h4>{tr(label)}<span className="rgcount">{list.length}</span>{k === 'now' && total > 0 && <small className="rprog" data-testid="done-today">{tr('rem.doneToday', { x: doneToday, y: total })}</small>}</h4>
            <div className="rlist" role="list">
              {!list.length && <p className="rempty">{tr('rem.none')}</p>}
              {list.map((r) => (
                <div key={r.id} className={'rwrap' + (!r.auto && g(r) === 'overdue' ? ' late' : '')}>
                  <Row r={r} rem={rem} detail onEdit={onEdit} onMenu={onMenu} />
                  {!r.auto && g(r) === 'overdue' && r.status === 'open' && <button type="button" className="dotomorrow" data-testid="do-tomorrow" onClick={() => rem.snooze(r, { due_date: addDaysStr(t, 1), due_time: r.due_time || null })}>{tr('rem.doTomorrow')}</button>}
                </div>))}
            </div>
          </div>))}
      </div>
    </section>
  );
}
