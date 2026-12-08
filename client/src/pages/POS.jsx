import { useEffect, useState } from 'react';
import { api, inr } from '../api.js';

export default function POS() {
  const [nozzles, setNozzles] = useState([]);
  const [sales, setSales] = useState([]);
  const [f, setF] = useState({ nozzle_id: '', mode: 'litres', value: '', payment_method: 'cash', vehicle_no: '' });
  const [msg, setMsg] = useState('');
  const load = () => { api('/nozzles').then(setNozzles); api('/sales').then(setSales); };
  useEffect(load, []);
  const nz = nozzles.find((n) => n.id == f.nozzle_id);
  const preview = nz && f.value ? (f.mode === 'litres' ? f.value * nz.price_per_litre : f.value / nz.price_per_litre) : null;

  async function submit(e) {
    e.preventDefault(); setMsg('');
    try {
      const body = { nozzle_id: +f.nozzle_id, payment_method: f.payment_method, vehicle_no: f.vehicle_no,
        [f.mode === 'litres' ? 'litres' : 'amount']: +f.value };
      const s = await api('/sales', { method: 'POST', body });
      setMsg(`Sale recorded: ${s.litres} L = ${inr(s.amount)}`);
      setF({ ...f, value: '', vehicle_no: '' }); load();
    } catch (e) { setMsg('⚠ ' + e.message); }
  }
  return (
    <div className="grid">
      <form className="card" onSubmit={submit}>
        <h3>New sale</h3>
        <select required value={f.nozzle_id} onChange={(e) => setF({ ...f, nozzle_id: e.target.value })}>
          <option value="">Select nozzle</option>
          {nozzles.map((n) => <option key={n.id} value={n.id}>{n.label} — {n.fuel} @ {inr(n.price_per_litre)}/L</option>)}
        </select>
        <div className="row">
          <select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value, value: '' })}>
            <option value="litres">By litres</option><option value="amount">By amount (₹)</option>
          </select>
          <input required type="number" step="0.01" min="0.01" value={f.value} placeholder={f.mode === 'litres' ? 'Litres' : 'Amount'}
            onChange={(e) => setF({ ...f, value: e.target.value })} />
        </div>
        {preview != null && <p className="muted">{f.mode === 'litres' ? 'Total: ' + inr(preview) : (preview).toFixed(2) + ' L'}</p>}
        <select value={f.payment_method} onChange={(e) => setF({ ...f, payment_method: e.target.value })}>
          {['cash', 'card', 'upi', 'credit'].map((p) => <option key={p}>{p}</option>)}
        </select>
        <input value={f.vehicle_no} placeholder="Vehicle no. (optional)" onChange={(e) => setF({ ...f, vehicle_no: e.target.value })} />
        <button className="primary">Record sale</button>
        {msg && <p>{msg}</p>}
      </form>
      <div className="card">
        <h3>Recent sales</h3>
        <table><thead><tr><th>Time</th><th>Nozzle</th><th>Fuel</th><th>Litres</th><th>Amount</th><th>Pay</th></tr></thead>
          <tbody>{sales.map((s) => (
            <tr key={s.id}><td>{new Date(s.sold_at).toLocaleTimeString()}</td><td>{s.nozzle}</td><td>{s.fuel}</td>
              <td>{s.litres}</td><td>{inr(s.amount)}</td><td>{s.payment_method}</td></tr>))}</tbody></table>
      </div>
    </div>
  );
}
