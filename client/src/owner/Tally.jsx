import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { fmtR, fmtSigned, signClass } from '../close/fmt.js';
import ShiftReport from '../close/Report.jsx';
import { downloadShiftPdf } from '../close/pdf.js';
import { useSettings, pumpName } from '../settings.js';
import { leftLogo } from '../../shared/brand.js';
import { ShiftTag } from '../components.jsx';
import RangeDownload from './RangeDownload.jsx';

const when = (t) => new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const STATE = { closed: 'closed by the manager · waiting for you', tallied: 'confirmed' };

const CHEV = <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;

// What is inside an opened shift: the report the manager closed, with the owner's actions: confirm (Latest), edit, download
function ShiftBody({ s, reload, onEdit }) {
  const [full, setFull] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [pdfBusy, setPdfBusy] = useState(false);
  const cfg = useSettings();
  const loadFull = () => (s.id ? api('shifts?id=' + s.id).then(setFull).catch((e) => setErr(e.message)) : Promise.resolve());
  useEffect(() => { setFull(null); loadFull(); }, [s.id]);       // eslint-disable-line react-hooks/exhaustive-deps
  async function post(body) { setErr(''); setBusy(true); try { const r = await api('shifts', { method: 'POST', body }); setBusy(false); return r; } catch (e) { setErr(e.message); setBusy(false); return null; } }
  const done = s.status === 'tallied';
  async function confirm() { if (await post({ action: 'tally_confirm', id: s.id, skip_cash: true })) { await reload(); window.scrollTo({ top: 0 }); } }
  // The owner can correct a report at any time: a confirmed shift is reopened first, then it is unlocked (with a reason, kept in the history) and opens in the editor
  async function editReport() {
    const reason = window.prompt('Why are you changing this report? (kept in the history)'); if (!reason) return;
    if (done && !(await post({ action: 'tally_reopen', id: s.id }))) return;
    if (await post({ action: 'unlock', id: s.id, reason })) onEdit();
  }
  async function pdf() {
    setPdfBusy(true); setErr('');
    try { await downloadShiftPdf(full.summary, { lockedBy: full.shift.locked_by, lockedAt: full.shift.locked_at, pumpName: cfg.heading || pumpName(), footer: cfg.footer_text, report: cfg.report, logos: { left: leftLogo(cfg), right: cfg.logo_right }, tally: null }); }
    catch (e) { setErr('Could not make the PDF: ' + e.message); }
    setPdfBusy(false);
  }
  return (
    <div className="shiftbody">
      {err && <div className="warnbox bad">{err}</div>}
      <div className="subcard reportcard">
        <div className="step"><h4 style={{ margin: 0 }}>Shift report</h4>
          <span className="row" style={{ flex: 'none' }}><button className="mini" disabled={busy} onClick={editReport}>✎ Edit report</button>{full && <button className="mini" disabled={pdfBusy} onClick={pdf}>{pdfBusy ? 'Making…' : '⬇ PDF'}</button>}</span></div>
        <small className="muted">Closed by the manager{s.locked_at ? ' on ' + when(s.locked_at) : ''}{done ? ` · confirmed by ${s.tallied_by || 'owner'} on ${when(s.tallied_at)}. The manager can no longer change it.` : ''}</small>
        {!full ? <p className="muted">Loading…</p> : <ShiftReport s={full.summary} tally={null} />}
        {!done && <button className="primary big" disabled={busy} data-testid="confirm-shift" onClick={confirm}>{busy ? 'Saving…' : 'Confirm this shift ✓'}</button>}
        {!done && <small className="muted">Confirming locks it for the manager. You can still edit it later.</small>}
      </div>
    </div>
  );
}

// One card per shift: the header is the button; opening it shows everything inside the same card. Remaining shifts on top, completed ones faded below.
function ShiftCard({ s, open, onToggle, reload, onEdit }) {
  return (
    <section className={'shiftcard ' + s.status + (open ? ' open' : '')} data-key={s.key}>
      <button className="shifthead" aria-expanded={open} onClick={onToggle}>
        <span className="sh-main"><ShiftTag date={s.date} no={s.no} /><small className="sh-state">{STATE[s.status]}</small></span>
        <span className="sh-amt">{s.sales != null ? fmtR(s.sales) + ' sales' : ''}</span>
        <span className="sh-chev">{CHEV}</span>
      </button>
      {open && <ShiftBody s={s} reload={reload} onEdit={onEdit} />}
    </section>
  );
}

