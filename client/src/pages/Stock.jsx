import { useEffect, useState } from 'react';
import { api, inr } from '../api.js';

export default function Stock() {
  const [tanks, setTanks] = useState([]);
  const [fuels, setFuels] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [dips, setDips] = useState([]);
  const [d, setD] = useState({ tank_id: '', litres: '', cost_per_litre: '', supplier: '', invoice_no: '' });
  const [dip, setDip] = useState({ tank_id: '', measured_litres: '', adjust: true });
  const [msg, setMsg] = useState('');
  const load = () => { api('/tanks').then(setTanks); api('/fuel-types').then(setFuels);
    api('/deliveries').then(setDeliveries); api('/dip-readings').then(setDips); };
  useEffect(load, []);
  const run = (fn) => async (e) => { e.preventDefault(); setMsg(''); try { await fn(); load(); setMsg('Saved'); } catch (x) { setMsg('⚠ ' + x.message); } };

  return (
    <div>
      <div className="tanks">
        {tanks.map((t) => {
          const pct = Math.round((t.current_litres / t.capacity_litres) * 100);
          return (
            <div className="card" key={t.id}>
              <b>{t.name} — {t.fuel}</b>
              <div className="bar"><div className={pct < 20 ? 'low' : ''} style={{ width: pct + '%' }} /></div>
              <small>{Number(t.current_litres).toLocaleString()} / {Number(t.capacity_litres).toLocaleString()} L ({pct}%)</small>
            </div>
          );
        })}
      </div>
      {msg && <p>{msg}</p>}
      <div className="grid">
        <form className="card" onSubmit={run(() => api('/deliveries', { method: 'POST', body: { ...d, tank_id: +d.tank_id, litres: +d.litres, cost_per_litre: +d.cost_per_litre } }))}>
          <h3>Receive delivery</h3>
          <select required value={d.tank_id} onChange={(e) => setD({ ...d, tank_id: e.target.value })}>
            <option value="">Tank</option>{tanks.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.fuel})</option>)}</select>
          <input required type="number" step="0.01" placeholder="Litres" value={d.litres} onChange={(e) => setD({ ...d, litres: e.target.value })} />
          <input required type="number" step="0.01" placeholder="Cost per litre" value={d.cost_per_litre} onChange={(e) => setD({ ...d, cost_per_litre: e.target.value })} />
          <input placeholder="Supplier" value={d.supplier} onChange={(e) => setD({ ...d, supplier: e.target.value })} />
          <input placeholder="Invoice no." value={d.invoice_no} onChange={(e) => setD({ ...d, invoice_no: e.target.value })} />
          <button className="primary">Add stock</button>
        </form>
        <form className="card" onSubmit={run(() => api('/dip-readings', { method: 'POST', body: { ...dip, tank_id: +dip.tank_id, measured_litres: +dip.measured_litres } }))}>
          <h3>Dip reading (reconcile)</h3>
          <select required value={dip.tank_id} onChange={(e) => setDip({ ...dip, tank_id: e.target.value })}>
            <option value="">Tank</option>{tanks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          <input required type="number" step="0.01" placeholder="Measured litres" value={dip.measured_litres} onChange={(e) => setDip({ ...dip, measured_litres: e.target.value })} />
          <label><input type="checkbox" checked={dip.adjust} onChange={(e) => setDip({ ...dip, adjust: e.target.checked })} /> Correct system stock to measured</label>
          <button className="primary">Save reading</button>
        </form>
        <div className="card">
          <h3>Fuel prices</h3>
          {fuels.map((f) => (
            <div className="row" key={f.id}><span style={{ flex: 1 }}>{f.name}</span>
              <input type="number" step="0.01" defaultValue={f.price_per_litre} style={{ width: 90 }}
                onBlur={(e) => +e.target.value !== +f.price_per_litre && api(`/fuel-types/${f.id}/price`, { method: 'PUT', body: { price_per_litre: +e.target.value } }).then(load)} /></div>))}
          <small className="muted">Edit and click away to save.</small>
        </div>
        <div className="card">
          <h3>Recent dip readings</h3>
          <table><thead><tr><th>Tank</th><th>System</th><th>Measured</th><th>Variance</th></tr></thead>
            <tbody>{dips.map((r) => <tr key={r.id}><td>{r.tank}</td><td>{r.system_litres}</td><td>{r.measured_litres}</td>
              <td className={r.variance_litres < 0 ? 'neg' : ''}>{r.variance_litres}</td></tr>)}</tbody></table>
        </div>
        <div className="card">
          <h3>Recent deliveries</h3>
          <table><thead><tr><th>Date</th><th>Tank</th><th>Litres</th><th>Cost</th><th>Supplier</th></tr></thead>
            <tbody>{deliveries.map((r) => <tr key={r.id}><td>{new Date(r.received_at).toLocaleDateString()}</td><td>{r.tank}</td>
              <td>{r.litres}</td><td>{inr(r.cost_per_litre)}</td><td>{r.supplier}</td></tr>)}</tbody></table>
        </div>
      </div>
    </div>
  );
}
