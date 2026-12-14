import { useEffect, useState } from 'react';
import { adminPost, randomPassword, slugOf, FUELS } from './adminApi.js';

const meterName = (i, fuel, count) => (count === 1 ? `${fuel} meter` : `M${i + 1} ${fuel}`);
const build = (count, fuels, old) => Array.from({ length: count }, (_, i) => ({ name: old[i]?.name ?? `Machine ${i + 1}`,
  meters: fuels.map((f) => ({ fuel: f, name: old[i]?.meters.find((m) => m.fuel === f)?.name ?? meterName(i, f, count) })) }));

// Add a petrol pump: its details, how many machines it has and what each machine / meter is called, and the owner's login.
export default function AddPump({ onCreated }) {
  const [f, setF] = useState({ name: '', code: '', city: '', address: '', phone: '' });
  const [count, setCount] = useState(2);
  const [fuels, setFuels] = useState(['Petrol', 'Diesel']);
  const [machines, setMachines] = useState(() => build(2, ['Petrol', 'Diesel'], []));
  const [owner, setOwner] = useState({ name: '', username: '', password: randomPassword() });
  const [userEdited, setUserEdited] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => setMachines((old) => build(count, fuels, old)), [count, fuels.join()]);
  const code = f.code || slugOf(f.name);
  useEffect(() => { if (!userEdited) setOwner((o) => ({ ...o, username: code ? `${code}.owner` : '' })); }, [code, userEdited]);
  const toggleFuel = (x) => setFuels((cur) => (cur.includes(x) ? (cur.length > 1 ? cur.filter((y) => y !== x) : cur) : FUELS.filter((y) => cur.includes(y) || y === x)));
  const rename = (mi, ti, v) => setMachines((ms) => ms.map((m, i) => (i !== mi ? m : ti === null ? { ...m, name: v } : { ...m, meters: m.meters.map((t, j) => (j === ti ? { ...t, name: v } : t)) })));

  async function submit(e) {
    e.preventDefault(); setErr(''); setBusy(true);
    try { onCreated(await adminPost({ action: 'create_pump', ...f, code, machines, owner })); }
    catch (x) { setErr(x.message); }
    setBusy(false);
  }
  const ready = f.name.trim().length > 1 && owner.name.trim().length > 1 && owner.username.trim().length > 2 && owner.password.length > 3;
  return (
    <form className="adminform" onSubmit={submit}>
      <div className="card">
        <h3>Petrol pump</h3>
        <input required placeholder="Pump name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <div className="row"><input placeholder="City" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /><input inputMode="tel" placeholder="Phone" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
        <input placeholder="Address" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
        <label className="lbl">Short code (used in usernames)<input placeholder="auto" value={f.code} onChange={(e) => setF({ ...f, code: slugOf(e.target.value) })} /></label>
        {!f.code && code && <small className="muted">Code: <b>{code}</b></small>}
      </div>

      <div className="card">
        <h3>Machines</h3>
        <div className="row stepbox"><span>Total machines</span>
          <div className="stepper2"><button type="button" onClick={() => setCount(Math.max(1, count - 1))} aria-label="Fewer machines">−</button><b>{count}</b><button type="button" onClick={() => setCount(Math.min(12, count + 1))} aria-label="More machines">+</button></div></div>
        <div className="chipsrow">{FUELS.map((x) => <button type="button" key={x} className={fuels.includes(x) ? 'on' : ''} onClick={() => toggleFuel(x)}>{fuels.includes(x) ? '✓ ' : ''}{x}</button>)}</div>
        <small className="muted">Name each machine and meter the way the pump calls them. You can change this later.</small>
        {machines.map((m, mi) => (
          <div key={mi} className="machine">
            <input className="mname" aria-label={`Machine ${mi + 1} name`} value={m.name} onChange={(e) => rename(mi, null, e.target.value)} />
            {m.meters.map((t, ti) => <div key={t.fuel} className="meterline"><span className={'fdot ' + t.fuel} /><input aria-label={`${m.name} ${t.fuel} meter name`} value={t.name} onChange={(e) => rename(mi, ti, e.target.value)} /><small>{t.fuel}</small></div>)}
          </div>))}
      </div>

      <div className="card">
        <h3>Owner login</h3>
        <input required placeholder="Owner name" value={owner.name} onChange={(e) => setOwner({ ...owner, name: e.target.value })} />
        <label className="lbl">Username<input autoCapitalize="none" value={owner.username} onChange={(e) => { setUserEdited(true); setOwner({ ...owner, username: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '') }); }} /></label>
        <label className="lbl">Password<div className="row"><input value={owner.password} onChange={(e) => setOwner({ ...owner, password: e.target.value })} /><button type="button" style={{ flex: 'none' }} onClick={() => setOwner({ ...owner, password: randomPassword() })}>New</button></div></label>
      </div>
      {err && <p className="err">{err}</p>}
      <button className="primary big" disabled={!ready || busy}>{busy ? 'Creating…' : 'Create petrol pump'}</button>
    </form>
  );
}
