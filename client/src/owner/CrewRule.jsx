import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { tr } from '../i18n.js';

// Owner > Settings: who handles what. The manager only says who is in the shift; the machines and nozzles are then set by themselves
// (worker 1 takes Petrol, worker 2 takes Diesel; or each worker takes some machines).
export default function CrewRule() {
  const [d, setD] = useState(null); const [mode, setMode] = useState('none'); const [rows, setRows] = useState([]); const [err, setErr] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const take = (v) => { setD(v); setMode(v.rule ? v.rule.mode : 'none'); setRows(Array.from({ length: v.boxes }, (_, i) => (v.rule && v.rule.rows[i] ? v.rule.rows[i].targets : []))); };
  useEffect(() => { api('rates?crewrule=1').then(take).catch((e) => setErr(e.message)); }, []);
  if (!d) return err ? <p className="err">{err}</p> : <div className="skel"><i /><i /></div>;
  const opts = mode === 'machine' ? d.machines : d.products.map((p) => ({ id: p, name: p }));
  const taken = (t, except) => rows.some((r, i) => i !== except && r.includes(t));
  const toggle = (i, t) => setRows((rs) => rs.map((r, k) => (k !== i ? r : r.includes(t) ? r.filter((x) => x !== t) : [...r, t])));
  const preset = () => { setMode('product'); setRows(Array.from({ length: d.boxes }, (_, i) => (d.products[i] ? [d.products[i]] : []))); };
  async function save() { setBusy(true); setErr(''); setMsg(''); try { take(await api('rates', { method: 'POST', body: { action: 'crew_rule', mode, rows: mode === 'none' ? [] : rows.map((r) => ({ targets: r })) } })); setMsg(tr('crewdef.saved')); } catch (e) { setErr(e.message); } finally { setBusy(false); } }
  return (
    <div className="crewrule" data-testid="crew-rule">
      <p className="muted" style={{ margin: 0 }}>{tr('rule.sub')}</p>
      <div className="seg" role="group">{[['none', 'rule.none'], ['product', 'rule.product'], ['machine', 'rule.machine']].map(([k, l]) => <button key={k} type="button" data-testid={'rule-' + k} className={mode === k ? 'on' : ''} aria-pressed={mode === k} onClick={() => { setMode(k); setRows(Array.from({ length: d.boxes }, () => [])); }}>{tr(l)}</button>)}</div>
      {mode !== 'none' && rows.map((r, i) => (
        <div key={i} className="attrow"><span>{tr('att.worker', { n: i + 1 })}</span>
          <div className="tchips" role="group">{opts.map((o) => <button key={o.id} type="button" className={'tchip' + (r.includes(o.id) ? ' on' : '')} aria-pressed={r.includes(o.id)} disabled={taken(o.id, i)} data-testid={`rule-${i}-${o.id}`} onClick={() => toggle(i, o.id)}>{o.name}</button>)}</div></div>))}
      {mode === 'product' && <button type="button" className="ghost" data-testid="rule-preset" onClick={preset}>{tr('rule.preset')}</button>}
      <button type="button" className="primary" data-testid="rule-save" disabled={busy} onClick={save}>{tr('crewdef.save')}</button>
      {msg && <small className="ccok" role="status">✓ {msg}</small>}{err && <p className="err" role="alert" style={{ margin: 0 }}>{err}</p>}
    </div>
  );
}
