import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useBackStep } from '../nav.js';
import { fmtDate, fmtR, num } from '../close/fmt.js';
import ShiftReport from '../close/Report.jsx';
import { downloadShiftPdf } from '../close/pdf.js';
import { useSettings, pumpName } from '../settings.js';
import { leftLogo } from '../../shared/brand.js';

const diffText = (d) => (Math.abs(d) < 0.005 ? 'Matches' : d < 0 ? `Short ${fmtR(-d)}` : `Excess ${fmtR(d)}`);
const diffClass = (d) => (Math.abs(d) < 0.005 ? 'ok' : d < 0 ? 'short' : 'excess');

// Tally: the owner counts the cash each worker handed in and compares it with what they needed to hand in.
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
      <div className="card">
        <div className="step"><h3>Waiting for your count</h3><span className={'badge ' + (list.to_tally.length ? 'warn' : 'ok')}>{list.to_tally.length || 'All done'}</span></div>
        {!list.to_tally.length && <div className="empty"><b>✅</b>Every closed shift has been tallied.</div>}
        {list.to_tally.map((p) => (
          <button key={p.id} className="rowbtn" onClick={() => setOpen(p.id)}><span>{fmtDate(p.shift_date)}<small>Shift {p.shift_no} · closed by the manager</small></span><b>{p.totals ? fmtR(p.totals.sales) : ''}</b></button>))}
      </div>
      <div className="card">
        <h3>Tallied shifts</h3>
        {!list.tallied.length && <div className="empty"><b>📒</b>Counted shifts will be listed here.</div>}
        {list.tallied.map((p) => { const d = p.handed - p.needed; return (
          <button key={p.id} className="rowbtn" onClick={() => setOpen(p.id)}><span>{fmtDate(p.shift_date)}<small>Shift {p.shift_no} · needed {fmtR(p.needed)}</small></span><b className={'diff ' + diffClass(d)}>{diffText(d)}</b></button>); })}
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
  const [vals, setVals] = useState({});          // name -> {handed, note} (text being typed)
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [pdfBusy, setPdfBusy] = useState(false);
  const cfg = useSettings();
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 960px)').matches);
  useEffect(() => { const m = window.matchMedia('(min-width: 960px)'), f = () => setWide(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  const rowsRef = useRef({});
  useEffect(() => { api('shifts?id=' + id).then((x) => { setD(x); setVals(Object.fromEntries(x.tally.rows.map((r) => [r.name, { handed: r.handed ?? '', note: r.note || '' }]))); }).catch((e) => setErr(e.message)); }, [id]);
  if (!d) return <div className="card">{err ? <p className="err">{err}</p> : <p className="muted">Loading…</p>}</div>;
  const t = d.tally, done = !!t.tallied_at;
  rowsRef.current = vals;
  const body = () => t.rows.map((r) => ({ name: r.name, handed: rowsRef.current[r.name]?.handed ?? '', note: rowsRef.current[r.name]?.note || '' }));
  const set = (name, k, v) => setVals((x) => ({ ...x, [name]: { ...x[name], [k]: v } }));
  async function call(action, extra = {}) {
    setErr(''); setBusy(true);
    try { const r = await api('shifts', { method: 'POST', body: { action, id, ...extra } }); setD(r); setBusy(false); return r; }
    catch (e) { setErr(e.message); setBusy(false); return null; }
  }
  const save = () => (done ? null : call('tally_save', { rows: body() }));
  const handedOf = (r) => (done ? r.handed : num(vals[r.name]?.handed));
  const totalNeed = t.rows.reduce((a, r) => a + r.needed, 0);
  const filled = t.rows.filter((r) => handedOf(r) !== null && handedOf(r) !== undefined);
  const totalHanded = filled.reduce((a, r) => a + handedOf(r), 0);
  const allIn = filled.length === t.rows.length;
  const diff = totalHanded - totalNeed;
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
        <div className="step"><div><h3 style={{ margin: 0 }}>{fmtDate(d.shift.shift_date)}</h3><small className="muted">Shift {d.shift.shift_no} · sales {fmtR(d.summary.totals.sales)} · credit {fmtR(d.summary.totals.debt)}</small></div>
          {done ? <span className="badge ok">Tallied</span> : <span className="badge warn">Counting</span>}</div>
      </div>
      {err && <div className="warnbox bad">{err}</div>}
      <div className="card">
        <div className="tallytable">
          <div className="trow thead"><span>Worker</span><span>Needed</span><span>Cash counted</span><span>Difference</span></div>
          {t.rows.map((r) => { const h = handedOf(r), df = h == null ? null : h - r.needed; return (
            <div key={r.name} className="trow">
              <span className="tname"><b>{r.name}</b></span>
              <span className="tneed" data-l="Needed">{fmtR(r.needed)}</span>
              <span className="tin" data-l="Cash counted">{done ? <b>{fmtR(r.handed)}</b> : (<>
                <input inputMode="decimal" placeholder="₹ counted" aria-label={`Cash counted from ${r.name}`} value={vals[r.name]?.handed ?? ''} onChange={(e) => set(r.name, 'handed', e.target.value)} onBlur={save} />
                <button className="mini" onClick={() => { set(r.name, 'handed', String(r.needed)); setTimeout(save, 50); }}>= needed</button></>)}</span>
              <span className={'tdiff ' + (df == null ? '' : diffClass(df))} data-l="Difference">{df == null ? '—' : diffText(df)}</span>
              {!done && <input className="tnote" placeholder="Note (optional)" value={vals[r.name]?.note ?? ''} onChange={(e) => set(r.name, 'note', e.target.value)} onBlur={save} />}
              {done && r.note && <small className="tnote muted">{r.note}</small>}
            </div>); })}
          <div className="trow ttotal"><span><b>Total</b></span><span data-l="Needed"><b>{fmtR(totalNeed)}</b></span><span data-l="Cash counted"><b>{filled.length ? fmtR(totalHanded) : '—'}</b></span>
            <span className={'tdiff ' + (allIn ? diffClass(diff) : '')} data-l="Difference"><b>{allIn ? diffText(diff) : `${t.rows.length - filled.length} left`}</b></span></div>
        </div>
        {!t.rows.length && <p className="muted">No worker sales in this shift.</p>}
        {done ? (
          <>
            <small className="muted">Tallied by {t.tallied_by || 'owner'} on {new Date(t.tallied_at).toLocaleString('en-IN')}. Any shortage stays with the worker for this shift only.</small>
            <button className="primary big" disabled={pdfBusy} onClick={pdf}>{pdfBusy ? 'Making PDF…' : '⬇ Download final PDF (with the cash tally)'}</button>
            <div className="row"><button disabled={busy} onClick={() => window.confirm('Reopen this tally to change the cash counted?') && call('tally_reopen')}>Reopen to change</button>
              <button onClick={onDone}>Done</button></div>
          </>) : (
          <button className="primary big" disabled={busy || !allIn} onClick={async () => { if (await call('tally_confirm', { rows: body() })) window.scrollTo({ top: 0 }); }}>{busy ? 'Saving…' : allIn ? 'Confirm tally ✓' : 'Enter all the cash first'}</button>)}
      </div>
      </div>
      {wide
        ? <PdfPane d={d} tally={{ tallied_by: t.tallied_by, tallied_at: t.tallied_at, rows: t.rows.map((r) => ({ name: r.name, needed: r.needed, handed: handedOf(r) })).filter((r) => r.handed != null) }} />
        : <div className="tallyreport">
            <h3 className="tallyh">All accounts of this shift</h3>
            <ShiftReport s={d.summary} tally={t} />
          </div>}
    </div>
  );
}
