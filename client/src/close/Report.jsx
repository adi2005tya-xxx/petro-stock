import { fmtL, fmtR } from './fmt.js';

const Fuel = ({ f }) => <span className={'fuel ' + f}>{f}</span>;
const FUELS = ['Petrol', 'Diesel'];

// The shift report, calculated by the server from the saved readings.
// Naming as used at the pump: Open = the present (bigger) reading that is scanned, Close = the previous (smaller) reading.
export default function ShiftReport({ s, tally }) {
  const final = !!(tally && tally.tallied_at);
  const dt = new Date(s.shift.date + 'T00:00:00');
  const date = dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const day = dt.toLocaleDateString('en-IN', { weekday: 'long' });
  const meters = (f) => s.meters.filter((m) => m.fuel === f).sort((a, b) => a.nozzle_id - b.nozzle_id);
  const workers = s.workers || [];
  const amt = (c, f) => (c[f].amount ? fmtL(c[f].amount) : '-');
  return (
    <div className="report">
      <div className="rephead">{date} · {day} · Shift {s.shift.no}</div>

      <div className="card">
        {s.stock.map((t) => <div key={t.tank} className={'kv tint ' + t.fuel}><span><Fuel f={t.fuel} /> <small className="muted">Dip {t.dip != null ? fmtL(t.dip) : '—'}</small></span><b>Stock {fmtL(t.litres)} L</b></div>)}
      </div>

      <div className="card">
        <div className="scrollx"><table className="tbl t11"><thead><tr><th>Name</th><th>Open</th><th>Close</th><th>Diff (L)</th><th>Rate</th><th>Total</th></tr></thead>
          {FUELS.map((f) => (
            <tbody key={f} className={'grp ' + f}>
              <tr className="gh"><td colSpan="6"><Fuel f={f} /></td></tr>
              {meters(f).map((m) => <tr key={m.nozzle_id}><td>{m.label}</td><td>{fmtL(m.closing)}</td><td>{fmtL(m.opening)}</td><td><b>{fmtL(m.litres)}</b></td><td>{fmtL(m.rate)}</td><td><b>{fmtR(m.amount)}</b></td></tr>)}
              <tr className="net"><td colSpan="3">Net sale</td><td><b>{fmtL(s.fuelTotals[f].litres)}</b></td><td /><td><b>{fmtR(s.fuelTotals[f].amount)}</b></td></tr>
            </tbody>))}
        </table></div>
      </div>

      {s.extras.items.length > 0 && (
        <div className="card">
          <h3>Additional sales</h3>
          {s.extras.items.map((x, i) => <div key={i} className="kv"><span>{x.item} <small className="muted">{x.worker || ''}</small></span><b>{fmtR(x.amount)}</b></div>)}
          <div className="kv total"><span>Total</span><b>{fmtR(s.extras.total)}</b></div>
        </div>)}

      <div className="halves">
        <div className="card">
          <h3>Credit</h3>
          {s.debt.customers.length === 0 ? <small className="muted">None</small> : (
            <table className="tbl t11"><thead><tr><th>Name</th><th className="cP">Petrol</th><th className="cD">Diesel</th></tr></thead>
              <tbody>{s.debt.customers.map((c) => <tr key={c.customer_id}><td>{c.name}</td><td className="cP">{amt(c, 'Petrol')}</td><td className="cD">{amt(c, 'Diesel')}</td></tr>)}
                <tr className="tot"><td>Total</td><td className="cP">{fmtL(s.debt.Petrol.amount)}</td><td className="cD">{fmtL(s.debt.Diesel.amount)}</td></tr>
                <tr className="net"><td>Net Total</td><td colSpan="2">{fmtL(s.debt.total)}</td></tr></tbody></table>)}
        </div>
        {final ? (
          <div className="card">
            <h3>Cash tally</h3>
            {tally.rows.map((w, i) => { const d = Math.round((w.handed - w.needed) * 100) / 100; return (
              <div key={i} className="wblock"><b>{w.name}</b>
                <div className="kv sub"><span>Needed</span><span>{fmtR(w.needed)}</span></div>
                <div className="kv sub"><span>Cash counted</span><span>{fmtR(w.handed)}</span></div>
                <div className="kv total"><span>Difference</span><b className={Math.abs(d) < 0.005 ? 'ok' : d < 0 ? 'short' : 'excess'}>{Math.abs(d) < 0.005 ? 'Matches' : d < 0 ? 'Short ' + fmtR(-d) : 'Excess ' + fmtR(d)}</b></div></div>); })}
            <small className="muted">Counted by {tally.tallied_by || 'owner'} on {new Date(tally.tallied_at).toLocaleString('en-IN')}</small>
          </div>
        ) : (
        <div className="card">
          <h3>Collection</h3>
          {workers.map((w, i) => (
            <div key={i} className="wblock"><b>{w.name}</b>
              <div className="kv sub"><span>Sales</span><span>{fmtR(w.sales)}</span></div>
              <div className="kv sub"><span>Credit</span><span>− {fmtR(w.credit)}</span></div>
              <div className="kv total"><span>Needed</span><b>{fmtR(w.collection)}</b></div></div>))}
        </div>)}
      </div>
      {s.debt.byGiver && s.debt.byGiver.length > 0 && (
        <div className="card">
          <h3>Credit given by</h3>
          {s.debt.byGiver.map((g) => <div key={g.name} className="kv"><span>{g.name} <small className="muted">{g.count} {g.count === 1 ? 'entry' : 'entries'}</small></span><b>{fmtR(g.amount)}</b></div>)}
        </div>)}
    </div>
  );
}
