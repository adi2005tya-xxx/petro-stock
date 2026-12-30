import { useRefresh } from '../touch/gestures.jsx';
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { fmtR } from '../close/fmt.js';
import MachinesTable from '../close/MachinesTable.jsx';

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
  useRefresh(() => load(0));
  if (!rows) return <div className="card">{err ? <p className="err">{err}</p> : <div className="skel"><i /><i className="card" /><i className="card" /></div>}</div>;
  if (!rows.length) return <div className="card empty"><b>📒</b>Closed shifts appear here with their machines.</div>;
  return (
    <>
      {err && <p className="err">{err}</p>}
      <div className="histgrid">
        {rows.map((s) => (
          <article key={s.id} className="card hist">
            <div className="hist-head"><b>{dayText(s.date)} · Shift {s.no}</b><span>{s.totals ? fmtR(s.totals.sales) : ''}</span></div>
            <MachinesTable meters={s.meters || []} fuelTotals={s.fuel_totals} shiftId={s.id} />
          </article>))}
      </div>
      {rows.length < total && <button className="big" disabled={busy} onClick={() => load(rows.length)}>{busy ? 'Loading…' : `Show older shifts (${total - rows.length} more)`}</button>}
    </>
  );
}
