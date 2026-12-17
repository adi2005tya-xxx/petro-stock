import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { fmtR, fmtSigned, signClass } from '../close/fmt.js';
import ShiftReport from '../close/Report.jsx';
import { downloadShiftPdf } from '../close/pdf.js';
import { useSettings, pumpName } from '../settings.js';
import { leftLogo } from '../../shared/brand.js';
import { FUEL_CODE } from '../config.js';
import { WorkerBlock, AnotherPerson } from './Collect.jsx';
import { ShiftTag } from '../components.jsx';
import RangeDownload from './RangeDownload.jsx';

const when = (t) => new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const sumOf = (w) => Math.round(w.collections.reduce((a, c) => a + c.total, 0) * 100) / 100;
const STATE = { closed: 'closed by the manager · waiting for you', tallied: 'confirmed' };

const CHEV = <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;

// Who is on which machine in this shift
function Crew({ crew }) {
  const list = (crew || []).filter((c) => c.name);
  if (!list.length) return <p className="muted" style={{ margin: 0 }}>Nobody is set on the machines for this shift yet. The manager picks the next crew when closing the previous shift.</p>;
  return <div className="crewrow">{list.map((c) => <span key={c.nozzle_id} className="crewchip"><i className={'fcode ' + c.fuel}>{FUEL_CODE[c.fuel] || c.fuel}</i>{c.name}</span>)}</div>;
}

