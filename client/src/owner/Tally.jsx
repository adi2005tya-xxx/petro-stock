import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { fmtR, fmtSigned, signClass } from '../close/fmt.js';
import ShiftReport, { badMeters } from '../close/Report.jsx';
import { downloadShiftPdf, preloadPdf } from '../close/pdf.js';
import { useSettings, pumpName } from '../settings.js';
import { toast } from '../ui.jsx';
import { leftLogo } from '../../shared/brand.js';
import { ShiftTag } from '../components.jsx';
import RangeDownload from './RangeDownload.jsx';
import SignaturePad from '../touch/SignaturePad.jsx';
import { tr } from '../i18n.js';

const when = (t) => new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const STATE = { closed: 'closed by the manager · waiting for you', tallied: 'confirmed' };

const CHEV = <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;

// What is inside an opened shift: the report the manager closed, with the owner's actions: confirm (Latest), edit, download
function ShiftBody({ s, reload, onEdit, onBack }) {
  const [full, setFull] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [pdfBusy, setPdfBusy] = useState(false);
  const cfg = useSettings();
  const loadFull = () => (s.id ? api('shifts?id=' + s.id).then(setFull).catch((e) => setErr(e.message)) : Promise.resolve());
  useEffect(() => { setFull(null); loadFull(); }, [s.id]);       // eslint-disable-line react-hooks/exhaustive-deps
  async function post(body) { setErr(''); setBusy(true); try { const r = await api('shifts', { method: 'POST', body }); setBusy(false); return r; } catch (e) { setErr(e.message); setBusy(false); return null; } }
  const [justDone, setJustDone] = useState(false); const banRef = useRef(null);
  useEffect(() => { if (justDone && banRef.current) banRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [justDone]);
  const done = s.status === 'tallied' || justDone;
  const blocked = !!full && badMeters(full.summary).length > 0;
  useEffect(() => { preloadPdf(); }, []);                      // the PDF library is fetched while the report is read, not when the button is pressed
  const [sig, setSig] = useState(null);
  async function confirm() { if (await post({ action: 'tally_confirm', id: s.id, skip_cash: true, signature: sig })) { await loadFull(); setJustDone(true); } }
  // The owner can correct a report at any time: a confirmed shift is reopened first, then it is unlocked (with a reason, kept in the history) and opens in the editor
  async function editReport() {
    const reason = window.prompt('Why are you changing this report? (kept in the history)'); if (!reason) return;
    if (done && !(await post({ action: 'tally_reopen', id: s.id }))) return;
    if (await post({ action: 'unlock', id: s.id, reason })) onEdit();
  }
  async function pdf() {
    setPdfBusy(true); setErr('');
    try { await downloadShiftPdf(full.summary, { signature: full.tally && full.tally.signature, lockedBy: full.shift.locked_by, lockedAt: full.shift.locked_at, confirmedBy: s.tallied_by || (full.tally && full.tally.tallied_by), confirmedAt: s.tallied_at || (full.tally && full.tally.tallied_at), pumpName: cfg.heading || pumpName(), footer: cfg.footer_text, contact: { phone: cfg.phone, email: cfg.email, address: cfg.address }, logos: { left: leftLogo(cfg), right: cfg.logo_right }, tally: null }); }
    catch (e) { setErr('Could not make the PDF: ' + e.message); }
    setPdfBusy(false);
  }
  return (
    <div className="shiftbody">
      {err && <div className="warnbox bad">{err}</div>}
      <div className="subcard reportcard">
        <div className="step"><h4 style={{ margin: 0 }}>Shift report</h4>
          <span className="row" style={{ flex: 'none' }}><button className="mini" disabled={busy} onClick={editReport}>✎ Edit report</button>{full && <button className="mini" disabled={pdfBusy} onClick={pdf}>{pdfBusy ? 'Making…' : <>{DL}<span>PDF</span></>}</button>}</span></div>
        <small className="muted">Closed by the manager{s.locked_at ? ' on ' + when(s.locked_at) : ''}{done ? ` · confirmed by ${s.tallied_by || 'owner'} on ${when(s.tallied_at)}. The manager can no longer change it.` : ''}</small>
        {!full ? <p className="muted">Loading…</p> : <ShiftReport s={full.summary} tally={null} signoff={{ closedBy: full.shift.locked_by, closedAt: full.shift.locked_at, confirmedBy: s.tallied_by || (full.tally && full.tally.tallied_by), confirmedAt: s.tallied_at || (full.tally && full.tally.tallied_at), signature: full.tally && full.tally.signature }} />}
        {!done && <div className="signbox"><b>{tr('sign.title')}</b><SignaturePad onChange={setSig} /></div>}
        {!done && <button className="primary big" disabled={busy || blocked} data-testid="confirm-shift" onClick={confirm}>{busy ? 'Saving…' : 'Confirm this shift ✓'}</button>}
        {!done && blocked && <small className="err">A meter reads lower at the end than at the start. Correct it (Edit report) before confirming.</small>}
        {!done && <small className="muted">Confirming locks it for the manager. You can still edit it later.</small>}
        {justDone && <div className="doneban" ref={banRef} role="status" data-testid="confirmed-banner"><b>✓ {tr('tally.confirmed')}</b><div className="row"><button type="button" className="primary big" disabled={!full || pdfBusy} data-testid="download-confirmed" onClick={pdf}>{pdfBusy ? tr('tally.making') : <>{DL}<span>{tr('tally.download')}</span></>}</button><button type="button" className="big" onClick={async () => { await reload(); onBack?.(); }}>{tr('touch.done')}</button></div></div>}
      </div>
    </div>
  );
}

// One row per shift: date and shift, petrol litres, diesel litres, sales in rupees, a download button and an arrow that opens the report.
// Remaining shifts on top, completed ones faded below.
// a download icon everyone knows: an arrow going down into a tray, with the word PDF beside it
const DL = <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 3v12m0 0l-4.5-4.5M12 15l4.5-4.5M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const lit = (n) => (n == null ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 1 }));
function ShiftCard({ s, open, onToggle, reload, onEdit }) {
  const cfg = useSettings(); const [busy, setBusy] = useState(false);
  async function download(e) {
    e.stopPropagation(); if (!s.id || busy) return; setBusy(true);
    try {
      const full = await api('shifts?id=' + s.id);
      await downloadShiftPdf(full.summary, { signature: full.tally && full.tally.signature, lockedBy: full.shift.locked_by, lockedAt: full.shift.locked_at, confirmedBy: s.tallied_by || (full.tally && full.tally.tallied_by), confirmedAt: s.tallied_at || (full.tally && full.tally.tallied_at), pumpName: cfg.heading || pumpName(), footer: cfg.footer_text, contact: { phone: cfg.phone, email: cfg.email, address: cfg.address }, logos: { left: leftLogo(cfg), right: cfg.logo_right }, tally: null });
    } catch (x) { toast(x.message, 'bad'); }
    setBusy(false);
  }
  // confirm straight from the list: the same check as on the report, then an Undo for 5 seconds
  async function quickConfirm(e) {
    e.stopPropagation(); if (busy) return; setBusy(true);
    try {
      const full = await api('shifts?id=' + s.id);
      if (badMeters(full.summary).length) { toast(tr('tally.fixFirst'), 'bad'); setBusy(false); return; }
      await api('shifts', { method: 'POST', body: { action: 'tally_confirm', id: s.id, skip_cash: true } });
      await reload();
      toast(tr('tally.confirmed'), 'ok', { ms: 5000, action: { label: tr('rem.undo'), run: async () => { try { await api('shifts', { method: 'POST', body: { action: 'tally_reopen', id: s.id } }); await reload(); } catch (x) { toast(x.message, 'bad'); } } } });
    } catch (x) { toast(x.message, 'bad'); }
    setBusy(false);
  }
  return (
    <section className={'shiftcard ' + s.status + (open ? ' open' : '')} data-key={s.key}>
      <div className="shiftrow">
        <button className="shifthead" aria-expanded={open} aria-label={tr('tally.open')} onClick={onToggle}>
          <span className="sh-main"><ShiftTag date={s.date} no={s.no} /><small className="sh-state">{STATE[s.status]}</small></span>
          <span className="sh-col"><small>{tr('tally.petrol')}</small><b>{lit(s.petrol_l)} L</b></span>
          <span className="sh-col"><small>{tr('tally.diesel')}</small><b>{lit(s.diesel_l)} L</b></span>
          <span className="sh-col sales"><small>{tr('tally.sales')}</small><b>{s.sales != null ? fmtR(s.sales) : '—'}</b></span>
        </button>
        {s.status === 'closed' && s.id ? <button type="button" className="sh-btn ok" data-testid="quick-confirm" disabled={busy} onClick={quickConfirm}>✓ {tr('tally.confirmNow')}</button> : <span className="sh-gap" aria-hidden="true" />}
        <button type="button" className="sh-btn dl" aria-label={tr('tally.download')} title={tr('tally.download')} disabled={!s.id || busy} onClick={download}>{busy ? '…' : <>{DL}<span>PDF</span></>}</button>
        <button type="button" className="sh-btn" aria-label={tr('tally.open')} title={tr('tally.open')} onClick={onToggle}>›</button>
      </div>
      {open && <ShiftBody s={s} reload={reload} onEdit={onEdit} />}
    </section>
  );
}

