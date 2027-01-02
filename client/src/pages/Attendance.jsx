import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { tr } from '../i18n.js';
import { toast } from '../ui.jsx';
import { exportAttendancePdf, exportAttendanceXlsx } from './attExport.js';

const addMonth = (m, n) => { const [y, mo] = m.split('-').map(Number), d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const monthName = (m) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const dayLabel = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit' });

// Short, unique codes for the calendar: the first two letters of the name, longer only when two people would clash
function shortNames(names) {
  const list = [...new Set(names)], out = {};
  for (const n of list) {
    const w = n.trim().split(/\s+/), cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    for (let len = 2; len <= 12; len++) {
      const code = w.length > 1 ? w.map((x) => x.charAt(0).toUpperCase()).join('').slice(0, 3) + (len > 2 ? n.slice(0, len - 2) : '') : cap(n.slice(0, len));
      const clash = list.some((o) => o !== n && out[o] === code);
      if (!clash) { out[n] = code; break; }
      if (len === 12) out[n] = n;
    }
  }
  return out;
}

function Nav({ month, setMonth, today }) {
  const cur = today ? today.slice(0, 7) : null;
  return (
    <div className="attnav">
      <button className="mini" aria-label="Previous month" onClick={() => setMonth(addMonth(month, -1))}>‹</button>
      <b>{monthName(month)}</b>
      <button className="mini" aria-label="Next month" disabled={cur && month >= cur} onClick={() => setMonth(addMonth(month, 1))}>›</button>
    </div>
  );
}

// A salesperson's own month: a calendar with one dot per shift they worked (left dot = Day shift, right dot = Night shift).
function MyCalendar({ d, month, setMonth }) {
  const first = new Date(month + '-01T00:00:00'), lead = (first.getDay() + 6) % 7;         // week starts on Monday
  const cells = [...Array(lead).fill(null), ...d.days];
  return (
    <div className="card">
      <Nav month={month} setMonth={setMonth} today={d.today} />
      <div className="attsum"><b>{d.total}</b> shift{d.total === 1 ? '' : 's'} present<small className="muted"> · {d.day} Day · {d.night} Night</small></div>
      {!d.name && <p className="muted" style={{ margin: 0 }}>Sign in with your own name and password to see your attendance.</p>}
      <div className="cal" role="grid" aria-label={`Attendance ${monthName(month)}`}>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => <div key={w} className="calh">{w}</div>)}
        {cells.map((c, i) => c === null ? <div key={'e' + i} className="calc empty" /> : (
          <div key={c.date} className={'calc' + (c.date === d.today ? ' today' : '') + (c.date > d.today ? ' future' : '')} data-date={c.date} data-present={(c[1] ? 1 : 0) + (c[2] ? 1 : 0)}>
            <span className="cald">{Number(c.date.slice(8))}</span>
            <span className="dots"><i className={'dot day' + (c[1] ? ' on' : '')} title="Day shift" /><i className={'dot night' + (c[2] ? ' on' : '')} title="Night shift" /></span>
          </div>))}
      </div>
      <div className="callegend"><span><i className="dot day on" /> Day shift</span><span><i className="dot night on" /> Night shift</span><span><i className="dot" /> not present</span></div>
    </div>
  );
}

