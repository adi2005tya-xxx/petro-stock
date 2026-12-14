import { fmtL, fmtR } from './fmt.js';

const Fuel = ({ f }) => <span className={'fuel ' + f}>{f}</span>;
const FUELS = ['Petrol', 'Diesel'];

// The shift report, calculated by the server from the saved readings.
export default function ShiftReport({ s }) {
  const dt = new Date(s.shift.date + 'T00:00:00');
  const date = dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const day = dt.toLocaleDateString('en-IN', { weekday: 'long' });
  const meters = [...s.meters].sort((a, b) => (a.fuel === b.fuel ? a.nozzle_id - b.nozzle_id : a.fuel === 'Petrol' ? -1 : 1));      // petrol first, then diesel
  const workers = s.workers || [];
  const amt = (c, f) => (c[f].amount ? fmtR(c[f].amount) : '—');
  return (
    <div className="report">
      <div className="rephead">{date} · {day} · Shift {s.shift.no}</div>

      <div className="card">
        {s.stock.map((t) => <div key={t.tank} className="kv"><span><Fuel f={t.fuel} /> <small className="muted">Dip {t.dip != null ? fmtL(t.dip) : '—'}</small></span><b>Stock {fmtL(t.litres)} L</b></div>)}
      </div>

      <div className="card">
        <div className="scrollx"><table className="tbl t11"><thead><tr><th>Name</th><th>Open</th><th>Close</th><th>Rate</th><th>Total</th></tr></thead>
          <tbody>{meters.map((m) => <tr key={m.nozzle_id}><td><span className={'fdot ' + m.fuel} /> {m.label}</td><td>{fmtL(m.opening)}</td><td>{fmtL(m.closing)}</td><td>{fmtL(m.rate)}</td><td><b>{fmtR(m.amount)}</b></td></tr>)}</tbody></table></div>
      </div>

      <div className="card">
        <h3>New sale</h3>
        {FUELS.map((f) => <div key={f} className="kv"><span><Fuel f={f} /> <small className="muted">{fmtL(s.fuelTotals[f].litres)} L</small></span><b>{fmtR(s.fuelTotals[f].amount)}</b></div>)}
        <div className="kv total"><span>Total</span><b>{fmtR(s.totals.fuel)}</b></div>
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
            <table className="tbl t11"><thead><tr><th>Name</th><th>P</th><th>D</th></tr></thead>
              <tbody>{s.debt.customers.map((c) => <tr key={c.customer_id}><td>{c.name}</td><td>{amt(c, 'Petrol')}</td><td>{amt(c, 'Diesel')}</td></tr>)}
                <tr className="tot"><td>Total</td><td>{fmtR(s.debt.Petrol.amount)}</td><td>{fmtR(s.debt.Diesel.amount)}</td></tr></tbody></table>)}
        </div>
        <div className="card">
          <h3>Collection</h3>
          {workers.map((w, i) => (
            <div key={i} className="wblock"><b>{w.name}</b>
              <div className="kv sub"><span>Sales</span><span>{fmtR(w.sales)}</span></div>
              <div className="kv sub"><span>Credit</span><span>− {fmtR(w.credit)}</span></div>
              <div className="kv total"><span>Collect</span><b>{fmtR(w.collection)}</b></div></div>))}
        </div>
      </div>
    </div>
  );
}
