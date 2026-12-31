import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { haptic } from '../touch/gestures.jsx';
import { PickerSheet } from '../touch/Pickers.jsx';
import { BalanceBar } from '../touch/Premium.jsx';

let sealFor = null;                       // set when this phone has just closed a shift: that shift's closed screen plays the seal once
import { cached } from '../prefetch.js';
import { cqAdd, QUEUEABLE } from '../closeQueue.js';
import { HoldButton, showFirstProblem } from '../touch/Motion.jsx';
import { api } from '../api.js';
import { useBackStep } from '../nav.js';
import { Icon } from '../components.jsx';
import { NOZZLES, TANKS, SHIFT_NAMES } from '../config.js';
import { LAYOUT } from '../../shared/pump.js';
import { tr } from '../i18n.js';
import { RemindersPanel } from '../reminders/Reminders.jsx';
import { useReminders } from '../reminders/data.js';
import TankReading from '../close/TankReading.jsx';
import { PriceStep, MeterStep, LoadStep, CrewStep, CrewGrid, TestingStep, DebtStep, ExtrasStep } from '../close/Steps.jsx';
import { loadSuggestions } from '../close/load.js';
import ShiftReport from '../close/Report.jsx';
import Statements from '../close/Statements.jsx';
import { downloadShiftPdf } from '../close/pdf.js';
import { fmtDate, fmtR, fmtL } from '../close/fmt.js';
import { useSettings, pumpName } from '../settings.js';
import { leftLogo } from '../../shared/brand.js';

// net sale of one fuel in a closed shift: what was sold minus what went on credit
const netSale = (p, f) => Math.round(((p.fuel_totals[f].amount || 0) - ((p.debt && p.debt[f] && p.debt[f].amount) || 0)) * 100) / 100;

// cash the owner took from creditors: kept out of the manager's list
const ownerPay = (e) => e.kind === 'payment' && e.by_role === 'owner';
const STEPS = ['Prices', 'Dip & stock', 'Meters', 'Testing', 'Fuel load', 'Salesperson', 'Credit', 'Other sales', 'Next workers', 'Report'];
// plain words for each step: a title and one sentence on what to do
const STEP_NEXT = ['Prices', 'Dips', 'Meters', 'Testing', 'Fuel load', 'Salesperson', 'Credit', 'Other sales', 'Workers', 'Report'];
const STEP_TITLE = ['Fuel prices', 'Tank dip', 'Meter readings', 'Testing', 'Fuel delivery', 'Who sold', 'Credit entries', 'Other sales', 'Next shift workers', 'Check and close'];
const STEP_DO = ['Check the price of petrol and diesel. Tap Confirm if it is correct.', 'Type the dip (in cm) of each tank.', 'Type the closing reading for each meter, or scan it with the camera.', 'Fuel taken out for testing on each nozzle. It is counted as credit.', 'The stock went up. Confirm the tanker quantity, or say there was none.', 'Choose who was on each meter.', 'Check each credit entry and tap Confirm.', 'Add oil or other things sold, if any.', 'Choose who works the next shift.', 'Look at the totals and close the shift.'];

// The first step that still needs work (so "Continue" opens where you left off)
function firstIncomplete(d) {
  if (!d.shift.prices_confirmed) return 0;
  if (d.dips.some((x) => x.litres == null || x.opening_litres == null)) return 1;
  if (d.meters.some((m) => m.opening == null || m.closing == null)) return 2;
  if (loadSuggestions(d).length) return 4;
  if (d.meters.some((m) => !m.not_in_use && !m.worker_id)) return 5;
  if (d.entries.some((e) => !e.confirmed && !ownerPay(e))) return 6;
  return 8;
}

