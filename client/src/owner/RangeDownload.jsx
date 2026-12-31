import { useState } from 'react';
import { api } from '../api.js';
import { useSettings, pumpName } from '../settings.js';
import { leftLogo } from '../../shared/brand.js';

// The owner downloads every shift between two dates: one spreadsheet (CSV, opens in Excel) or ONE PDF with every shift report in the range
const iso = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const today = () => iso(new Date());
const monthStart = () => { const d = new Date(); d.setDate(1); return iso(d); };
const q = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const when = (t) => (t ? new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const num = (n) => (n == null ? '' : Math.round(Number(n) * 100) / 100);

export function shiftsCsv(shifts) {
  const fuels = [...new Set(shifts.flatMap((s) => Object.keys(s.fuel_totals || {})))];
  const head = ['Date', 'Shift', 'Closed by', 'Closed at', 'Confirmed by owner', 'Confirmed at', ...fuels.flatMap((f) => [f + ' litres', f + ' amount']), 'Extras', 'Total sales', 'Credit given', 'Cash needed', 'Cash handed in', 'Difference', 'People (needed / handed in)'];
  const rows = shifts.map((s) => {
    const needed = s.tally.reduce((a, w) => a + (w.needed || 0), 0), handed = s.tally.some((w) => w.handed != null) ? s.tally.reduce((a, w) => a + (w.handed || 0), 0) : null;
    return [s.date, s.no, s.locked_by || '', when(s.locked_at), s.tallied_at ? s.tallied_by || 'owner' : '', when(s.tallied_at),
      ...fuels.flatMap((f) => [num(s.fuel_totals?.[f]?.litres), num(s.fuel_totals?.[f]?.amount)]), num(s.totals?.extras), num(s.totals?.sales), num(s.totals?.debt),
      num(needed), num(handed), handed == null ? '' : num(handed - needed), s.tally.map((w) => `${w.name}: ${num(w.needed)} / ${w.handed == null ? '-' : num(w.handed)}`).join('; ')];
  });
  return '﻿' + [head, ...rows].map((r) => r.map(q).join(',')).join('\r\n');
}
function save(name, text) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export default function RangeDownload() {
  const cfg = useSettings();
  const [from, setFrom] = useState(monthStart); const [to, setTo] = useState(today); const [busy, setBusy] = useState(''); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const fetchRange = () => api(`shifts?range=1&from=${from}&to=${to}`).then((r) => r.shifts);
  async function csv() {
    setBusy('csv'); setErr(''); setMsg('');
    try { const list = await fetchRange(); if (!list.length) { setErr('No closed shifts between these dates.'); return; } save(`shifts-${from}-to-${to}.csv`, shiftsCsv(list)); setMsg(`${list.length} shift${list.length === 1 ? '' : 's'} downloaded.`); }
    catch (e) { setErr(e.message); } finally { setBusy(''); }
  }
  async function pdfs() {
    setBusy('pdf'); setErr(''); setMsg('');
    try {
      const list = await fetchRange(); if (!list.length) { setErr('No closed shifts between these dates.'); return; }
      const { makeCleanPdf } = await import('../close/reportPdf.js');
      const into = { doc: null }; let n = 0;                                          // every shift goes into ONE file, oldest first
      for (const s of [...list].sort((x, y) => (x.date + x.no < y.date + y.no ? -1 : 1))) {
        setMsg(`Making page ${n + 1} of ${list.length}…`);
        const full = await api('shifts?id=' + s.id);
        await makeCleanPdf(full.summary, { into, lockedBy: full.shift.locked_by, lockedAt: full.shift.locked_at, pumpName: cfg.heading || pumpName(), footer: cfg.footer_text, contact: { phone: cfg.phone, email: cfg.email, address: cfg.address }, logos: { left: leftLogo(cfg), right: cfg.logo_right }, tally: null });
        n++;
      }
      into.doc.save(`shift-reports-${from}-to-${to}.pdf`);
      setMsg(`One PDF with ${n} shift${n === 1 ? '' : 's'} downloaded.`);
    } catch (e) { setErr(e.message); } finally { setBusy(''); }
  }
  return (
    <div className="card inner rangecard" data-testid="range-download">
      <b>Download shifts for a date range</b>
      <div className="row" style={{ alignItems: 'end', flexWrap: 'wrap' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}><small className="muted">From</small><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} data-testid="range-from" /></label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}><small className="muted">To</small><input type="date" value={to} min={from} max={today()} onChange={(e) => setTo(e.target.value)} data-testid="range-to" /></label>
        <button disabled={!!busy || !from || !to || from > to} onClick={csv} data-testid="range-csv">{busy === 'csv' ? 'Preparing…' : 'Spreadsheet (CSV)'}</button>
        <button disabled={!!busy || !from || !to || from > to} onClick={pdfs} data-testid="range-pdf">{busy === 'pdf' ? 'Making PDF…' : 'Shift reports (one PDF)'}</button>
      </div>
      {msg && <small className="muted">{msg}</small>}
      {err && <p className="err" role="alert" style={{ margin: 0 }}>{err}</p>}
    </div>
  );
}