// Manager and owner: who was on each day, shift by shift, and the month's total for everybody.
function Team({ d, month, setMonth, role, canAdd, onAdded }) {
  const days = d.days.filter((x) => x.date <= d.today && (x[1].length || x[2].length));       // days with nobody on a closed shift are left out
  const first = new Date(month + '-01T00:00:00'), lead = (first.getDay() + 6) % 7;
  const cells = [...Array(lead).fill(null), ...d.days];
  const sum = d.totals.reduce((a, t) => a + t.total, 0);
  const all = [...d.totals.map((t) => t.name), ...d.days.flatMap((x) => [...(x[1] || []), ...(x[2] || [])])], sn = shortNames(all);
  return (
    <>
      <div className="card">
        <Nav month={month} setMonth={setMonth} today={d.today} />
        <div className="attsum"><b>{d.shifts}</b> shift{d.shifts === 1 ? '' : 's'} worked<small className="muted"> · {sum} attendances</small></div>
        <div className="attdl"><button type="button" className="dlicon" data-testid="att-pdf" aria-label={tr('att.dlPdf')} title="PDF" onClick={() => exportAttendancePdf(d).catch((e) => toast(e.message, 'bad'))}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14" /></svg><small>PDF</small></button>{role === 'owner' && <button type="button" className="dlicon" data-testid="att-xlsx" aria-label={tr('att.dlXlsx')} title="Excel" onClick={() => exportAttendanceXlsx(d).catch((e) => toast(e.message, 'bad'))}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14" /></svg><small>Excel</small></button>}</div>
        <h3>Total attendance</h3>
        {!d.totals.length && <p className="muted" style={{ margin: 0 }}>No closed shifts in this month yet.</p>}
        {d.totals.length > 0 && (
          <table className="atttbl totals"><thead><tr><th>Name</th><th>Day</th><th>Night</th><th>Total</th></tr></thead>
            <tbody>{d.totals.map((t) => <tr key={t.name}><td>{t.name}</td><td>{t.day}</td><td>{t.night}</td><td><b>{t.total}</b></td></tr>)}
              <tr className="tot"><td>All</td><td>{d.totals.reduce((a, t) => a + t.day, 0)}</td><td>{d.totals.reduce((a, t) => a + t.night, 0)}</td><td><b>{sum}</b></td></tr></tbody></table>)}
      </div>
      <div className="card attnames" data-testid="att-names">
        <div className="attnames-head"><h3>{tr('att.namesShort')}</h3>{canAdd && <AddWorker onAdded={onAdded} />}</div>
        <div className="attlegend">{[...new Set(all)].sort((a, b) => a.localeCompare(b)).map((n) => <span key={n} className="attleg"><b className="tn">{sn[n]}</b> {n}</span>)}</div>
      </div>
      <div className="card" data-testid="att-short">
        <h3>{tr('att.shortTitle')}</h3>
        {!(d.short || []).length ? <p className="muted" style={{ margin: 0 }}>{tr('att.shortNone')}</p> : <table className="atttbl"><thead><tr><th>{tr('att.date')}</th><th>{tr('att.shift')}</th><th>{tr('att.presentCol')}</th><th>{tr('att.names')}</th></tr></thead>
          <tbody>{d.short.map((x) => <tr key={x.date + x.shift}><td>{x.date.slice(8)}/{x.date.slice(5, 7)}</td><td>{x.shift === 1 ? tr('att.day') : tr('att.night')}</td><td>{x.present} / {x.default}</td><td>{x.names.join(', ') || '—'}</td></tr>)}</tbody></table>}
      </div>
      <div className="card">
        <h3>Day by day</h3>
        {!days.length && <p className="muted" style={{ margin: 0 }}>No closed shifts in this month yet.</p>}
        <div className="cal teamcal" role="grid" aria-label={`Attendance ${monthName(month)}`}>
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => <div key={w} className="calh">{w}</div>)}
          {cells.map((c, i) => c === null ? <div key={'e' + i} className="calc empty" /> : (
            <div key={c.date} className={'calc tc' + (c.date === d.today ? ' today' : '') + (c.date > d.today ? ' future' : '')} data-date={c.date}>
              <span className="cald">{Number(c.date.slice(8))}</span>
              <span className="tcrow day">{(c[1] || []).length ? c[1].map((n) => <span key={n} className="tn" title={n}>{sn[n]}</span>) : <i className="muted">·</i>}</span>
              <span className="tcrow night">{(c[2] || []).length ? c[2].map((n) => <span key={n} className="tn" title={n}>{sn[n]}</span>) : <i className="muted">·</i>}</span>
            </div>))}
        </div>
        <div className="callegend"><span><i className="dot day on" /> Day shift</span><span><i className="dot night on" /> Night shift</span></div>
        {Object.keys(sn).length > 0 && <div className="namekey">{Object.entries(sn).sort((a, b) => a[1].localeCompare(b[1])).map(([n, c]) => <span key={n}><b>{c}</b> {n}</span>)}</div>}
      </div>
    </>
  );
}

// Add a person to the staff list (they can then be put on a nozzle and appear here once they work a shift)
function AddWorker({ onAdded }) {
  const [open, setOpen] = useState(false); const [name, setName] = useState(''); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  async function add(e) { e.preventDefault(); if (busy || name.trim().length < 2) return; setBusy(true); setMsg(''); try { const r = await api('workers', { method: 'POST', body: { name: name.trim() } }); toast(tr('att.added', { name: r.worker.name }), 'ok'); setName(''); setOpen(false); onAdded && onAdded(); } catch (x) { setMsg(x.message); } finally { setBusy(false); } }
  if (!open) return <button type="button" className="primary addworker" data-testid="add-worker" onClick={() => setOpen(true)}>＋ {tr('att.add')}</button>;
  return <form className="card addworkerform" onSubmit={add}><input autoFocus placeholder={tr('att.name')} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /><button type="submit" className="primary" disabled={busy || name.trim().length < 2}>{tr('att.addBtn')}</button><button type="button" onClick={() => setOpen(false)}>✕</button>{msg && <p className="err">{msg}</p>}</form>;
}

export default function Attendance({ role, noAdd }) {
  const [month, setMonth] = useState(null);
  const [d, setD] = useState(null); const [err, setErr] = useState('');
  useEffect(() => { setErr(''); api('workers?attendance=1' + (month ? '&month=' + month : '')).then((x) => { setD(x); if (!month) setMonth(x.month); }).catch((e) => setErr(e.message)); }, [month]);
  if (!d) return <div className="card">{err ? <p className="err">{err}</p> : <div className="skel"><i /><i className="card" /><i className="card" /></div>}</div>;
  const mo = month || d.month;
  return (
    <>
      {err && <p className="err">{err}</p>}
      {d.mine ? <MyCalendar d={d} month={mo} setMonth={setMonth} /> : <Team d={d} month={mo} setMonth={setMonth} role={role} canAdd={role !== 'sales' && !noAdd} onAdded={() => setMonth((x) => x)} />}
    </>
  );
}
