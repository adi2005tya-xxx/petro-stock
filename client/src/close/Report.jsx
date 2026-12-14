import { STOCK_WARN_LITRES } from '../config.js';
import { fmtL, fmtR } from './fmt.js';

const Fuel = ({ f }) => <span className={'fuel ' + f}>{f}</span>;

// The shift report: your 7 points, calculated by the server from the saved readings.
export default function ShiftReport({ s }) {
  const bySales = {};
  for (const m of s.meters) if (m.worker && m.litres != null) { const x = (bySales[m.worker] ||= { litres: 0, amount: 0 }); x.litres += m.litres; x.amount += m.amount; }
  return (
    <div className="report">
      {s.assumed?.length > 0 && <div className="warnbox">These opening values were <b>assumed</b> (first shift): {s.assumed.join(', ')}. The litres and amounts depend on them.</div>}
      <div className="card">
        <h3>1 · Dip &amp; stock</h3>
        {s.stock.map((t) => { const warn = t.variance != null && Math.abs(t.variance) > STOCK_WARN_LITRES; return (
          <div key={t.tank} className={'blk ' + t.fuel}>
            <div className="step"><b>{t.label}</b><Fuel f={t.fuel} /></div>
            <div className="kv"><span>Opening stock</span><b>{fmtL(t.opening_litres)} L</b></div>
            <div className="kv"><span>+ Received</span><b>{fmtL(t.receipts)} L</b></div>
            <div className="kv"><span>− Sold (meters)</span><b>{fmtL(t.sold)} L</b></div>
            <div className="kv total"><span>Expected in tank</span><b>{fmtL(t.expected)} L</b></div>
            <div className="kv"><span>Dip{t.dip != null ? ` (${fmtL(t.dip)})` : ''}</span><b>{fmtL(t.litres)} L</b></div>
            <div className={'kv' + (warn ? ' neg' : '')}><span>Difference</span><b>{t.variance == null ? '—' : (t.variance > 0 ? '+' : '') + fmtL(t.variance) + ' L'}</b></div>
          </div>); })}
        {s.stock.some((t) => t.variance != null && Math.abs(t.variance) > STOCK_WARN_LITRES) && <div className="warnbox">Stock difference is more than {STOCK_WARN_LITRES} L. Check the dip, received fuel and meter readings.</div>}
      </div>

      <div className="card">
        <h3>2 · Meter readings</h3>
        <small className="muted">(closing − opening) × price</small>
        {s.meters.map((m) => (
          <div key={m.nozzle_id} className={'blk ' + m.fuel}>
            <div className="step"><b>{m.label}</b><Fuel f={m.fuel} /></div>
            <div className="kv"><span>Opening → Closing</span><b>{fmtL(m.opening)} → {fmtL(m.closing)}</b></div>
            <div className="kv"><span>{fmtL(m.litres)} L × {fmtR(m.rate)}</span><b>{fmtR(m.amount)}</b></div>
          </div>))}
      </div>

      <div className="card">
        <h3>3 · Machine-wise total</h3>
        {(s.machines || []).map((mc) => (
          <div key={mc.machine} className="blk">
            <div className="kv total"><b>Machine {mc.machine}</b><b>{fmtR(mc.amount)}</b></div>
            {mc.rows.map((r) => <div key={r.label} className="kv sub"><span>{r.label} <Fuel f={r.fuel} /> <small className="muted">{r.worker || '—'}</small></span><b>{fmtL(r.litres)} L · {fmtR(r.amount)}</b></div>)}
          </div>))}
        {Object.keys(bySales).length > 0 && <><h4>By salesperson</h4>
          {Object.entries(bySales).map(([w, x]) => <div key={w} className="kv"><span>{w}</span><b>{fmtL(Math.round(x.litres * 1000) / 1000)} L · {fmtR(Math.round(x.amount * 100) / 100)}</b></div>)}</>}
      </div>

      <div className="tiles2">
        {['Petrol', 'Diesel'].map((f) => (
          <div key={f} className={'card bigtile ' + f}><small>4 · {f} total</small><b>{fmtR(s.fuelTotals[f].amount)}</b><span>{fmtL(s.fuelTotals[f].litres)} litres</span></div>))}
      </div>

      <div className="card">
        <h3>5 · Additional sales</h3>
        {s.extras.items.length === 0 ? <p className="muted" style={{ margin: 0 }}>None.</p> : s.extras.items.map((x, i) => <div key={i} className="kv"><span>{x.item} <small className="muted">{x.worker || ''}</small></span><b>{fmtR(x.amount)}</b></div>)}
        {s.extras.items.length > 0 && <div className="kv total"><span>Total</span><b>{fmtR(s.extras.total)}</b></div>}
      </div>

      <div className="card">
        <h3>6 · Credit (debt) given</h3>
        {s.debt.customers.length === 0 ? <p className="muted" style={{ margin: 0 }}>No credit sales.</p> : (<>
          {s.debt.customers.map((c) => (
            <div key={c.customer_id} className="custrow">
              <div className="kv"><b>{c.name}</b><b>{fmtR(c.total)}</b></div>
              <div className="split">
                <span>{c.Petrol.amount ? <><Fuel f="Petrol" /> {fmtR(c.Petrol.amount)} <small className="muted">{fmtL(c.Petrol.litres)} L</small></> : <small className="muted">no petrol</small>}</span>
                <span>{c.Diesel.amount ? <><Fuel f="Diesel" /> {fmtR(c.Diesel.amount)} <small className="muted">{fmtL(c.Diesel.litres)} L</small></> : <small className="muted">no diesel</small>}</span>
              </div>
            </div>))}
          <div className="kv total"><span><Fuel f="Petrol" /> Petrol credit</span><b>{fmtR(s.debt.Petrol.amount)}</b></div>
          <div className="kv"><span><Fuel f="Diesel" /> Diesel credit</span><b>{fmtR(s.debt.Diesel.amount)}</b></div>
        </>)}
      </div>

      <div className="card bigtile Debt"><small>7 · Total debt this shift</small><b>{fmtR(s.debt.total)}</b></div>

      <div className="card">
        <h3>Summary</h3>
        <div className="kv"><span>Fuel sales</span><b>{fmtR(s.totals.fuel)}</b></div>
        <div className="kv"><span>Additional sales</span><b>{fmtR(s.totals.extras)}</b></div>
        <div className="kv total"><span>Total sales</span><b>{fmtR(s.totals.sales)}</b></div>
        <div className="kv"><span>Credit given (debt)</span><b className="neg">− {fmtR(s.totals.debt)}</b></div>
        <div className="kv total"><span>Total after credit</span><b>{fmtR(s.totals.after_debt)}</b></div>
        {(s.payments.cash > 0 || s.payments.online > 0) && <small className="muted">Old debt paid in this shift: cash {fmtR(s.payments.cash)}, online {fmtR(s.payments.online)} (not included above).</small>}
      </div>
    </div>
  );
}