// What is inside an opened shift: who is on which machine, the collections, then the shift report (with the time it was generated).
function ShiftBody({ s, reload, onEdit }) {
  const [full, setFull] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [pdfBusy, setPdfBusy] = useState(false);
  const cfg = useSettings();
  const loadFull = () => (s.id ? api('shifts?id=' + s.id).then(setFull).catch((e) => setErr(e.message)) : Promise.resolve());
  useEffect(() => { setFull(null); loadFull(); }, [s.id]);       // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = async () => { await reload(); await loadFull(); };
  async function post(body) { setErr(''); setBusy(true); try { const r = await api('shifts', { method: 'POST', body }); setBusy(false); return r; } catch (e) { setErr(e.message); setBusy(false); return null; } }
  const add = async (name, v) => { const r = await post({ action: 'tally_collect_add', date: s.date, no: s.no, worker_name: name, ...v }); if (r) { await refresh(); return true; } return false; };
  const del = async (c) => { if (await post({ action: 'tally_collect_del', collection_id: c.id })) await refresh(); };
  const act = async (action) => { const r = await post({ action, id: s.id }); if (r) { await refresh(); return true; } return false; };

  const done = s.status === 'tallied', closed = s.status === 'closed';
  const totalNeed = s.workers.reduce((a, w) => a + (w.needed || 0), 0);
  const have = s.workers.filter((w) => w.collections.length);
  const totalGot = have.reduce((a, w) => a + sumOf(w), 0);
  const allIn = s.workers.length > 0 && have.length === s.workers.length;
  // The owner can correct the report: the tally is reopened if it was done, the shift is unlocked (with a reason, kept in the history) and opens in the editor
  async function editReport() {
    const reason = window.prompt('Why are you changing this report? (kept in the history)'); if (!reason) return;
    if (done && !(await post({ action: 'tally_reopen', id: s.id }))) return;
    if (await post({ action: 'unlock', id: s.id, reason })) onEdit();
  }
  async function pdf() {
    setPdfBusy(true); setErr('');
    try { await downloadShiftPdf(full.summary, { lockedBy: full.shift.locked_by, lockedAt: full.shift.locked_at, pumpName: cfg.heading || pumpName(), footer: cfg.footer_text, report: cfg.report, logos: { left: leftLogo(cfg), right: cfg.logo_right }, tally: full.tally }); }
    catch (e) { setErr('Could not make the PDF: ' + e.message); }
    setPdfBusy(false);
  }
  return (
    <div className="shiftbody">
      {err && <div className="warnbox bad">{err}</div>}
      <div className="tallysplit">
        <div className="tallymain">
          <div className="subcard"><h4>On duty</h4><Crew crew={s.crew} /></div>

          <div className="subcard">
            <h4>Collections</h4>
            {!closed && !done && <small className="muted">{s.status === 'running' ? 'The shift is running. The needed amount appears when the manager closes it.' : 'Not started yet. Cash taken early is kept against this shift.'}</small>}
            <div className="tw-list">
              {s.workers.map((w) => <WorkerBlock key={w.name} name={w.name} extra={w.extra} needed={w.needed} busy={busy} locked={done} collections={w.collections} onAdd={add} onDel={del} />)}
              {!s.workers.length && <p className="muted" style={{ margin: 0 }}>Nobody to collect from yet. Add a person below.</p>}
              {!done && <AnotherPerson busy={busy} onAdd={add} />}
              {(closed || done) && s.workers.length > 0 && (
                <div className="tw total">
                  <div className="tw-name">Total</div>
                  <div className="tw-line"><span>Needed</span><b>{fmtR(totalNeed)}</b></div>
                  <div className="tw-line"><span>Collected</span><b>{have.length ? fmtR(totalGot) : '—'}</b></div>
                  <div className="tw-line net"><span>Net</span><b className={allIn ? signClass(totalGot - totalNeed) : ''}>{allIn ? fmtSigned(totalGot - totalNeed) : `${s.workers.length - have.length} left`}</b></div>
                </div>)}
            </div>
            {closed && <button className="primary big" disabled={busy || !allIn} onClick={async () => { if (await act('tally_confirm')) window.scrollTo({ top: 0 }); }}>{busy ? 'Saving…' : allIn ? 'Confirm this shift ✓' : 'Collect from everyone first'}</button>}
            {done && (<>
              <small className="muted">Confirmed by {s.tallied_by || 'owner'} on {when(s.tallied_at)}. The manager can no longer change this shift. Any shortage stays with the worker for this shift only.</small>
              <button disabled={busy} onClick={() => window.confirm('Reopen this shift to change the cash collected?') && act('tally_reopen')}>Reopen to change</button>
            </>)}
          </div>
        </div>

        <div className="tallyreport">
          <div className="subcard reportcard">
            <div className="step"><h4 style={{ margin: 0 }}>Shift report</h4>
              <span className="row" style={{ flex: 'none' }}>{(closed || done) && <button className="mini" disabled={busy} onClick={editReport}>✎ Edit report</button>}{full && <button className="mini" disabled={pdfBusy} onClick={pdf}>{pdfBusy ? 'Making…' : done ? '⬇ Final PDF' : '⬇ PDF'}</button>}</span></div>
            {(closed || done) ? (
              <>
                <small className="muted">Generated {s.locked_at ? when(s.locked_at) : ''}{s.locked_by ? ' · closed by the manager' : ''}{done ? ' · with the cash tally' : ''}</small>
                {!full ? <p className="muted">Loading…</p> : <ShiftReport s={full.summary} tally={full.tally} />}
              </>
            ) : (<>
              <p className="muted" style={{ margin: 0 }}>The report is generated when the manager closes this shift.</p>
              {s.draft && <button onClick={onEdit}>✎ Open the report being edited</button>}
            </>)}
          </div>
        </div>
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
        <span className="sh-amt">{s.needed != null ? `${fmtR(s.collected)} of ${fmtR(s.needed)}` : s.collected ? fmtR(s.collected) + ' so far' : 'nothing yet'}</span>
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
  const ready = latest.filter((x) => x.workers.length > 0 && x.workers.every((w) => w.collections.length > 0));
  async function completeAll() {
    if (!window.confirm(`Confirm ${ready.length} shift${ready.length === 1 ? '' : 's'}?\n\n` + ready.map((x) => `${x.date} · Shift ${x.no}`).join('\n') + '\n\nThe manager can no longer change them.')) return;
    setErr('');
    let n = 0;
    for (const x of ready) { try { await api('shifts', { method: 'POST', body: { action: 'tally_confirm', id: x.id } }); n++; } catch (e) { setErr(`${x.date} · Shift ${x.no}: ${e.message}`); break; } }
    setSel(null); await reload(); if (n) setDoneMsg(`${n} shift${n === 1 ? '' : 's'} confirmed.`);
  }
  const older = async () => { const n = more + 20; setMore(n); await loadP(n); };
  return (
    <div className="shiftlist">
      <div className="step tallytitle"><h3 style={{ margin: 0 }}>Shifts</h3></div>
      {err && <div className="warnbox bad">{err}</div>}

      <div className="step tallytitle"><h4 style={{ margin: 0 }}>Latest</h4>{latest.length > 0 && <span className="badge warn">{latest.length} to confirm</span>}</div>
      <small className="muted">A shift appears here as soon as the manager closes it. Collect the cash from each person, then confirm. After you confirm, the manager cannot change it. You can still correct it yourself.</small>
      {latest.map((s) => <ShiftCard key={s.key} s={s} open={s.key === sel} onToggle={() => toggle(s.key)} reload={reload} onEdit={goEdit} />)}
      {!latest.length && <div className="card empty" data-testid="latest-empty"><b>✓</b>Nothing waiting. The next shift shows here when the manager closes it.</div>}
      {latest.length > 0 && (
        <div className="completeall">
          <button className="primary big" disabled={!ready.length} onClick={completeAll}>{ready.length ? `Confirm all ${ready.length} ready shift${ready.length === 1 ? '' : 's'}` : 'Collect from everyone first'}</button>
          {latest.length > ready.length && <small className="muted">{latest.length - ready.length} shift{latest.length - ready.length === 1 ? ' still needs' : 's still need'} collections from everyone before it can be confirmed.</small>}
        </div>)}
      {doneMsg && <div className="warnbox">{doneMsg}</div>}

      <div className="step tallytitle" style={{ marginTop: 10 }}><h4 style={{ margin: 0 }}>Completed</h4><span className="badge">{p.done_total ?? p.done.length}</span></div>
      <small className="muted">Every confirmed shift is saved here. Open one to see the report, correct it or download it.</small>
      <RangeDownload />
      <div className="donelist">{p.done.map((s) => <ShiftCard key={s.key} s={s} open={s.key === sel} onToggle={() => toggle(s.key)} reload={reload} onEdit={goEdit} />)}</div>
      {p.done_total > p.done.length && <button className="big" onClick={older}>{`Show older shifts (${p.done_total - p.done.length} more)`}</button>}
      {!p.done.length && <p className="muted" style={{ margin: 0 }}>No confirmed shifts yet.</p>}
    </div>
  );
}
