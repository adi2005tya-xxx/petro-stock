import { useEffect, useState } from 'react';
import { adminPost, randomPassword, slugOf, FUELS } from './adminApi.js';
import { Field, Chip } from './Pieces.jsx';

const meterName = (i, fuel, count) => (count === 1 ? `${fuel} meter` : `M${i + 1} ${fuel}`);
const build = (count, fuels, old) => Array.from({ length: count }, (_, i) => ({ name: old[i]?.name ?? `Machine ${i + 1}`,
  meters: fuels.map((f) => ({ fuel: f, name: old[i]?.meters.find((m) => m.fuel === f)?.name ?? meterName(i, f, count) })) }));

// Add a petrol pump: details and owner on the left, the machines and what each one is called on the right.
export default function NewPump({ onCreated }) {
  const [f, setF] = useState({ name: '', code: '', city: '', address: '', phone: '' });
  const [count, setCount] = useState(2);
  const [fuels, setFuels] = useState(['Petrol', 'Diesel']);
  const [machines, setMachines] = useState(() => build(2, ['Petrol', 'Diesel'], []));
  const [owner, setOwner] = useState({ name: '', username: '', password: randomPassword() });
  const [userEdited, setUserEdited] = useState(false);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => setMachines((old) => build(count, fuels, old)), [count, fuels.join()]);
  const code = f.code || slugOf(f.name);
  useEffect(() => { if (!userEdited) setOwner((o) => ({ ...o, username: code ? `${code}.owner` : '' })); }, [code, userEdited]);
  const toggleFuel = (x) => setFuels((cur) => (cur.includes(x) ? (cur.length > 1 ? cur.filter((y) => y !== x) : cur) : FUELS.filter((y) => cur.includes(y) || y === x)));
  const rename = (mi, ti, v) => setMachines((ms) => ms.map((m, i) => (i !== mi ? m : ti === null ? { ...m, name: v } : { ...m, meters: m.meters.map((t, j) => (j === ti ? { ...t, name: v } : t)) })));
  const ready = f.name.trim().length > 1 && owner.name.trim().length > 1 && owner.username.trim().length > 2 && owner.password.length > 3;
  async function submit(e) {
    e.preventDefault(); setErr(''); setBusy(true);
    try { onCreated(await adminPost({ action: 'create_pump', ...f, code, machines, owner })); }
    catch (x) { setErr(x.message); }
    setBusy(false);
  }
  const set = (k) => (e) => setF({ ...f, [k]: k === 'code' ? slugOf(e.target.value) : e.target.value });
  return (
    <form className="ac-two" onSubmit={submit}>
      <div className="ac-col">
        <section className="ac-card">
          <h3>Petrol pump</h3>
          <Field label="Pump name"><input required placeholder="e.g. Shree Petroleum" value={f.name} onChange={set('name')} /></Field>
          <div className="ac-pair"><Field label="City"><input value={f.city} onChange={set('city')} /></Field><Field label="Phone"><input inputMode="tel" value={f.phone} onChange={set('phone')} /></Field></div>
          <Field label="Address"><input value={f.address} onChange={set('address')} /></Field>
          <Field label="Link code" hint={code ? `The pump’s own link will be ${location.origin}/${code}` : 'Used in the pump’s link and in usernames'}><input placeholder="auto from the name" value={f.code} onChange={set('code')} /></Field>
        </section>
        <section className="ac-card">
          <h3>Owner login</h3>
          <Field label="Owner name"><input placeholder="e.g. Mahesh Patil" value={owner.name} onChange={(e) => setOwner({ ...owner, name: e.target.value })} /></Field>
          <Field label="Username"><input autoCapitalize="none" value={owner.username} onChange={(e) => { setUserEdited(true); setOwner({ ...owner, username: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '') }); }} /></Field>
          <Field label="Password"><div className="ac-row"><input value={owner.password} onChange={(e) => setOwner({ ...owner, password: e.target.value })} /><button type="button" className="ac-btn ghost" onClick={() => setOwner({ ...owner, password: randomPassword() })}>New</button></div></Field>
          <small className="ac-muted">Managers and workers are added later, from the pump’s People tab.</small>
        </section>
      </div>
      <div className="ac-col">
        <section className="ac-card">
          <div className="ac-row between"><h3>Machines</h3>
            <div className="ac-stepper"><button type="button" aria-label="Fewer machines" onClick={() => setCount(Math.max(1, count - 1))}>−</button><b>{count}</b><button type="button" aria-label="More machines" onClick={() => setCount(Math.min(12, count + 1))}>+</button></div></div>
          <div className="ac-row wrap">{FUELS.map((x) => <button key={x} type="button" className={'ac-tag' + (fuels.includes(x) ? ' on' : '')} onClick={() => toggleFuel(x)}>{fuels.includes(x) ? '✓ ' : ''}{x}</button>)}</div>
          <small className="ac-muted">Name each machine and meter the way the pump calls them. You can change everything later.</small>
          <div className="ac-machines">
            {machines.map((m, mi) => (
              <div key={mi} className="ac-machine">
                <input className="ac-mname" aria-label={`Machine ${mi + 1} name`} value={m.name} onChange={(e) => rename(mi, null, e.target.value)} />
                {m.meters.map((t, ti) => <div key={t.fuel} className="ac-meter"><Chip fuel={t.fuel} /><input aria-label={`${m.name} ${t.fuel} meter name`} value={t.name} onChange={(e) => rename(mi, ti, e.target.value)} /></div>)}
              </div>))}
          </div>
        </section>
        {err && <p className="ac-err">{err}</p>}
        <button className="ac-btn primary lg" disabled={!ready || busy}>{busy ? 'Creating…' : 'Create petrol pump'}</button>
      </div>
    </form>
  );
}