export default function Tally({ initialId, onChanged, goEdit }) {
  const [p, setP] = useState(null); const [sel, setSel] = useState(null); const [err, setErr] = useState(''); const [doneMsg, setDoneMsg] = useState(''); const [more, setMore] = useState(10);
  const loadP = (n = more) => api('shifts?pending=1&done=' + n).then((x) => { setP(x); setErr(''); return x; }).catch((e) => { setErr(e.message); return null; });
  useEffect(() => { loadP().then((x) => { if (!x) return; const all = [...x.pending, ...x.done]; const pick = initialId && all.find((s) => s.id === initialId); setSel(pick ? pick.key : null); }); }, []);      // nothing opens by itself   // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return <div className="card">{err ? <p className="err">{err}</p> : <p className="muted">Loading…</p>}</div>;
  const reload = async () => { const x = await loadP(); onChanged?.(); return x; };
  const toggle = (k) => setSel((c) => (c === k ? null : k));
  // Latest = shifts the manager has closed that the owner has not confirmed yet. The running and the next shift do not belong here.
  const latest = p.pending.filter((x) => x.status === 'closed');
  const running = p.pending.find((x) => x.status === 'running');                    // the owner can close the shift that the manager started
  const ready = latest;
  async function completeAll() {
    if (!window.confirm(`Confirm ${ready.length} shift${ready.length === 1 ? '' : 's'}?\n\n` + ready.map((x) => `${x.date} · Shift ${x.no}`).join('\n') + '\n\nThe manager can no longer change them.')) return;
    setErr('');
    let n = 0;
    for (const x of ready) { try { await api('shifts', { method: 'POST', body: { action: 'tally_confirm', id: x.id, skip_cash: true } }); n++; } catch (e) { setErr(`${x.date} · Shift ${x.no}: ${e.message}`); break; } }
    setSel(null); await reload(); if (n) setDoneMsg(`${n} shift${n === 1 ? '' : 's'} confirmed.`);
  }
  const older = async () => { const n = more + 20; setMore(n); await loadP(n); };
  return (
    <div className="shiftlist">
      <div className="step tallytitle"><h3 style={{ margin: 0 }}>Shifts</h3></div>
      {err && <div className="warnbox bad">{err}</div>}
      {running && running.draft && (
        <div className="card inner runstrip" data-testid="running-shift">
          <span><b>{running.date} · Shift {running.no}</b> <small className="muted">is running</small></span>
          <button className="primary" data-testid="close-shift" onClick={() => goEdit()}>Close the shift</button>
        </div>)}

      <div className="step tallytitle"><h4 style={{ margin: 0 }}>Latest</h4>{latest.length > 0 && <span className="badge warn">{latest.length} to confirm</span>}</div>
      <small className="muted">A shift appears here as soon as the manager closes it. Check the report and confirm it. After you confirm, the manager cannot change it. You can still correct it yourself.</small>
      {latest.map((s) => <ShiftCard key={s.key} s={s} open={s.key === sel} onToggle={() => toggle(s.key)} reload={reload} onEdit={goEdit} />)}
      {!latest.length && <div className="card empty" data-testid="latest-empty"><b>✓</b>Nothing waiting. The next shift shows here when the manager closes it.</div>}
      {latest.length > 0 && (
        <div className="completeall">
          <button className="primary big" disabled={!ready.length} onClick={completeAll}>`Confirm all ${ready.length} shift${ready.length === 1 ? '' : 's'}`</button>
        </div>)}
      {doneMsg && <div className="warnbox">{doneMsg}</div>}

      <div className="step tallytitle" style={{ marginTop: 10 }}><h4 style={{ margin: 0 }}>Completed</h4><span className="badge">{p.done_total ?? p.done.length}</span></div>
      <small className="muted">Every confirmed shift is saved here. Open one to see the report, edit it or download it.</small>
      <RangeDownload />
      <div className="donelist">{p.done.map((s) => <ShiftCard key={s.key} s={s} open={s.key === sel} onToggle={() => toggle(s.key)} reload={reload} onEdit={goEdit} />)}</div>
      {p.done_total > p.done.length && <button className="big" onClick={older}>{`Show older shifts (${p.done_total - p.done.length} more)`}</button>}
      {!p.done.length && <p className="muted" style={{ margin: 0 }}>No confirmed shifts yet.</p>}
    </div>
  );
}