export default function Tally({ initialId, onChanged, goEdit, goClose }) {
  const [p, setP] = useState(null); const [sel, setSel] = useState(null); const [err, setErr] = useState(''); const [more, setMore] = useState(10); const [showDone, setShowDone] = useState(false);
  const loadP = (n = more) => api('shifts?pending=1&done=' + n).then((x) => { setP(x); setErr(''); return x; }).catch((e) => { setErr(e.message); return null; });
  useEffect(() => { loadP().then((x) => { if (!x) return; const all = [...x.pending, ...x.done]; const pick = initialId && all.find((s) => s.id === initialId); setSel(pick ? pick.key : null); }); }, []);      // nothing opens by itself   // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return err ? <div className="card"><p className="err">{err}</p></div> : <div className="skel"><i className="card" /><i className="card" /><i className="card" /></div>;
  const reload = async () => { const x = await loadP(); onChanged?.(); return x; };
  const toggle = (k) => setSel((c) => (c === k ? null : k));
  // Latest = shifts the manager has closed that the owner has not confirmed yet. The running and the next shift do not belong here.
  const latest = p.pending.filter((x) => x.status === 'closed');
  const older = async () => { const n = more + 20; setMore(n); await loadP(n); };
  // a shift opens as its own screen: the list is hidden until you go back
  const cur = sel ? [...p.pending, ...p.done].find((s) => s.key === sel) : null;
  if (cur) return (
    <div className="shiftlist shiftdetail" data-testid="shift-detail">
      <div className="detailtop"><button type="button" data-testid="shift-back" onClick={() => setSel(null)}>← Back to shifts</button><ShiftTag date={cur.date} no={cur.no} /></div>
      <ShiftBody s={cur} reload={reload} onEdit={goEdit} onBack={() => setSel(null)} />
    </div>);
  return (
    <div className="shiftlist">
      <div className="shiftshead">
        <h3 style={{ margin: 0 }}>Shifts</h3>
        <div className="shiftactions">
          <button data-testid="shifts-done-toggle" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide completed and download' : `Completed and download (${p.done_total ?? p.done.length})`}</button>
          {goClose && <button className="primary" data-testid="shifts-close" onClick={goClose}>Close shift</button>}
        </div>
      </div>
      {err && <div className="warnbox bad">{err}</div>}

      <div className="step tallytitle"><h4 style={{ margin: 0 }}>Latest</h4>{latest.length > 0 && <span className="badge warn">{latest.length} to confirm</span>}</div>
      <small className="muted">A shift appears here as soon as the manager closes it. Check the report and confirm it. After you confirm, the manager cannot change it. You can still correct it yourself.</small>
      {latest.map((s) => <ShiftCard key={s.key} s={s} open={s.key === sel} onToggle={() => toggle(s.key)} reload={reload} onEdit={goEdit} />)}
      {!latest.length && <div className="card empty" data-testid="latest-empty"><b>✓</b>Nothing waiting. The next shift shows here when the manager closes it.</div>}

      {showDone && (<>
      <div className="step tallytitle" style={{ marginTop: 10 }}><h4 style={{ margin: 0 }}>Completed</h4><span className="badge">{p.done_total ?? p.done.length}</span></div>
      <small className="muted">Every confirmed shift is saved here. Open one to see the report, edit it or download it.</small>
      <RangeDownload />
      <div className="donelist">{p.done.map((s) => <ShiftCard key={s.key} s={s} open={s.key === sel} onToggle={() => toggle(s.key)} reload={reload} onEdit={goEdit} />)}</div>
      {p.done_total > p.done.length && <button className="big" onClick={older}>{`Show older shifts (${p.done_total - p.done.length} more)`}</button>}
      {!p.done.length && <p className="muted" style={{ margin: 0 }}>No confirmed shifts yet.</p>}
      </>)}
    </div>
  );
}
