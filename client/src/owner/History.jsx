import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { fmtL, fmtR } from '../close/fmt.js';

const dayText = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: '2-digit' });

// The whole history of the outlet in one scroll: for every closed shift its machines with Open, Close, Diff, Rate and Total.
// (Open = the present reading and Close = the previous one, the same as in the shift report.)
export default function History() {
  const [rows, setRows] = useState(null); const [total, setTotal] = useState(0); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const load = (offset = 0) => {
    setBusy(true);
    return api(`shifts?history=1&limit=40&offset=${offset}`).then((d) => { setRows((r) => (offset ? [...(r || []), ...d.shifts] : d.shifts)); setTotal(d.total); setErr(''); }).catch((e) => setErr(e.message)).finally(() => setBusy(false));
  };
  useEffect(() => { load(0); }, []);
  if (!rows) return <div className="card">{err ? <p className="err">{err}</p> : <p className="muted">Loading…</p>}</div>;
  if (!rows.length) return <div className="card empty"><b>📒</b>Closed shifts appear here with their machines.</div>;
  return (
    <>
      {err && <p className="err">{err}</p>}
      <div className="histgrid">
        {rows.map((s) => (
          <article key={s.id} className="card hist">
            <div className="hist-head"><b>{dayText(s.date)} · Shift {s.no}</b><span>{s.totals ? fmtR(s.totals.sales) : ''}</span></div>
            <table className="histtbl">
              <thead><tr><th>Machine</th><th>Open</th><th>Close</th><th>Diff</th><th>Rate</th><th>Total</th></tr></thead>
              <tbody>
                {(s.meters || []).map((m) => (
                  <tr key={m.nozzle_id}>
                    <td className="hn"><i className={'fdot ' + m.fuel} />{m.label}</td>
                    <td>{fmtL(m.closing)}</td><td>{fmtL(m.opening)}</td><td className="hd">{fmtL(m.litres)}</td><td>{fmtL(m.rate)}</td><td className="ht">{fmtR(m.amount)}</td>
                  </tr>))}
                {s.fuel_totals && <tr className="hsum"><td colSpan={3}>Net sale</td><td className="hd">{fmtL(Object.values(s.fuel_totals).reduce((a, f) => a + (f.litres || 0), 0))}</td><td /><td className="ht">{fmtR(Object.values(s.fuel_totals).reduce((a, f) => a + (f.amount || 0), 0))}</td></tr>}
              </tbody>
            </table>
          </article>))}
      </div>
      {rows.length < total && <button className="big" disabled={busy} onClick={() => load(rows.length)}>{busy ? 'Loading…' : `Show older shifts (${total - rows.length} more)`}</button>}
    </>
  );
}
