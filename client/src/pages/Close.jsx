import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useBackStep } from '../nav.js';
import { Icon } from '../components.jsx';
import { NOZZLES, TANKS } from '../config.js';
import { PriceStep, DipStep, MeterStep, CrewStep, DebtStep, ExtrasStep } from '../close/Steps.jsx';
import ShiftReport from '../close/Report.jsx';
import Statements from '../close/Statements.jsx';
import { downloadShiftPdf } from '../close/pdf.js';
import { fmtDate, fmtR } from '../close/fmt.js';

const STEPS = ['Prices', 'Dip & stock', 'Meters', 'Salesperson', 'Credit', 'Other sales', 'Report'];

// The first step that still needs work (so "Continue" opens where you left off)
function firstIncomplete(d) {
  if (!d.shift.prices_confirmed) return 0;
  if (d.dips.some((x) => x.litres == null || x.opening_litres == null)) return 1;
  if (d.meters.some((m) => m.opening == null || m.closing == null)) return 2;
  if (d.meters.some((m) => !m.worker_id)) return 3;
  if (d.entries.some((e) => !e.confirmed)) return 4;
  return 6;
}

export default function Close({ role }) {
  const [info, setInfo] = useState(null);
  const [data, setData] = useState(null);          // the shift being worked on or viewed
  const [err, setErr] = useState('');
  const [startOpts, setStartOpts] = useState({});
  const [busy, setBusy] = useState(false);
  const load = () => api('shifts').then((d) => { setInfo(d); setErr(''); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  useBackStep(!!data, () => { setData(null); load(); });          // phone Back = back to the shift list

  async function start() {
    setBusy(true); setErr('');
    try { setData(await api('shifts', { method: 'POST', body: { action: 'start', date: startOpts.date, shift_no: startOpts.no } })); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  }
  const open = (id) => api('shifts?id=' + id).then(setData).catch((e) => setErr(e.message));

  if (data) return data.shift.status === 'draft'
    ? <Wizard key={data.shift.id} data={data} setData={setData} role={role} onExit={() => { setData(null); load(); }} />
    : <Closed data={data} setData={setData} role={role} onExit={() => { setData(null); load(); }} />;

  if (!info) return <div className="card">{err ? <p className="err">{err}</p> : <p className="muted">Loading…</p>}</div>;
  const { draft, next, past } = info;
  const so = { date: startOpts.date ?? next.date, no: startOpts.no ?? next.no };
  return (
    <>
      {err && <p className="err">{err}</p>}
      {draft ? (
        <div className="card">
          <div className="step"><h3>Shift in progress</h3><span className="badge warn">Not closed</span></div>
          <p style={{ margin: 0 }}><b>Shift {draft.shift.shift_no}</b> · {fmtDate(draft.shift.shift_date)}</p>
          <div className="row">
            {!draft.shift.summary && <button onClick={async () => { if (window.confirm('Discard this shift close and start again? Credit entries go back to unconfirmed.')) { try { await api('shifts', { method: 'POST', body: { action: 'discard', id: draft.shift.id } }); load(); } catch (e) { setErr(e.message); } } }}>Discard</button>}
            <button className="primary big" onClick={() => setData(draft)}>Continue</button></div>
        </div>) : (
        <div className="card">
          <h3>Close a shift</h3>
          <p className="muted" style={{ margin: 0 }}>{next.first ? 'First time: you will type the opening readings and stock once. After that everything carries over from the last shift.' : 'Opening readings and stock come from the last closed shift.'}</p>
          <div className="row">
            <label className="lbl">Date<input type="date" value={so.date} onChange={(e) => setStartOpts({ ...startOpts, date: e.target.value })} /></label>
            <label className="lbl">Shift<select value={so.no} onChange={(e) => setStartOpts({ ...startOpts, no: Number(e.target.value) })}><option value={1}>Shift 1</option><option value={2}>Shift 2</option></select></label>
          </div>
          <button className="primary big" disabled={busy} onClick={start}>{busy ? 'Starting…' : 'Start closing this shift'}</button>
        </div>)}
      <div className="card">
        <h3>Past shifts</h3>
        {!past.length && <div className="empty"><b>📒</b>Closed shifts will be saved here.</div>}
        {past.map((p) => (
          <button key={p.id} className="rowbtn" onClick={() => open(p.id)}>
            <span>{fmtDate(p.shift_date)}<small>Shift {p.shift_no}{p.totals ? ` · credit ${fmtR(p.totals.debt)}` : ''}</small></span><b>{p.totals ? fmtR(p.totals.sales) : ''}</b></button>))}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
function Wizard({ data, setData, role, onExit }) {
  const id = data.shift.id;
  const [step, setStep] = useState(() => (data.shift.summary ? 6 : firstIncomplete(data)));
  const [err, setErr] = useState('');
  const [workers, setWorkers] = useState([]);
  const [meterReady, setMeterReady] = useState(false);
  const [problems, setProblems] = useState([]);
  const [locking, setLocking] = useState(false);

  useEffect(() => { api('workers').then((d) => setWorkers(d.workers)).catch(() => {}); }, []);
  const act = async (body) => {
    setErr('');
    try { const d = await api('shifts', { method: 'POST', body: { id, ...body } }); setData(d); return d; }
    catch (e) { setErr(e.message); window.scrollTo({ top: 0, behavior: 'smooth' }); return null; }
  };
  const reload = async () => { try { setData(await api('shifts?id=' + id)); } catch (e) { setErr(e.message); } };
  async function addWorker(name) { try { const { worker } = await api('workers', { method: 'POST', body: { name } }); setWorkers([...workers, worker]); return true; } catch (e) { setErr(e.message); return false; } }

  const ok = [
    data.shift.prices_confirmed,
    data.dips.every((x) => x.litres != null && x.opening_litres != null),
    meterReady,
    data.meters.every((m) => m.worker_id),
    data.entries.every((e) => e.confirmed),
    true, true][step];
  const hint = ['Confirm the prices to continue', 'Enter the opening stock and dip for each tank', 'Enter a valid closing reading for each nozzle', 'Choose a salesperson for each nozzle',
    'Confirm every credit / payment entry', '', ''][step];

  async function lock() {
    setLocking(true); setErr(''); setProblems([]);
    try { setData(await api('shifts', { method: 'POST', body: { action: 'lock', id } })); }
    catch (e) { setErr(e.message); setProblems(e.problems || []); }
    setLocking(false);
  }

  return (
    <>
      <div className="wiz">
        <div className="wiztop"><button className="ghost" onClick={onExit}>← Shifts</button><b>Shift {data.shift.shift_no} · {fmtDate(data.shift.shift_date)}</b></div>
        <div className="stepper">{STEPS.map((s, i) => <button key={s} className={'dot' + (i === step ? ' on' : i < step ? ' done' : '')} onClick={() => setStep(i)} aria-label={s}><span>{i < step ? '✓' : i + 1}</span></button>)}</div>
        <h2 className="steptitle">{STEPS[step]}</h2>
      </div>
      {err && <div className="warnbox bad">{err}</div>}
      {step === 0 && <PriceStep data={data} act={act} />}
      {step === 1 && <DipStep data={data} act={act} />}
      {step === 2 && <MeterStep data={data} act={act} onReady={setMeterReady} />}
      {step === 3 && <CrewStep data={data} act={act} workers={workers} addWorker={addWorker} />}
      {step === 4 && <DebtStep data={data} act={act} role={role} reload={reload} />}
      {step === 5 && <ExtrasStep data={data} act={act} workers={workers} />}
      {step === 6 && (<>
        <ShiftReport s={data.summary} />
        {problems.length > 0 && <div className="warnbox bad"><b>Fix these first:</b><ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}
        <div className="card"><p style={{ margin: 0 }}>Check the numbers above. After locking, a PDF is created and the shift is saved. Changing it later needs a reason.</p>
          <button className="primary big" disabled={locking} onClick={lock}>{locking ? 'Locking…' : '🔒 Confirm & lock this shift'}</button></div>
      </>)}
      {step < 6 && (
        <div className="wizbar">
          <button disabled={step === 0} onClick={() => setStep(step - 1)}>← Back</button>
          <button className="primary" disabled={!ok} onClick={() => setStep(step + 1)}>{ok ? 'Next →' : hint}</button>
        </div>)}
      {step === 6 && <div className="wizbar"><button onClick={() => setStep(5)}>← Back</button></div>}
    </>
  );
}

/* ------------------------------------------------------------------ */
function Closed({ data, setData, role, onExit }) {
  const [msg, setMsg] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const s = data.summary, sh = data.shift;
  async function pdf() { setPdfBusy(true); try { await downloadShiftPdf(s, { lockedBy: sh.locked_by, lockedAt: sh.locked_at }); } catch (e) { setMsg('Could not make the PDF: ' + e.message); } setPdfBusy(false); }
  async function edit() {
    const reason = window.prompt('Why do you need to change this closed shift? (kept in the history)');
    if (!reason) return;
    try { setData(await api('shifts', { method: 'POST', body: { action: 'unlock', id: sh.id, reason } })); } catch (e) { setMsg(e.message); }
  }
  const act = async (body) => { try { const d = await api('shifts', { method: 'POST', body: { id: sh.id, ...body } }); setData(d); return d; } catch (e) { setMsg(e.message); return null; } };
  return (
    <>
      <div className="card okcard">
        <div className="okmark"><Icon name="check" size={42} /></div>
        <h2>Shift closed</h2>
        <p style={{ margin: 0 }}><b>Shift {sh.shift_no}</b> · {fmtDate(sh.shift_date)}</p>
        <small className="muted">Saved by {sh.locked_by} · {new Date(sh.locked_at).toLocaleString('en-IN')}</small>
        <button className="primary big" disabled={pdfBusy} onClick={pdf}>{pdfBusy ? 'Making PDF…' : '⬇ Download PDF report'}</button>
        <div className="row"><button onClick={edit}>✎ Edit</button><button onClick={onExit}>Done</button></div>
        {msg && <p className="err">{msg}</p>}
      </div>
      <ShiftReport s={s} />
      <Statements data={data} act={act} />
    </>
  );
}