// autoContinue + backTab: the owner opens a report for editing; the draft opens straight away and leaving returns to the Tally tab
export default function Close({ role, goTab, autoContinue, backTab }) {
  const rem = useReminders(role === 'ledger');            // the manager's own to-do items
  const [info, setInfo] = useState(null);
  const [data, setData] = useState(null);          // the shift being worked on or viewed
  const [err, setErr] = useState('');
  const [startOpts, setStartOpts] = useState({});
  const [busy, setBusy] = useState(false);
  const leave = () => { if (backTab) goTab(backTab); else { setData(null); load(); } };
  const load = () => api('shifts').then((d) => { setInfo(d); setErr(''); window.dispatchEvent(new Event('shift-changed')); if (autoContinue) { if (d.draft) setData(d.draft); else if (backTab) goTab(backTab); } }).catch((e) => setErr(e.message));
  useEffect(() => { load(); cached('dipchart').catch(() => {}); cached('workers').catch(() => {}); }, []);       // everything the steps need is asked for together with the shift
  useBackStep(!!data, leave);          // phone Back = back to the shift list

  async function start() {
    setBusy(true); setErr('');
    try { setData(await api('shifts', { method: 'POST', body: { action: 'start', date: startOpts.date, shift_no: startOpts.no } })); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  }
  const open = (id) => api('shifts?id=' + id).then(setData).catch((e) => setErr(e.message));

  if (data) return data.shift.status === 'draft'
    ? <Wizard key={data.shift.id} data={data} setData={setData} role={role} goTab={goTab} onExit={leave} />
    : <Closed data={data} setData={setData} role={role} onExit={leave} />;

  if (!info) return <div className="card">{err ? <p className="err">{err}</p> : <div className="skel"><i /><i className="card" /><i className="card" /></div>}</div>;
  const { draft, next, past } = info;
  const so = { date: startOpts.date ?? next.date, no: startOpts.no ?? next.no };
  return (
    <>
      {err && <p className="err">{err}</p>}
      {role === 'ledger' && (rem.list || []).some((r) => r.status === 'open') && <RemindersPanel rem={rem} role="ledger" limit={5} title={tr('rem.mine')} />}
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
          <div className="row">
            <label className="lbl">Date<input type="date" value={so.date} onChange={(e) => setStartOpts({ ...startOpts, date: e.target.value })} /></label>
            <label className="lbl">Shift<select value={so.no} onChange={(e) => setStartOpts({ ...startOpts, no: Number(e.target.value) })}>{Array.from({ length: LAYOUT.shifts }, (_, i) => <option key={i + 1} value={i + 1}>Shift {i + 1}</option>)}</select></label>
          </div>
          <button className="primary big" disabled={busy} onClick={start}>{busy ? 'Starting…' : 'Start closing this shift'}</button>
        </div>)}
      <div className="card">
        <h3>Past shifts</h3>
        {!past.length && <div className="empty"><b>📒</b>Closed shifts will be saved here.</div>}
        {past.map((p) => (
          <button key={p.id} className={'rowbtn' + (p.wa_total > 0 && p.wa_left === 0 ? ' faint' : '')} onClick={() => open(p.id)} title={p.wa_total > 0 && p.wa_left === 0 ? 'All WhatsApp statements sent' : undefined}>
            <span>{fmtDate(p.shift_date)}<small>Shift {p.shift_no}{p.totals ? ` · total ${fmtR(p.totals.sales)} · credit ${fmtR(p.totals.debt)}` : ''}{p.wa_total > 0 && p.wa_left === 0 ? ' · ✓ WhatsApp sent' : ''}</small></span>
            <span className="netsale">{['Petrol', 'Diesel'].map((f) => (p.fuel_totals && p.fuel_totals[f] ? <span key={f} className={'ns ' + f}><i>{f}</i><b>{fmtR(netSale(p, f))}</b></span> : null))}</span></button>))}
      </div>
    </>
  );
}

