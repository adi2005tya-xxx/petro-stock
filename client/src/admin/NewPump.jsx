import { useEffect, useState } from 'react';
import { adminPost, randomPassword, slugOf, FUELS } from './adminApi.js';
import { Grid, Row, Sec } from './xl.jsx';

const meterName = (i, fuel, count) => (count === 1 ? `${fuel} meter` : `M${i + 1} ${fuel}`);
const build = (count, fuels, old) => Array.from({ length: count }, (_, i) => ({ name: old[i]?.name ?? `Machine ${i + 1}`,
  meters: fuels.map((f) => ({ fuel: f, name: old[i]?.meters.find((m) => m.fuel === f)?.name ?? meterName(i, f, count) })) }));

// Add a petrol pump as a sheet: details, machines and meter names, owner login.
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
  async function submit() {
    setErr(''); setBusy(true);
    try { onCreated(await adminPost({ action: 'create_pump', ...f, code, machines, owner })); }
    catch (x) { setErr(x.message); }
    setBusy(false);
  }
  const F = (k, ph, mode) => <input value={f[k]} placeholder={ph} inputMode={mode} onChange={(e) => setF({ ...f, [k]: k === 'code' ? slugOf(e.target.value) : e.target.value })} />;
  return (
    <>
      <Grid title="New petrol pump" heads={['Field', 'Value', 'Note']} narrow>
        <Row><td className="ro b">Pump name</td><td>{F('name', 'e.g. Shree Petroleum')}</td><td className="ro muted">Required</td></Row>
        <Row><td className="ro b">City</td><td>{F('city', '')}</td><td className="ro muted" /></Row>
        <Row><td className="ro b">Phone</td><td>{F('phone', '', 'tel')}</td><td className="ro muted" /></Row>
        <Row><td className="ro b">Address</td><td>{F('address', '')}</td><td className="ro muted" /></Row>
        <Row><td className="ro b">Short code</td><td>{F('code', code || 'auto')}</td><td className="ro muted">Used in the pump’s link and usernames{code ? ` → /${code}` : ''}</td></Row>
      </Grid>

      <Grid title="Machines and meters" heads={['Machine', 'Meter', 'Fuel']} narrow
        tools={<span className="xltools">
          <span>Total machines</span><button className="xb" onClick={() => setCount(Math.max(1, count - 1))} aria-label="Fewer machines">−</button><b>{count}</b><button className="xb" onClick={() => setCount(Math.min(12, count + 1))} aria-label="More machines">+</button>
          <span className="sp" />{FUELS.map((x) => <label key={x} className="xchk"><input type="checkbox" checked={fuels.includes(x)} onChange={() => toggleFuel(x)} />{x}</label>)}</span>}>
        {machines.map((m, mi) => m.meters.map((t, ti) => (
          <Row key={mi + t.fuel}>
            {ti === 0 && <td rowSpan={m.meters.length} className="grp"><input aria-label={`Machine ${mi + 1} name`} value={m.name} onChange={(e) => rename(mi, null, e.target.value)} /></td>}
            <td><input aria-label={`${m.name} ${t.fuel} meter name`} value={t.name} onChange={(e) => rename(mi, ti, e.target.value)} /></td>
            <td className={'ro fuelc ' + t.fuel}>{t.fuel}</td>
          </Row>)))}
      </Grid>

      <Grid title="Owner login" heads={['Field', 'Value', 'Note']} narrow>
        <Row><td className="ro b">Owner name</td><td><input value={owner.name} placeholder="e.g. Mahesh Patil" onChange={(e) => setOwner({ ...owner, name: e.target.value })} /></td><td className="ro muted">Required</td></Row>
        <Row><td className="ro b">Username</td><td><input autoCapitalize="none" value={owner.username} onChange={(e) => { setUserEdited(true); setOwner({ ...owner, username: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '') }); }} /></td><td className="ro muted">Letters, digits, . _ -</td></Row>
        <Row><td className="ro b">Password</td><td><input value={owner.password} onChange={(e) => setOwner({ ...owner, password: e.target.value })} /></td><td className="ro"><button className="xb" onClick={() => setOwner({ ...owner, password: randomPassword() })}>New password</button></td></Row>
      </Grid>
      <div className="xlactions">{err && <span className="err">{err}</span>}<button className="xb primary big" disabled={!ready || busy} onClick={submit}>{busy ? 'Creating…' : 'Create petrol pump'}</button></div>
    </>
  );
}
