import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { tr } from '../i18n.js';
import { toast } from '../ui.jsx';

// Owner › Settings › Testing: the litres taken out of every nozzle each morning (the first shift of the day). Set once; a single day can be changed in Close shift.
const num = (v) => { const x = Number(String(v).replace(',', '.')); return String(v).trim() === '' ? NaN : x; };
const same = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-9;
const code = (n, list) => { const same2 = list.filter((x) => x.fuel === n.fuel); return n.code || ((n.fuel === 'Petrol' ? 'P' : n.fuel === 'Diesel' ? 'D' : String(n.fuel || '?')[0].toUpperCase()) + (same2.findIndex((x) => x.id === n.id) + 1)); };

export default function TestingDefaults() {
  const [d, setD] = useState(null); const [def, setDef] = useState('5'); const [vals, setVals] = useState({}); const [saved, setSaved] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const take = (x) => { setD(x); setDef(String(x.default_litres)); const v = Object.fromEntries(x.nozzles.map((n) => [n.id, String(n.litres)])); setVals(v); setSaved(JSON.stringify({ d: String(x.default_litres), v })); };
  useEffect(() => { api('rates?testing=1').then(take).catch((e) => setErr(e.message)); }, []);
  const dv = num(def);
  const diff = useMemo(() => (d ? d.nozzles.filter((n) => !same(num(vals[n.id]), dv)).length : 0), [d, vals, dv]);
  const on = !!d && diff === 0;
  const setAll = (x) => setVals(Object.fromEntries(d.nozzles.map((n) => [n.id, String(x)])));
  const machines = useMemo(() => {
    if (!d) return [];
    const out = new Map();
    const key = (n) => n.machine_name || ('M' + n.machine);
    for (const n of d.nozzles) { if (!out.has(key(n))) out.set(key(n), { name: n.machine_name || tr('crew.machine', { n: n.machine }), metered: [], none: [] }); out.get(key(n)).metered.push(n); }
    for (const n of d.nometer) { const k = n.machine_name || ('M' + n.id); if (!out.has(k)) out.set(k, { name: n.machine_name || tr('crew.machine', { n: '' }), metered: [], none: [] }); out.get(k).none.push(n); }
    return [...out.values()];
  }, [d]);
  const dirty = d && JSON.stringify({ d: def, v: vals }) !== saved;
  const bad = !Number.isFinite(dv) || dv < 0 || dv > 1000 || (d && d.nozzles.some((n) => { const v = num(vals[n.id]); return !Number.isFinite(v) || v < 0 || v > 1000; }));
  function turnOn() { if (on) return; const before = vals; setAll(def); toast(tr('tdef.allDone', { x: dv }), 'ok', { ms: 5000, action: { label: tr('rem.undo'), run: () => setVals(before) } }); }
  const changeDefault = (v) => { const clean = v.replace(',', '.').replace(/[^0-9.]/g, ''); const wasOn = on; setDef(clean); if (wasOn && Number.isFinite(num(clean))) setAll(clean); };
  async function save() {
    setBusy(true); setErr('');
    try { take(await api('rates', { method: 'POST', body: { action: 'testing_defaults', default_litres: dv, litres: Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, num(v)])) } })); toast(tr('tdef.saved')); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  }
  if (!d) return err ? <p className="err">{err}</p> : <p className="muted">…</p>;
  return (
    <div className="tdef">
      <div className="card tdeftop">
        <div className="tdeftext"><span>{tr('tdef.default')} · <label className="tdefbox"><input inputMode="decimal" aria-label={tr('tdef.default')} value={def} onChange={(e) => changeDefault(e.target.value)} /><small>L</small></label> {tr('tdef.forEvery')}</span>
          {!on && <button type="button" className="tdefamber" onClick={turnOn}>{tr('tdef.off', { n: diff, x: Number.isFinite(dv) ? dv : 0 })}</button>}</div>
        <label className="switchrow"><input type="checkbox" role="switch" checked={on} onChange={turnOn} aria-label={tr('tdef.default')} /></label>
      </div>
      {machines.map((m) => (
        <div key={m.name} className="card tdefmach"><b>{m.name}</b>
          {m.metered.map((n) => { const v = num(vals[n.id]), ch = !same(v, dv); return (
            <div key={n.id} className={'tdefrow' + (ch ? ' chg' : '')}><span className={'fcode sm ' + n.fuel}>{code(n, m.metered)}</span><span className="trname">{n.label}</span>
              <span className="trbox"><input inputMode="decimal" aria-label={n.label} value={vals[n.id]} onChange={(e) => setVals((x) => ({ ...x, [n.id]: e.target.value.replace(',', '.').replace(/[^0-9.]/g, '') }))} /><small>L</small></span></div>); })}
          {m.none.map((n) => <div key={'x' + n.id} className="tdefrow off"><span className="fcode sm grey">{n.code || '—'}</span><span className="trname">{n.name}</span><span className="badge">{tr('tdef.nometer')}</span></div>)}
          {m.none.length > 0 && <small className="muted">{tr('tdef.satNote')}</small>}
        </div>))}
      {err && <p className="err">{err}</p>}
      <button type="button" className="primary big" disabled={busy || !dirty || bad} onClick={save}>{tr('tdef.save')}</button>
    </div>
  );
}