const nextLabel = (date, no) => {
  const d = new Date(date + 'T00:00:00'); if (no >= LAYOUT.shifts) d.setDate(d.getDate() + 1);
  const nn = no >= LAYOUT.shifts ? 1 : no + 1;
  return `${d.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' })} · Shift ${nn}${SHIFT_NAMES[nn] ? ' · ' + SHIFT_NAMES[nn] : ''}`;
};
// Just before closing: who works the next shift? They appear for the owner to collect cash from, and start on the meters next time.
function NextCrew({ data, act, workers }) {
  const cur = data.shift.next_crew || {};
  const saved = Object.keys(cur).filter((k) => /^p\d+$/.test(k)).sort((x, y) => Number(x.slice(1)) - Number(y.slice(1))).map((k) => Number(cur[k]));
  const n = Math.max(1, (data.crew && data.crew.nextDefault) || 2, saved.length);
  const list = Array.from({ length: n }, (_, i) => saved[i] || 0);                      // 0 = not chosen yet
  const [pick, setPick] = useState(null); const people = workers.filter((w) => w.active && w.role !== 'other');
  const nameOf = (id) => (people.find((w) => w.id === id) || {}).name || '…';
  const save = (arr) => act({ action: 'next_crew', people: arr.filter(Boolean) });
  const setAt = (i, v) => save(list.map((x, k) => (k === i ? v : x)));
  return (
    <div className="card nextcrew attention" data-testid="next-crew">
      <div className="step"><h3>Who is on duty next shift?</h3><span className="badge warn">Before closing</span></div>
      <p className="nextwhen">{nextLabel(data.shift.shift_date, data.shift.shift_no)}</p>
      <small className="muted">{tr('next.help')}</small>
      {list.map((v, i) => (
        <div key={i} className="attrow"><span>{tr('att.worker', { n: i + 1 })}</span>
          <button type="button" className={'crewpick wide' + (v ? '' : ' empty')} data-testid={'next-slot-' + i} onClick={() => setPick(i)}>{v ? nameOf(v) : tr('att.choose')}</button>
          {i >= ((data.crew && data.crew.nextDefault) || 2) && <button type="button" className="mini" aria-label={tr('att.remove')} onClick={() => save(list.filter((_, k) => k !== i))}>✕</button>}</div>))}
      <div className="attact"><button type="button" className="ghost" data-testid="next-add" onClick={() => setPick('new')}>{tr('att.addWorker')}</button></div>
      {pick !== null && <PickerSheet title={tr('att.worker', { n: pick === 'new' ? list.length + 1 : pick + 1 })} items={[{ id: '0', name: tr('att.none') }, ...people.map((w) => ({ id: String(w.id), name: w.name }))].slice(pick === 'new' ? 1 : 0)} onClose={() => setPick(null)}
        onPick={(x) => { if (pick === 'new') save([...list, Number(x.id)]); else setAt(pick, Number(x.id)); }} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
function Wizard({ data, setData, role, onExit, goTab }) {
  const id = data.shift.id;
  const [step, setStep] = useState(() => (data.shift.summary ? 9 : firstIncomplete(data)));
  const [err, setErr] = useState('');
  const [workers, setWorkers] = useState([]);
  const [meterState, setMeterState] = useState({ ready: false, saved: false });      // typed values: ready as soon as they are typed, saved once the server has them
  const [dipState, setDipState] = useState({ ready: false, saved: false });
  const [waiting, setWaiting] = useState(false);
  const [saving, setSaving] = useState(0); const [savedAt, setSavedAt] = useState(0);
  const sameState = (a, b) => a.ready === b.ready && a.saved === b.saved;
  const setMeter = (v) => setMeterState((p) => (sameState(p, v) ? p : v)), setDip = (v) => setDipState((p) => (sameState(p, v) ? p : v));
  const [problems, setProblems] = useState([]);
  const [locking, setLocking] = useState(false);
  const [barSlot, setBarSlot] = useState(null);
  useEffect(() => setBarSlot(document.getElementById('bar-extra')), []);
  useEffect(() => { window.dispatchEvent(new CustomEvent('closing', { detail: true })); return () => window.dispatchEvent(new CustomEvent('closing', { detail: false })); }, []);
  const F = useSettings().features;
  // "Fuel load" only appears when a tank's stock rose more than the sales explain; "Other sales" can be switched off
  const [noLoad, setNoLoad] = useState([]);
  const loads = loadSuggestions(data).filter((t) => !noLoad.includes(t.tank));
  const skipped = (i) => (i === 4 && loads.length === 0 && stepRef.current !== 4) || i === 7;
  const nxt = (s) => { let n = s + 1; while (n < STEPS.length - 1 && skipped(n)) n++; return n; };
  const prv = (s) => { let n = s - 1; while (n > 0 && skipped(n)) n--; return n; };

  useEffect(() => { cached('workers').then((d) => setWorkers(d.workers)).catch(() => {}); }, []);
  useEffect(() => { if (step === 9) reload(); }, [step]);          // the report is built fresh on the server when it is opened
  const LEAN = new Set(['meter', 'testing', 'next_crew', 'crew_att']);
  const patch = (b) => (p) => {                          // what the server has just accepted, shown at once
    if (b.action === 'meter') return { ...p, meters: p.meters.map((m) => (m.nozzle_id !== b.nozzle_id ? m : { ...m, ...('closing' in b ? { closing: b.closing, source: b.source || m.source, ...(b.photo ? { has_photo: true } : b.source !== 'scan' ? { has_photo: false } : {}) } : {}), ...('worker_id' in b ? { worker_id: b.worker_id || null, worker: (workers.find((w) => String(w.id) === String(b.worker_id)) || {}).name || null } : {}) })) };
    if (b.action === 'testing') return { ...p, meters: p.meters.map((m) => (b.values[m.nozzle_id] === undefined ? m : { ...m, test_litres: Number(b.values[m.nozzle_id]), test_is_default: Math.abs(Number(b.values[m.nozzle_id]) - ((p.testing && p.testing.nozzles[m.nozzle_id]) ?? 0)) < 1e-9 })) };
    if (b.action === 'crew_att') return { ...p, crew: (() => { const slots = b.slots, extra = b.extra, n = slots.filter((x) => x > 0).length + extra.length; return { ...p.crew, slots, extra, confirmed: !!b.confirmed, prefilled: false, present: n, extraCount: Math.max(0, n - p.crew.default), complete: slots.every((x) => x !== null) && n >= 1 }; })() };
    if (b.action === 'next_crew') return { ...p, shift: { ...p.shift, next_crew: b.people ? Object.fromEntries(b.people.filter(Boolean).map((x, i) => ['p' + (i + 1), x])) : b.crew } };
    return p;
  };
  const act = async (body, { quiet = false } = {}) => {
    if (!quiet) setErr(''); setSaving((n) => n + 1);
    const lean = LEAN.has(body.action) && !body.rollover && !('opening' in body);
    try {
      const d = await api('shifts', { method: 'POST', body: { id, ...body, ...(lean ? { lean: true } : {}) } });
      if (d && d.lean && d.action) { setData(patch(body)); setSavedAt(Date.now()); return d; }
      if (d && d.lean) setData((p) => ({ ...p, dips: p.dips.map((x) => (x.tank === d.tank ? { ...x, dip: d.dip, litres: d.litres, ...(d.opening_litres !== undefined ? { opening_litres: d.opening_litres, opening_source: d.opening_source } : {}) } : x)) }));      // a one-tank save: only that tank changes
      else setData(d);
      setSavedAt(Date.now()); return d;
    }
    catch (e) {
      if (!e.status && QUEUEABLE.has(body.action) && !body.rollover && !('opening' in body)) {          // no signal: kept on the phone, sent when it is back
        cqAdd(id, body);
        setData(body.action === 'dip' ? (p) => ({ ...p, dips: p.dips.map((x) => (x.tank !== body.tank ? x : { ...x, ...('dip' in body ? { dip: body.dip } : {}), ...('litres' in body ? { litres: body.litres } : {}), ...('opening_litres' in body ? { opening_litres: body.opening_litres, opening_source: 'typed' } : {}) })) }) : patch(body));
        return { lean: true, queued: true, action: body.action };
      }
      if (quiet) return null; setErr(e.message); window.scrollTo({ top: 0, behavior: 'smooth' }); return null; }
    finally { setSaving((n) => Math.max(0, n - 1)); }
  };
  const reload = async () => { try { setData(await api('shifts?id=' + id)); } catch (e) { setErr(e.message); } };
  async function addWorker(name) { try { const { worker } = await api('workers', { method: 'POST', body: { name } }); setWorkers((w) => [...w, worker]); return worker; } catch (e) { setErr(e.message); return null; } }

  const stepRef = useRef(step); stepRef.current = step;
  const priceFn = useRef(null);                        // set by the price step: confirms (or saves the changed) prices
  const okRef = useRef(false), readyRef = useRef(false), savingRef = useRef(0);
  const nc = data.shift.next_crew || {}, crewSet = true;       // the next shift's people are set (they default to the current ones)
  const dipsSaved = data.dips.every((x) => x.litres != null && x.opening_litres != null);
  const crewDone = !data.crew || data.crew.default == null || !data.crew.slots || (data.crew.complete && data.crew.confirmed), entriesDone = data.entries.every((e) => e.confirmed || ownerPay(e));
  // `ready` lights the Next button the moment the last value is typed; `ok` is true once everything is saved, and only then does the step change
  const ready = [true, dipState.ready || dipsSaved, meterState.ready, true, loads.length === 0, crewDone, entriesDone, true, crewSet, true][step];
  const ok = [true, dipsSaved && (dipState.ready ? dipState.saved : true), meterState.ready && meterState.saved, true, loads.length === 0, crewDone, entriesDone, true, crewSet, true][step];
  const hint = ['Confirm prices', 'Enter the tank readings', 'Enter readings', '', 'Confirm the fuel load', 'Choose salesperson', 'Confirm entries', '', 'Choose the next workers', ''][step];

  okRef.current = ok; readyRef.current = ready; savingRef.current = saving;
  // The keyboard's → / Enter key: go to the next step as soon as this step is complete (it waits a moment for the last value to be saved).
  function advance() {
    const from = stepRef.current; let n = 0;
    const t = setInterval(() => { n++; if (stepRef.current !== from) return clearInterval(t); if (readyRef.current) { clearInterval(t); setStep(nxt(from)); } else if (n > 15) clearInterval(t); }, 200);
  }
  // Next: goes at once when everything is saved; if the last value is still being saved it waits a moment for it
  async function go() {
    const from = stepRef.current;
    if (from === 0) { setWaiting(true); const done = await (priceFn.current ? priceFn.current() : true); setWaiting(false); if (done) setStep(nxt(0)); return; }
    if (readyRef.current) return setStep(nxt(from));
    setWaiting(true);
    for (let i = 0; i < 24; i++) { await new Promise((r) => setTimeout(r, 150)); if (stepRef.current !== from) break; if (readyRef.current) { setStep(nxt(from)); break; } }
    setWaiting(false);
  }
  async function lock() {
    setLocking(true); setErr(''); setProblems([]);
    for (let i = 0; i < 50 && savingRef.current > 0; i++) await new Promise((r) => setTimeout(r, 100));        // let anything still being saved arrive first
    try { const d = await api('shifts', { method: 'POST', body: { action: 'lock', id } }); sealFor = id; setData(d); window.dispatchEvent(new Event('shift-changed')); }
    catch (e) { setErr(e.status ? e.message : tr('seal.offline')); setProblems(e.problems || []); }
    setLocking(false);
  }

  const vis = STEPS.map((_, k) => k).filter((k) => !skipped(k));
  const missingOf = (i) => (i === 1 ? data.dips.some((d) => d.litres == null) : i === 2 ? data.meters.some((m) => !m.not_in_use && m.closing == null) : false);
  return (
    <>
      {barSlot && createPortal(
        <div className="barsteps"><button className="barback" aria-label="Back to shifts" onClick={onExit}>←</button>
          <div className="stepper">{STEPS.map((t, i) => (skipped(i) ? null : <button key={t} className={'dot' + (i === step ? ' on' : i < step ? ' done' : '') + (i < step && missingOf(i) ? ' miss' : '')} onClick={() => setStep(i)} aria-label={`Step ${STEPS.map((_, k) => k).filter((k) => !skipped(k)).indexOf(i) + 1}: ${t}`}><span>{STEPS.map((_, k) => k).filter((k) => !skipped(k)).indexOf(i) + 1}</span><em className="dl">{t}</em></button>))}</div></div>, barSlot)}
      <div className="wizwrap">
      <div className="stepprog" role="progressbar" aria-valuemin={0} aria-valuemax={vis.length} aria-valuenow={Math.max(0, vis.indexOf(step))} aria-label={tr('wiz.stepOf', { a: Math.max(1, vis.indexOf(step) + 1), t: vis.length })}><i style={{ transform: `scaleX(${vis.length > 1 ? Math.max(0, vis.indexOf(step)) / (vis.length - 1) : 1})` }} /></div>
      {err && <div className="warnbox bad" role="alert" data-testid="close-failed">{err}{step === 9 && !problems.length && <> <button type="button" className="mini" data-testid="close-retry" disabled={locking} onClick={lock}>{tr('seal.retry')}</button></>}</div>}
      {step === 0 && <PriceStep data={data} act={act} bind={(f) => { priceFn.current = f; }} />}
      {step === 1 && <TankReading data={data} act={act} onAdvance={advance} onReady={setDip} />}
      {step === 2 && <MeterStep data={data} act={act} onReady={setMeter} onAdvance={advance} />}
      {step === 3 && <TestingStep data={data} act={act} />}
      {step === 4 && <LoadStep data={data} act={act} suggestions={loads} onNoLoad={(tank) => setNoLoad((x) => [...x, tank])} />}
      {step === 5 && <CrewStep data={data} act={act} workers={workers} goWorkers={() => goTab('work')} />}
      {step === 6 && <DebtStep data={data} act={act} role={role} reload={reload} />}
      {step === 7 && <ExtrasStep data={data} act={act} workers={workers} />}
      {step === 8 && <NextCrew data={data} act={act} workers={workers} />}
      {step === 9 && (<>
        <CollectSummary s={data.summary} crew={data.crew} />
        <CashCheck s={data.summary} id={id} />
        <ShiftReport s={data.summary} />
        {problems.length > 0 && <div className="warnbox bad"><b>Fix these first:</b><ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}
      </>)}
      {step < 9 && (
        <div className="wizbar">
          <button disabled={step === 0} onClick={() => setStep(prv(step))}>← Back</button>
          <small className="wizhint">Press Enter or → to continue</small>
          <button className={'primary' + (ready ? ' ready' : '')} data-testid="wiz-next" aria-busy={waiting || undefined} disabled={waiting} aria-disabled={!ready} onClick={() => (ready ? go() : showFirstProblem())}>{waiting ? 'Saving…' : ready ? (step === 0 && !data.shift.prices_confirmed ? tr('price.confirm') : `Next: ${STEP_NEXT[nxt(step)]} →`) : hint}</button>
        </div>)}
      {step === 9 && <div className="wizbar"><button onClick={() => setStep(prv(9))}>← Back</button><HoldButton className="primary ready" data-testid="close-shift-final" disabled={locking} onConfirm={lock} confirmText={tr('hold.closeAsk')}>{locking ? 'Closing…' : tr('hold.close')}</HoldButton></div>}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
// The first thing on the last step: what was sold, the credit, and how much cash each worker has to hand in
function CollectSummary({ s, crew }) {
  const fuels = Object.keys(s.fuelTotals || {}); const workers = s.workers || [];
  const net = workers.reduce((a, w) => a + (w.collection || 0), 0);
  const cell = (k, label, value, cls) => <div key={k} className={'cs-cell' + (cls ? ' ' + cls : '')}><small>{label}</small><b>{value}</b></div>;
  return (
    <section className="card collectsum" data-testid="collect-summary">
      <div className="cs-grid">
        {fuels.flatMap((f) => [cell(f + 'l', tr('sum.litres', { f }), fmtL(s.fuelTotals[f].litres) + ' L'), cell(f + 's', tr('sum.sale', { f }), fmtR(s.fuelTotals[f].amount))])}
        {cell('cr', tr('sum.credit'), fmtR(s.totals.debt), 'credit')}{cell('ts', tr('sum.total'), fmtR(s.totals.sales))}
      </div>
      {crew && crew.default != null && crew.slots && <div className="cs-present" data-testid="cs-present">{tr("rep.workers")}: <b>{tr("att.of", { p: crew.present, d: crew.default })}{crew.extraCount > 0 ? " " + tr("att.extra", { n: crew.extraCount }) : ""}</b></div>}
      <div className="cs-net" data-testid="net-cash"><small>{tr('sum.net')}</small><b>{fmtR(net)}</b></div>
      {workers.length > 0 && !(workers.length === 1 && /^(Whole shift|Not chosen)$/.test(workers[0].name)) && <div className="cs-workers">{workers.map((w) => <div key={w.name} className="cs-w" data-testid="worker-collect"><span>{tr('sum.collect', { n: w.name })}</span><b>{fmtR(w.collection || 0)}</b></div>)}</div>}
    </section>
  );
}

// "Check the cash": what the shift has to account for (total sales, the report's own figure) against the credit given and what you received in cash, UPI and card.
// It is a calculator for the manager: nothing typed here is saved or changes any figure.
function CashCheck({ s }) {
  const [v, setV] = useState({ cash: '', upi: '', card: '' });
  const n = (k) => { const x = Number(String(v[k]).replace(',', '.')); return Number.isFinite(x) && x > 0 ? x : 0; };
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value.replace(/[^0-9.]/g, '').replace(/^(\d*\.\d{0,2}).*$/, '$1') });
  const parts = [{ key: 'credit', label: tr('cash.credit'), value: s.totals.debt || 0 }, { key: 'cash', label: tr('cash.cash'), value: n('cash') }, { key: 'upi', label: 'UPI', value: n('upi') }, { key: 'crd', label: tr('cash.card'), value: n('card') }];
  return (
    <section className="card cashcheck" data-testid="cash-check">
      <h3>{tr('cash.title')}</h3>
      <div className="cc-in">{['cash', 'upi', 'card'].map((k) => <label key={k}><span>{k === 'upi' ? 'UPI' : tr('cash.' + k)}</span><input inputMode="decimal" data-testid={'cashchk-' + k} placeholder="₹" value={v[k]} onChange={set(k)} /></label>)}</div>
      <BalanceBar expected={s.totals.sales} parts={parts} />
      <small className="muted">{tr('cash.note')}</small>
    </section>
  );
}

/* ------------------------------------------------------------------ */
function Closed({ data, setData, role, onExit }) {
  const [msg, setMsg] = useState('');
  const [seal, setSeal] = useState(() => { const f = sealFor === data.shift.id; if (f) sealFor = null; return f ? 0 : 3; });      // 0 folds, 1 stamp, 2 buttons, 3 done; 3 at once for a shift opened later
  useEffect(() => {
    if (seal >= 3) return undefined;
    const t = [setTimeout(() => setSeal((x) => Math.max(x, 1)), 400), setTimeout(() => setSeal((x) => Math.max(x, 2)), 620), setTimeout(() => setSeal(3), 1000)];
    return () => t.forEach(clearTimeout);
  }, []);                                                          // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (seal === 1) haptic(15); }, [seal]);        // one light tick as the stamp lands
  const [pdfBusy, setPdfBusy] = useState(false);
  const s = data.summary, sh = data.shift;
  const cfg = useSettings(), F = cfg.features;
  async function pdf() { setPdfBusy(true); try { await downloadShiftPdf(s, { lockedBy: sh.locked_by, lockedAt: sh.locked_at, pumpName: cfg.heading || pumpName(), footer: cfg.footer_text, contact: { phone: cfg.phone, email: cfg.email, address: cfg.address }, logos: { left: leftLogo(cfg), right: cfg.logo_right }, tally: data.tally && data.tally.tallied_at ? data.tally : undefined }); } catch (e) { setMsg('Could not make the PDF: ' + e.message); } setPdfBusy(false); }
  async function edit() {
    const reason = window.prompt('Why do you need to change this closed shift? (kept in the history)');
    if (!reason) return;
    try { setData(await api('shifts', { method: 'POST', body: { action: 'unlock', id: sh.id, reason } })); } catch (e) { setMsg(e.message); }
  }
  const act = async (body) => { try { const d = await api('shifts', { method: 'POST', body: { id: sh.id, ...body } }); setData(d); return d; } catch (e) { setMsg(e.message); return null; } };
  const [showReport, setShowReport] = useState(false);
  return (
    <>
      <div className={'card okcard seal s' + seal} data-testid="shift-submitted" data-seal={seal} onClick={() => seal < 3 && setSeal(3)}>
        <div className="okmark"><Icon name="check" size={42} /></div>
        {seal < 3 && <div className="stamp" aria-hidden="true">{tr('seal.closed')}</div>}
        <h2>Shift submitted successfully</h2>
        <p style={{ margin: 0 }}><b>Shift {sh.shift_no}</b> · {fmtDate(sh.shift_date)}</p>
        <div className={'sealbtns' + (seal < 2 ? ' hide' : '')}>
        {F.pdf && <button className="primary big" disabled={pdfBusy} data-testid="download-pdf" onClick={pdf}>{pdfBusy ? 'Making PDF…' : '⬇ Download PDF report'}</button>}
        {msg && <p className="err">{msg}</p>}
        </div>
      </div>
      {F.whatsapp && <div className={'sealbtns' + (seal < 2 ? ' hide' : '')}><Statements data={data} act={act} /></div>}
      <div className="row okrow"><button onClick={edit}>Edit</button><button className="primary" onClick={onExit}>Done</button></div>
      <button className="ghost" onClick={() => setShowReport(!showReport)}>{showReport ? 'Hide report' : 'View report'}</button>
      {showReport && <ShiftReport s={s} tally={data.tally} />}
    </>
  );
}
