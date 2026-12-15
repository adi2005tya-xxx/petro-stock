import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useBackStep } from '../nav.js';
import { fmtDate, fmtR } from '../close/fmt.js';
import ShiftReport from '../close/Report.jsx';
import { downloadShiftPdf } from '../close/pdf.js';
import { useSettings, pumpName } from '../settings.js';
import { leftLogo } from '../../shared/brand.js';
import { WorkerBlock, AnotherPerson } from './Collect.jsx';
import { ShiftTag } from '../components.jsx';

const diffText = (d) => (Math.abs(d) < 0.005 ? 'Matches' : d < 0 ? `Short ${fmtR(-d)}` : `Excess ${fmtR(d)}`);
const diffClass = (d) => (Math.abs(d) < 0.005 ? 'ok' : d < 0 ? 'short' : 'excess');
const dayText = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' });

// Cash collection for every shift that is not finished: 3 or 4 can be going on together (a holiday, a late count...). Pick the shift the cash belongs to.
function PendingShifts({ onOpen }) {
  const [d, setD] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [sel, setSel] = useState(null);
  const load = () => api('shifts?pending=1').then((x) => { setD(x); setErr(''); setSel((k) => k || (x.shifts.find((s) => s.status === 'closed') || x.shifts.find((s) => s.status === 'running') || x.shifts[0]).key); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (!d) return <div className="card">{err ? <p className="err">{err}</p> : <p className="muted">Loading…</p>}</div>;
  const cur = d.shifts.find((s) => s.key === sel) || d.shifts[0];
  const label = { tallied: 'tallied', closed: 'closed · needs count', running: 'running', upcoming: 'next' };
  const isDone = cur.status === 'tallied';
  async function add(name, v) {
    setBusy(true); setErr('');
    try { await api('shifts', { method: 'POST', body: { action: 'tally_collect_add', date: cur.date, no: cur.no, worker_name: name, ...v } }); await load(); setBusy(false); return true; }
    catch (e) { setErr(e.message); setBusy(false); return false; }
  }
  async function del(c) { try { await api('shifts', { method: 'POST', body: { action: 'tally_collect_del', collection_id: c.id } }); await load(); } catch (e) { setErr(e.message); } }
  const names = cur.workers;
  return (
    <div className="card">
      <div className="step"><h3 style={{ margin: 0 }}>Collecting cash</h3><span className="badge warn">{d.shifts.filter((s) => s.status === 'closed').length} waiting · {d.shifts.filter((s) => s.status === 'running' || s.status === 'upcoming').length} open</span></div>
      <small className="muted">Choose the shift the cash belongs to. Cash from an earlier shift that was missed (a holiday, a late count) goes against that shift, with the day it was really collected.</small>
      <div className="shiftchips" role="tablist">
        {d.shifts.map((s) => (
          <button key={s.key} role="tab" aria-selected={s.key === cur.key} className={'schip ' + s.status + (s.key === cur.key ? ' on' : '')} onClick={() => setSel(s.key)}>
            <ShiftTag date={s.date} no={s.no} short /><small>{label[s.status]}</small>
            <small>{s.needed != null ? `${fmtR(s.collected)} of ${fmtR(s.needed)}` : s.collected ? fmtR(s.collected) + ' so far' : 'nothing yet'}</small></button>))}
      </div>
      {err && <p className="err">{err}</p>}
      <div className="selhead"><ShiftTag date={cur.date} no={cur.no} /><span className="muted">{cur.status === 'tallied' ? 'Already tallied' : cur.status === 'closed' ? 'Closed by the manager — the needed amount is known' : cur.status === 'running' ? 'Running now — needed appears when it is closed' : 'Not started yet'}</span></div>
      <div className="tw-list">
        {names.map((w) => <WorkerBlock key={w.name} name={w.name} needed={w.needed} busy={busy} locked={isDone} collections={w.collections} onAdd={add} onDel={del} />)}
        {!names.length && <p className="muted" style={{ margin: 0 }}>Nobody is set for this shift yet. The manager picks the next crew when closing the previous shift — or add a person below.</p>}
        {!isDone && <AnotherPerson busy={busy} onAdd={add} />}
      </div>
      {cur.status === 'closed' && <button className="primary big" onClick={() => onOpen(cur.id)}>Open the full tally, PDF and confirm ▸</button>}
      {isDone && <button className="big" onClick={() => onOpen(cur.id)}>Open the final tally and PDF ▸</button>}
    </div>
  );
}

// Tally: the owner collects the cash from each worker (one or many times), sees what was needed, and confirms.
export default function Tally({ initialId, onChanged }) {
  const [list, setList] = useState(null);
  const [open, setOpen] = useState(initialId || null);
  const [err, setErr] = useState('');
  const load = () => api('shifts?dashboard=1').then((d) => { setList(d); setErr(''); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  useBackStep(!!open, () => { setOpen(null); load(); onChanged?.(); });
  if (open) return <TallyShift id={open} onDone={() => { setOpen(null); load(); onChanged?.(); }} />;
  if (!list) return <div className="card">{err ? <p className="err">{err}</p> : <p className="muted">Loading…</p>}</div>;
  return (
    <>
      <PendingShifts onOpen={setOpen} />
      <div className="card">
        <div className="step"><h3>Waiting for your count</h3><span className={'badge ' + (list.to_tally.length ? 'warn' : 'ok')}>{list.to_tally.length || 'All done'}</span></div>
        {!list.to_tally.length && <div className="empty"><b>✅</b>Every closed shift has been tallied.</div>}
        {list.to_tally.map((p) => (
          <button key={p.id} className="rowbtn" onClick={() => setOpen(p.id)}><span><ShiftTag date={p.shift_date} no={p.shift_no} /><small>closed by the manager · waiting for your count</small></span><b>{p.totals ? fmtR(p.totals.sales) : ''}</b></button>))}
      </div>
      <div className="card">
        <h3>Tallied shifts</h3>
        {!list.tallied.length && <div className="empty"><b>📒</b>Counted shifts will be listed here.</div>}
        {list.tallied.map((p) => { const d = p.handed - p.needed; return (
          <button key={p.id} className="rowbtn faded" onClick={() => setOpen(p.id)}><span><ShiftTag date={p.shift_date} no={p.shift_no} /><small>tallied · needed {fmtR(p.needed)}</small></span><b className={'diff ' + diffClass(d)}>{diffText(d)}</b></button>); })}
      </div>
    </>
  );
}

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

function TallyShift({ id, onDone }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [pdfBusy, setPdfBusy] = useState(false);
  const cfg = useSettings();
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 960px)').matches);
  useEffect(() => { const m = window.matchMedia('(min-width: 960px)'), f = () => setWide(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  const reload = () => api('shifts?id=' + id).then(setD).catch((e) => setErr(e.message));
  useEffect(() => { reload(); }, [id]);
  if (!d) return <div className="card">{err ? <p className="err">{err}</p> : <p className="muted">Loading…</p>}</div>;
  const t = d.tally, done = !!t.tallied_at;
  const handedOf = (r) => r.handed;
  const totalNeed = t.rows.reduce((a, r) => a + r.needed, 0);
  const filled = t.rows.filter((r) => r.handed !== null && r.handed !== undefined);
  const totalHanded = filled.reduce((a, r) => a + r.handed, 0);
  const allIn = filled.length === t.rows.length && t.rows.length > 0;
  const diff = totalHanded - totalNeed;
  async function post(body) {
    setErr(''); setBusy(true);
    try { const r = await api('shifts', { method: 'POST', body }); setBusy(false); return r; }
    catch (e) { setErr(e.message); setBusy(false); return null; }
  }
  const add = async (name, v) => { const r = await post({ action: 'tally_collect_add', date: d.shift.shift_date, no: d.shift.shift_no, worker_name: name, ...v }); if (r) { await reload(); return true; } return false; };
  const del = async (c) => { if (await post({ action: 'tally_collect_del', collection_id: c.id })) await reload(); };
  const act = async (action) => { const r = await post({ action, id }); if (r) { setD(r); return r; } return null; };
  async function pdf() {
    setPdfBusy(true); setErr('');
    try { await downloadShiftPdf(d.summary, { lockedBy: d.shift.locked_by, lockedAt: d.shift.locked_at, pumpName: cfg.heading || pumpName(), footer: cfg.footer_text, report: cfg.report, logos: { left: leftLogo(cfg), right: cfg.logo_right }, tally: t }); }
    catch (e) { setErr('Could not make the PDF: ' + e.message); }
    setPdfBusy(false);
  }
  return (
    <div className="tallysplit">
      <div className="tallymain">
        <div className="card tallyhead">
          <div className="step"><div><h3 style={{ margin: 0 }}><ShiftTag date={d.shift.shift_date} no={d.shift.shift_no} /></h3><small className="muted">sales {fmtR(d.summary.totals.sales)} · credit {fmtR(d.summary.totals.debt)}</small></div>
            {done ? <span className="badge ok">Tallied</span> : <span className="badge warn">Counting</span>}</div>
        </div>
        {err && <div className="warnbox bad">{err}</div>}
        <div className="card">
          <div className="tw-list">
            {t.rows.map((r) => <WorkerBlock key={r.name} name={r.name} needed={r.needed} busy={busy} locked={done} collections={r.collections || []} onAdd={add} onDel={del} />)}
            {!done && <AnotherPerson busy={busy} onAdd={add} />}
            <div className="tw total">
              <div className="tw-name">Total</div>
              <div className="tw-line"><span>Needed</span><b>{fmtR(totalNeed)}</b></div>
              <div className="tw-line"><span>Collected</span><b>{filled.length ? fmtR(totalHanded) : '—'}</b></div>
              <div className="tw-line net"><span>Net</span><b className={allIn ? diffClass(diff) : ''}>{allIn ? diffText(diff) : `${t.rows.length - filled.length} left`}</b></div>
            </div>
          </div>
          {!t.rows.length && <p className="muted">No worker sales in this shift.</p>}
          {done ? (
            <>
              <small className="muted">Tallied by {t.tallied_by || 'owner'} on {new Date(t.tallied_at).toLocaleString('en-IN')}. Any shortage stays with the worker for this shift only.</small>
              <button className="primary big" disabled={pdfBusy} onClick={pdf}>{pdfBusy ? 'Making PDF…' : '⬇ Download final PDF (with the cash tally)'}</button>
              <div className="row"><button disabled={busy} onClick={() => window.confirm('Reopen this tally to change the cash collected?') && act('tally_reopen')}>Reopen to change</button>
                <button onClick={onDone}>Done</button></div>
            </>) : (
            <button className="primary big" disabled={busy || !allIn} onClick={async () => { if (await act('tally_confirm')) window.scrollTo({ top: 0 }); }}>{busy ? 'Saving…' : allIn ? 'Confirm tally ✓' : 'Collect from everyone first'}</button>)}
        </div>
      </div>
      {wide
        ? <PdfPane d={d} tally={{ tallied_by: t.tallied_by, tallied_at: t.tallied_at, rows: t.rows.map((r) => ({ name: r.name, needed: r.needed, handed: r.handed, collections: r.collections })).filter((r) => r.handed != null) }} />
        : <div className="tallyreport">
            <h3 className="tallyh">All accounts of this shift</h3>
            <ShiftReport s={d.summary} tally={t} />
          </div>}
    </div>
  );
}
