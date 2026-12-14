import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { TANKS } from '../config.js';

// Paste a tank's dip chart (DIP, VOLUME, DIFF). Until one is saved, the assumed 70 KL chart is used.
export default function ChartEditor() {
  const [charts, setCharts] = useState({});
  const [tank, setTank] = useState(TANKS[0].id);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const load = () => api('dipchart').then((d) => setCharts(d.charts)).catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, []);
  async function save() { setMsg(''); try { const r = await api('dipchart', { method: 'POST', body: { tank, text } }); setText(''); setMsg(`Saved ${r.rows} rows.`); load(); } catch (e) { setMsg(e.message); } }
  const own = (charts[tank] || []).length;
  return (
    <div className="card">
      <h3>Tank dip charts</h3>
      <p className="muted" style={{ margin: 0 }}>{own ? `This tank uses your chart (${own} rows).` : 'This tank uses the assumed 70 KL chart (300 cm dia × 1050 cm).'} Paste a new one to replace it.</p>
      <select value={tank} onChange={(e) => { setTank(e.target.value); setMsg(''); }}>{TANKS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
      <textarea rows={6} placeholder={'DIP  VOLUME  DIFF\n1  23.95  2.40\n2  67.91  4.40'} value={text} onChange={(e) => setText(e.target.value)} />
      {msg && <p className={/^Saved/.test(msg) ? 'pos' : 'err'} style={{ margin: 0 }}>{msg}</p>}
      <button className="primary" disabled={!text.trim()} onClick={save}>Save chart</button>
    </div>
  );
}
