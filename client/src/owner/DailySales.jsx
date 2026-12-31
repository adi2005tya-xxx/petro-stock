import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { tr } from '../i18n.js';
import { toast } from '../ui.jsx';
import Sheet from '../touch/Sheet.jsx';
import { columnsFor, arrange, cellOf, monthName } from './dsrCols.js';
import { useSettings } from '../settings.js';
import { leftLogo } from '../../shared/brand.js';

// Daily Sales Report: the monthly register, one row per date, for each product. Read-only figures; the columns can be changed like in Excel.
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const shiftMonth = (ym, d) => { const [y, m] = ym.split('-').map(Number); const x = new Date(Date.UTC(y, m - 1 + d, 1)); return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}`; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export default function DailySales({ goTally }) {
  const [ym, setYm] = useState(today().slice(0, 7));
  const [data, setData] = useState(null); const [err, setErr] = useState('');
  const [pi, setPi] = useState(0);
  const [layouts, setLayouts] = useState({});
  const [live, setLive] = useState({});               // widths while a column edge is being dragged
  const [sel, setSel] = useState(null);                // the column picked for the small toolbar (width, move, hide)
  const [hist, setHist] = useState([]);                // earlier layouts, for Undo
  const [menu, setMenu] = useState(false); const [dl, setDl] = useState(false); const [pick, setPick] = useState(null);
  const saveT = useRef(null);

  useEffect(() => { api('shifts?dsr_layout=1').then((d) => setLayouts(d.layouts || {})).catch(() => {}); }, []);
  useEffect(() => { setData(null); setErr(''); api('shifts?dsr=' + ym).then(setData).catch((e) => setErr(e.message)); }, [ym]);
  const p = data && data.products[Math.min(pi, data.products.length - 1)];
  const cols = useMemo(() => (p ? columnsFor(p) : []), [p, data]);       // eslint-disable-line react-hooks/exhaustive-deps
  const layout = p ? layouts[p.fuel] : null;
  const { all, shown } = useMemo(() => arrange(cols, layout), [cols, layout]);
  const curLayout = () => ({ order: all.map((c) => c.id), hidden: all.filter((c) => c.hidden).map((c) => c.id), widths: Object.fromEntries(all.map((c) => [c.id, c.width])) });

  function commit(next, { keepHist = false } = {}) {                       // every change is kept on the phone's screen at once and saved for this owner and pump
    if (!keepHist) setHist((h) => [...h.slice(-19), curLayout()]);
    setLayouts((l) => ({ ...l, [p.fuel]: next }));
    clearTimeout(saveT.current); const prod = p.fuel;
    saveT.current = setTimeout(() => api('shifts', { method: 'POST', body: { action: 'dsr_layout', product: prod, layout: next } }).catch((e) => toast(e.message, 'bad')), 600);
  }
  const undo = () => { const h = hist[hist.length - 1]; if (!h) return; setHist((x) => x.slice(0, -1)); commit(h, { keepHist: true }); };
  const reset = () => { setHist((h) => [...h.slice(-19), curLayout()]); setLayouts((l) => { const n = { ...l }; delete n[p.fuel]; return n; }); clearTimeout(saveT.current); api('shifts', { method: 'POST', body: { action: 'dsr_layout', product: p.fuel, layout: null } }).catch(() => {}); setSel(null); };
  const setWidth = (id, w) => commit({ ...curLayout(), widths: { ...curLayout().widths, [id]: Math.max(44, Math.min(380, Math.round(w))) } });
  const hide = (id) => { commit({ ...curLayout(), hidden: [...curLayout().hidden, id] }); setSel(null); };
  const show = (id) => commit({ ...curLayout(), hidden: curLayout().hidden.filter((x) => x !== id) });
  const move = (id, d) => { const o = curLayout().order, i = o.indexOf(id), j = i + d; if (j < 1 || j >= o.length) return; const n = [...o]; [n[i], n[j]] = [n[j], n[i]]; commit({ ...curLayout(), order: n }); };
  const fit = (c) => { const texts = [c.label, ...(p.rows || []).map((r) => cellOf(c, r).text)]; setWidth(c.id, Math.max(...texts.map((t) => String(t).length)) * 8 + 26); };

  // drag a column edge to change its width (mouse or finger)
  function startResize(e, c) {
    e.preventDefault(); e.stopPropagation();
    const x0 = e.clientX, w0 = c.width; let w = w0;
    const mv = (ev) => { w = Math.max(44, Math.min(380, w0 + ev.clientX - x0)); setLive({ [c.id]: w }); };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); setLive({}); if (Math.abs(w - w0) > 1) setWidth(c.id, w); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  }
  const dragId = useRef(null);
  const drop = (target) => { const from = dragId.current; dragId.current = null; if (!from || from === target || from === 'date' || target === 'date') return; const o = curLayout().order.filter((x) => x !== from); o.splice(o.indexOf(target), 0, from); commit({ ...curLayout(), order: o }); };

  const wOf = (c) => live[c.id] || c.width;
  const groups = []; for (const c of shown) { const g = groups[groups.length - 1]; if (g && g.key === c.group && c.groupLabel) g.n++; else groups.push({ key: c.group, label: c.groupLabel, n: 1 }); }
  const curYm = today().slice(0, 7), ended = ym < curYm;
  const [y, m] = ym.split('-').map(Number);
  const openDate = (r) => { if (!r.shifts || !r.shifts.length) return; if (r.shifts.length === 1) goTally(r.shifts[0].id); else setPick(r); };
  const leftOf = (i) => shown.slice(0, i).reduce((a, c) => a + wOf(c), 0);
  const total = p && p.totals;
  const totalCell = (c) => (c.id === 'receipt' ? total.receipt : c.id === 'testing' ? total.testing : c.id === 'sales' ? total.sales : c.id === 'net' ? total.net : null);
  const num = (v) => (v === null || v === undefined ? '' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 3 }));

  return (
    <div className="dsr" data-testid="dsr">
      <div className="card dsrhead">
        <div className="dsrmonth"><button type="button" className="rbtn ghost" aria-label={tr('dsr.prev')} onClick={() => setYm(shiftMonth(ym, -1))}>‹</button>
          <h3>{monthName(m)} {y}</h3>
          <button type="button" className="rbtn ghost" aria-label={tr('dsr.next')} onClick={() => setYm(shiftMonth(ym, 1))}>›</button></div>
        <div className="dsrbar">
        {data && data.products.length > 1 && <div className="dsrtabs" role="tablist">{data.products.map((x, i) => <button key={x.fuel} role="tab" aria-selected={i === pi} className={'dsrtab ' + x.fuel + (i === pi ? ' on' : '')} onClick={() => { setPi(i); setSel(null); setHist([]); }}>{x.fuel}</button>)}</div>}
        <div className="dsrtools">
          <button type="button" onClick={() => setMenu(true)}>{tr('dsr.columns')}</button>
          <button type="button" disabled={!hist.length} onClick={undo}>↶ {tr('dsr.undo')}</button>
          <button type="button" disabled={!layout} onClick={reset}>{tr('dsr.reset')}</button>
          <button type="button" className="primary" disabled={!data} onClick={() => setDl(true)}>⬇ {tr('dsr.download')}</button>
        </div>
        </div>
        {sel && (() => { const c = all.find((x) => x.id === sel); return c ? (
          <div className="dsrsel"><b>{c.groupLabel ? c.groupLabel + ' · ' : ''}{c.label}</b>
            <button type="button" aria-label={tr('dsr.narrower')} onClick={() => setWidth(c.id, wOf(c) - 12)}>−</button><button type="button" aria-label={tr('dsr.wider')} onClick={() => setWidth(c.id, wOf(c) + 12)}>+</button>
            <button type="button" onClick={() => fit(c)}>{tr('dsr.fit')}</button>
            {c.id !== 'date' && <><button type="button" aria-label={tr('dsr.moveL')} onClick={() => move(c.id, -1)}>◀</button><button type="button" aria-label={tr('dsr.moveR')} onClick={() => move(c.id, 1)}>▶</button><button type="button" className="bad" onClick={() => hide(c.id)}>✕ {tr('dsr.hide')}</button></>}</div>) : null; })()}
      </div>
      {err && <div className="card"><p className="err">{err}</p></div>}
      {!data && !err && <div className="card"><p className="muted">…</p></div>}
      {data && !p && <div className="card"><p className="muted">{tr('dsr.none')}</p></div>}
      {p && (
        <div className="dsrwrap card">
          <table className="dsrtbl" style={{ minWidth: shown.reduce((a, c) => a + wOf(c), 0) }}>
            <colgroup>{shown.map((c) => <col key={c.id} style={{ width: wOf(c) }} />)}</colgroup>
            <thead>
              <tr>{groups.map((g, i) => <th key={i} colSpan={g.n} className={'dsrgrp' + (g.key === 'date' ? ' stick' : '')}>{g.label}</th>)}</tr>
              <tr>{shown.map((c, i) => (
                <th key={c.id} className={'dsrth' + (c.id === 'date' ? ' stick' : '') + (sel === c.id ? ' sel' : '')} style={{ minWidth: wOf(c), ...(c.id === 'date' ? { left: 0 } : null) }} draggable={c.id !== 'date'}
                  onDragStart={() => { dragId.current = c.id; }} onDragOver={(e) => e.preventDefault()} onDrop={() => drop(c.id)} onClick={() => setSel(sel === c.id ? null : c.id)} onDoubleClick={() => fit(c)}>
                  <span>{c.label}</span><i className="dsrgrip" onPointerDown={(e) => startResize(e, c)} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => { e.stopPropagation(); fit(c); }} />
                </th>))}</tr>
            </thead>
            <tbody>
              {p.rows.map((r) => (
                <tr key={r.date} className={r.future || !r.has ? 'blank' : ''}>
                  {shown.map((c) => { const x = cellOf(c, r); const dateCol = c.id === 'date';
                    return (
                      <td key={c.id} className={(dateCol ? 'stick dsrdate' : 'dsrnum') + (x.gap ? ' gap' : '') + (x.partial ? ' partial' : '')} style={dateCol ? { left: 0 } : undefined}
                        title={x.gap ? tr('dsr.missing') : x.partial ? tr('dsr.partial') : undefined} onClick={dateCol && r.has ? () => openDate(r) : undefined}>
                        {dateCol ? (r.has ? <button type="button" className="dsrdatebtn" aria-label={tr('dsr.open', { d: r.day })}>{x.text}</button> : x.text) : x.gap ? <span className="gapmark">—</span> : x.text}{x.partial ? '*' : ''}</td>); })}
                </tr>))}
            </tbody>
            <tfoot>
              <tr className="dsrtot"><td className="stick" style={{ left: 0 }}>{tr('dsr.monthTotal')}</td>{shown.slice(1).map((c) => <td key={c.id} className="dsrnum">{num(totalCell(c))}</td>)}</tr>
              <tr className="dsrly"><td className="stick" style={{ left: 0 }}>{tr('dsr.lastYear')}</td>{shown.slice(1).map((c) => <td key={c.id} className="dsrnum">{c.id === 'sales' ? num(p.lastYear) : ''}</td>)}</tr>
            </tfoot>
          </table>
        </div>)}
      {menu && p && (
        <Sheet title={tr('dsr.columns')} onClose={() => setMenu(false)}>
          <div className="dsrcols">{all.filter((c) => c.id !== 'date').map((c) => (
            <label key={c.id} className="switchrow"><span>{c.groupLabel ? c.groupLabel + ' · ' : ''}{c.label}</span><input type="checkbox" role="switch" checked={!c.hidden} onChange={() => (c.hidden ? show(c.id) : hide(c.id))} /></label>))}</div>
        </Sheet>)}
      {pick && <Sheet title={tr('dsr.shiftsOf', { d: pick.day })} onClose={() => setPick(null)}><div className="rmenu">{pick.shifts.map((s) => <button key={s.id} type="button" onClick={() => { setPick(null); goTally(s.id); }}>{tr('dsr.shiftN', { n: s.no })}</button>)}</div></Sheet>}
      {dl && data && <DownloadSheet data={data} p={p} layouts={layouts} ended={ended} onClose={() => setDl(false)} />}
    </div>
  );
}

function DownloadSheet({ data, p, layouts, ended, onClose }) {
  const cfg = useSettings();
  const [kind, setKind] = useState('xlsx'); const [range, setRange] = useState('till'); const [which, setWhich] = useState('this'); const [fmtSel, setFmt] = useState('current'); const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      const m = await import('./dsrExport.js');
      const opts = { range, products: which === 'all' ? data.products : [p], layouts: fmtSel === 'default' ? {} : layouts };
      if (kind === 'pdf') { try { const src = leftLogo(cfg); opts.logo = src ? await (await import('../close/pdf.js')).dataUrl(src) : ''; } catch { opts.logo = ''; } }
      if (kind === 'pdf') await m.exportPdf(data, opts); else await m.exportXlsx(data, opts);
      onClose();
    } catch (e) { toast(e.message || 'Could not make the file', 'bad'); } finally { setBusy(false); }
  }
  const Opt = ({ v, set, cur, label, off }) => <button type="button" className={cur === v ? 'on' : ''} disabled={off} aria-pressed={cur === v} onClick={() => set(v)}>{label}</button>;
  return (
    <Sheet title={tr('dsr.download')} onClose={onClose} footer={<button type="button" className="primary big" disabled={busy} data-testid="dsr-go" onClick={go}>{busy ? '…' : tr('dsr.download')}</button>}>
      <div className="dsropts">
        <div className="seg"><Opt v="xlsx" set={setKind} cur={kind} label="Excel (.xlsx)" /><Opt v="pdf" set={setKind} cur={kind} label="PDF" /></div>
        <div className="seg"><Opt v="till" set={setRange} cur={range} label={tr('dsr.till')} /><Opt v="full" set={setRange} cur={range} label={tr('dsr.full')} off={!ended} /></div>
        {!ended && <small className="muted">{tr('dsr.fullLater')}</small>}
        {data.products.length > 1 && <div className="seg"><Opt v="this" set={setWhich} cur={which} label={tr('dsr.thisProd')} /><Opt v="all" set={setWhich} cur={which} label={tr('dsr.allProd')} /></div>}
        <div className="seg"><Opt v="current" set={setFmt} cur={fmtSel} label={tr('dsr.curLayout')} /><Opt v="default" set={setFmt} cur={fmtSel} label={tr('dsr.defLayout')} /></div>
      </div>
    </Sheet>
  );
}
