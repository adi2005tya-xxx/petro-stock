import { useEffect, useState } from 'react';
import { api, inr } from '../api.js';

export default function Dashboard() {
  const [d, setD] = useState(null);
  useEffect(() => { api('/dashboard').then(setD); }, []);
  if (!d) return <p>Loading…</p>;
  const max = Math.max(1, ...d.daily.map((x) => +x.revenue));
  return (
    <div>
      <div className="tanks">
        <div className="card"><small>Today's revenue</small><h2>{inr(d.today.revenue)}</h2></div>
        <div className="card"><small>Litres sold</small><h2>{Number(d.today.litres).toLocaleString()} L</h2></div>
        <div className="card"><small>Transactions</small><h2>{d.today.txns}</h2></div>
      </div>
      {d.lowStock.length > 0 && <div className="card warn">⚠ Low stock: {d.lowStock.map((t) => `${t.name} (${t.fuel}) ${Math.round(t.current_litres)} L`).join(', ')}</div>}
      <div className="grid">
        <div className="card"><h3>By fuel (today)</h3>
          <table><tbody>{d.byFuel.map((f) => <tr key={f.fuel}><td>{f.fuel}</td><td>{f.litres} L</td><td>{inr(f.revenue)}</td></tr>)}</tbody></table></div>
        <div className="card"><h3>By payment (today)</h3>
          <table><tbody>{d.byPayment.map((p) => <tr key={p.payment_method}><td>{p.payment_method}</td><td>{inr(p.amount)}</td></tr>)}</tbody></table></div>
        <div className="card"><h3>Last 7 days</h3>
          {d.daily.map((x) => <div className="row" key={x.day}><small style={{ width: 80 }}>{x.day}</small>
            <div className="bar" style={{ flex: 1 }}><div style={{ width: (x.revenue / max) * 100 + '%' }} /></div><small>{inr(x.revenue)}</small></div>)}</div>
      </div>
    </div>
  );
}
