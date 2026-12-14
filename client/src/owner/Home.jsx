import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { fmtDate, fmtR, fmtL } from '../close/fmt.js';
import { SignOut } from '../components.jsx';

const short = (n) => { n = Number(n) || 0; const a = Math.abs(n); return (n < 0 ? '−' : '') + '₹' + (a >= 1e7 ? (a / 1e7).toFixed(2) + ' Cr' : a >= 1e5 ? (a / 1e5).toFixed(2) + ' L' : a >= 1e3 ? (a / 1e3).toFixed(1) + 'k' : Math.round(a)); };

function Bars({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.sales || 0));
  return (
    <div className="bars" role="img" aria-label="Sales of the last shifts">
      {rows.map((r, i) => (
        <div key={i} className="barcol" title={`${r.date} shift ${r.shift_no}: ${fmtR(r.sales)}`}>
          <div className="barfill" style={{ height: Math.max(3, (100 * (r.sales || 0)) / max) + '%' }} /><small>{new Date(r.date + 'T00:00:00').getDate()}</small></div>))}
    </div>
  );
}

export default function OwnerHome({ role, goTally }) {
  const [d, setD] = useState(null); const [err, setErr] = useState('');
  useEffect(() => { api('shifts?dashboard=1').then(setD).catch((e) => setErr(e.message)); }, []);
  if (!d) return <div className="card">{err ? <p className="err">{err}</p> : <p className="muted">Loading…</p>}</div>;
  const L = d.latest;
  return (
    <div className="dash">
      <div className="card dtally">
        <div className="step"><h3>Cash tally</h3><span className={'badge ' + (d.to_tally.length ? 'warn' : 'ok')}>{d.to_tally.length ? `${d.to_tally.length} waiting` : 'All done'}</span></div>
        {!d.to_tally.length && <p className="muted" style={{ margin: 0 }}>Every closed shift has been counted.</p>}
        {d.to_tally.slice(0, 3).map((p) => <button key={p.id} className="rowbtn" onClick={() => goTally(p.id)}><span>{fmtDate(p.shift_date)}<small>Shift {p.shift_no}</small></span><b>{p.totals ? fmtR(p.totals.sales) : ''}</b></button>)}
        {d.to_tally.length > 0 && <button className="primary" onClick={() => goTally(null)}>Count the cash{d.to_tally.length > 3 ? ` (${d.to_tally.length})` : ''}</button>}
      </div>

      {L ? (
        <div className="card dkpi">
          <div className="step"><h3>Latest shift</h3><small className="muted">{fmtDate(L.date)} · Shift {L.no}</small></div>
          <div className="tiles">
            <div className="tile"><small>Total sales</small><b>{short(L.totals.sales)}</b></div>
            <div className="tile petrol"><small>Petrol</small><b>{short(L.fuelTotals.Petrol.amount)}</b><small>{fmtL(L.fuelTotals.Petrol.litres)} L</small></div>
            <div className="tile diesel"><small>Diesel</small><b>{short(L.fuelTotals.Diesel.amount)}</b><small>{fmtL(L.fuelTotals.Diesel.litres)} L</small></div>
            <div className="tile"><small>Credit given</small><b>{short(L.totals.debt)}</b></div>
            <div className="tile"><small>Cash needed</small><b>{short(L.workers.reduce((a, w) => a + w.collection, 0))}</b></div>
            <div className="tile"><small>Payments received</small><b>{short((L.payments?.cash || 0) + (L.payments?.online || 0))}</b></div>
          </div>
        </div>) : <div className="card empty dkpi"><b>⛽</b>No closed shift yet. Numbers appear here once a manager closes one.</div>}

      {d.trend.length > 0 && <div className="card dtrend"><div className="step"><h3>Sales, last {d.trend.length} shifts</h3></div><Bars rows={d.trend} /></div>}

      {L && (
        <div className="card dstock"><h3>Fuel stock</h3>
          {L.stock.map((t) => (
            <div key={t.tank} className="stockrow"><span className={'fdot ' + t.fuel} /><span><b>{t.label}</b><small className="muted">{t.fuel}</small></span>
              <span className="stockn"><b>{t.litres == null ? '—' : fmtL(t.litres) + ' L'}</b>{t.variance != null && Math.abs(t.variance) >= 0.5 && <small className={t.variance < 0 ? 'short' : 'excess'}>{t.variance > 0 ? '+' : ''}{fmtL(t.variance)} L vs expected</small>}</span></div>))}
        </div>)}

      <div className="card ddebt">
        <div className="step"><h3>Customers owing</h3><b>{short(d.owed.total)}</b></div>
        {!d.debtors.length && <p className="muted" style={{ margin: 0 }}>Nobody owes anything.</p>}
        {d.debtors.map((c) => <div key={c.id} className="kv"><span>{c.name}</span><b>{fmtR(c.balance)}</b></div>)}
        {d.owed.people > d.debtors.length && <small className="muted">+ {d.owed.people - d.debtors.length} more</small>}
      </div>

      <div className="card dshort">
        <div className="step"><h3>Worker cash, last 30 days</h3></div>
        {!d.shortages.length && <p className="muted" style={{ margin: 0 }}>Appears once you have tallied a shift.</p>}
        {d.shortages.map((w) => <div key={w.name} className="kv"><span>{w.name}<small className="muted"> · {w.shifts} shift{w.shifts === 1 ? '' : 's'}</small></span><b className={Math.abs(w.diff) < 0.005 ? 'ok' : w.diff < 0 ? 'short' : 'excess'}>{Math.abs(w.diff) < 0.005 ? 'Matches' : w.diff < 0 ? 'Short ' + fmtR(-w.diff) : 'Excess ' + fmtR(w.diff)}</b></div>)}
      </div>
      <div className="dsign"><SignOut role={role} /></div>
    </div>
  );
}
