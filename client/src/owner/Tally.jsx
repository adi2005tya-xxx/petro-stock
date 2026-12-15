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

const when = (t) => new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const sumOf = (w) => Math.round(w.collections.reduce((a, c) => a + c.total, 0) * 100) / 100;
const STATE = { closed: 'closed · needs count', running: 'running', upcoming: 'next', tallied: 'done' };

const CHEV = <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;

// The report as the real PDF, so the owner sees exactly the paper that will be kept (laptop). It follows the cash as it is typed.
function PdfPane({ d, tally }) {
  const cfg = useSettings();
  const [url, setUrl] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const last = useRef('');
  const key = JSON.stringify(tally.rows) + tally.tallied_at;
  useEffect(() => {
    let dead = false;
    const t = setTimeout(async () => {
      setBusy(true); setErr('');
      try {
        const { makeShiftPdf } = await import('../close/pdf.js');
        const doc = await makeShiftPdf(d.summary, { lockedBy: d.shift.locked_by, lockedAt: d.shift.locked_at, pumpName: cfg.heading || pumpName(), footer: cfg.footer_text, report: cfg.report, logos: { left: leftLogo(cfg), right: cfg.logo_right }, tally });
        if (dead) return;
        const u = doc.output('bloburl'); if (last.current) URL.revokeObjectURL(last.current); last.current = u; setUrl(u);
      } catch (e) { if (!dead) setErr(e.message); }
      if (!dead) setBusy(false);
    }, 450);
    return () => { dead = true; clearTimeout(t); };
  }, [key]);                                                    // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="pdfpane">
      <div className="pdfbar"><b>Shift report (PDF)</b><span className="muted">{busy ? 'updating…' : tally.tallied_at ? 'final' : 'draft — becomes the cash tally once you confirm'}</span>{url && <a className="mini" href={url} target="_blank" rel="noreferrer">Open ↗</a>}</div>
      {err && <p className="err">{err}</p>}
      {url ? <iframe title="Shift report PDF" src={url + '#toolbar=0&navpanes=0&view=FitH'} /> : <div className="pdfblank">Making the report…</div>}
    </div>
  );
}

// Who is on which machine in this shift
function Crew({ crew }) {
  const list = (crew || []).filter((c) => c.name);
  if (!list.length) return <p className="muted" style={{ margin: 0 }}>Nobody is set on the machines for this shift yet. The manager picks the next crew when closing the previous shift.</p>;
  return <div className="crewrow">{list.map((c) => <span key={c.nozzle_id} className="crewchip"><i className={'fcode ' + c.fuel}>{FUEL_CODE[c.fuel] || c.fuel}</i>{c.name}</span>)}</div>;
}

// What is inside an opened shift: who is on which machine, the collections, then the shift report (with the time it was generated).
function ShiftBody({ s, reload }) {
  const [full, setFull] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [pdfBusy, setPdfBusy] = useState(false);
  const cfg = useSettings();
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 960px)').matches);
  useEffect(() => { const m = window.matchMedia('(min-width: 960px)'), f = () => setWide(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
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
  const tallyForPdf = { tallied_by: s.tallied_by, tallied_at: s.tallied_at, rows: s.workers.map((w) => ({ name: w.name, needed: w.needed, handed: w.collections.length ? sumOf(w) : null, collections: w.collections })).filter((r) => r.handed != null) };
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
              {s.workers.map((w) => <WorkerBlock key={w.name} name={w.name} needed={w.needed} busy={busy} locked={done} collections={w.collections} onAdd={add} onDel={del} />)}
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
            {closed && <button className="primary big" disabled={busy || !allIn} onClick={async () => { if (await act('tally_confirm')) window.scrollTo({ top: 0 }); }}>{busy ? 'Saving…' : allIn ? 'Confirm tally ✓' : 'Collect from everyone first'}</button>}
            {done && (<>
              <small className="muted">Tallied by {s.tallied_by || 'owner'} on {when(s.tallied_at)}. Any shortage stays with the worker for this shift only.</small>
              <button disabled={busy} onClick={() => window.confirm('Reopen this tally to change the cash collected?') && act('tally_reopen')}>Reopen to change</button>
            </>)}
          </div>
        </div>

        <div className="tallyreport">
          <div className="subcard reportcard">
            <div className="step"><h4 style={{ margin: 0 }}>Shift report</h4>{full && <button className="mini" disabled={pdfBusy} onClick={pdf}>{pdfBusy ? 'Making…' : done ? '⬇ Final PDF' : '⬇ PDF'}</button>}</div>
            {(closed || done) ? (
              <>
                <small className="muted">Generated {s.locked_at ? when(s.locked_at) : ''}{s.locked_by ? ' · closed by the manager' : ''}{done ? ' · with the cash tally' : ''}</small>
                {!full ? <p className="muted">Loading…</p> : wide ? <PdfPane d={full} tally={tallyForPdf} /> : <ShiftReport s={full.summary} tally={full.tally} />}
              </>
            ) : <p className="muted" style={{ margin: 0 }}>The report is generated when the manager closes this shift.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

// One card per shift: the header is the button; opening it shows everything inside the same card. Remaining shifts on top, completed ones faded below.
function ShiftCard({ s, open, onToggle, reload }) {
  return (
    <section className={'shiftcard ' + s.status + (open ? ' open' : '')} data-key={s.key}>
      <button className="shifthead" aria-expanded={open} onClick={onToggle}>
        <span className="sh-main"><ShiftTag date={s.date} no={s.no} /><small className="sh-state">{STATE[s.status]}</small></span>
        <span className="sh-amt">{s.needed != null ? `${fmtR(s.collected)} of ${fmtR(s.needed)}` : s.collected ? fmtR(s.collected) + ' so far' : 'nothing yet'}</span>
        <span className="sh-chev">{CHEV}</span>
      </button>
      {open && <ShiftBody s={s} reload={reload} />}
    </section>
  );
}

export default function Tally({ initialId, onChanged }) {
  const [p, setP] = useState(null); const [sel, setSel] = useState(null); const [err, setErr] = useState('');
  const loadP = () => api('shifts?pending=1').then((x) => { setP(x); setErr(''); return x; }).catch((e) => { setErr(e.message); return null; });
  useEffect(() => { loadP().then((x) => { if (!x) return; const pick = (initialId && x.shifts.find((s) => s.id === initialId)) || x.pending.find((s) => s.status === 'closed'); setSel(pick ? pick.key : null); }); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return <div className="card">{err ? <p className="err">{err}</p> : <p className="muted">Loading…</p>}</div>;
  const reload = async () => { const x = await loadP(); onChanged?.(); return x; };
  const toggle = (k) => setSel((c) => (c === k ? null : k));
  return (
    <div className="shiftlist">
      <div className="step tallytitle"><h3 style={{ margin: 0 }}>Tally</h3><span className="badge warn">{p.pending.filter((s) => s.status === 'closed').length} to count</span></div>
      {err && <div className="warnbox bad">{err}</div>}
      {p.pending.map((s) => <ShiftCard key={s.key} s={s} open={s.key === sel} onToggle={() => toggle(s.key)} reload={reload} />)}
      {p.done.length > 0 && <small className="muted donehead">Completed</small>}
      <div className="donelist">{p.done.map((s) => <ShiftCard key={s.key} s={s} open={s.key === sel} onToggle={() => toggle(s.key)} reload={reload} />)}</div>
    </div>
  );
}
