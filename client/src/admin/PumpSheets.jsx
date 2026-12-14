import { useEffect, useState } from 'react';
import { adminGet, adminAct, slugOf, FUELS } from './adminApi.js';
import { Editable } from './Parts.jsx';
import { Grid, Row } from './xl.jsx';
import SettingsSheet from './SettingsSheet.jsx';
import ReportSheet from './ReportSheet.jsx';

// One pump = one workbook. `sheet` picks the tab: machines | people | settings | details.
export default function PumpSheets({ id, sheet, onCred, onChanged }) {
  const [d, setD] = useState(null);
  useEffect(() => { setD(null); adminGet('?pump=' + id).then(setD).catch(() => setD(false)); }, [id]);
  async function act(body) {
    const r = await adminAct(body);
    if (r) { if (r.credentials) onCred({ ...r.credentials, code: r.pump.code }, r.pump.name); setD(r); onChanged?.(); }
    return r;
  }
  if (d === false) return <p className="err">Could not load this pump.</p>;
  if (!d) return <p className="muted">Loading…</p>;
  if (sheet === 'machines') return <Machines d={d} act={act} />;
  if (sheet === 'people') return <People d={d} act={act} />;
  if (sheet === 'report') return <ReportSheet d={d} act={act} />;
  if (sheet === 'settings') return <SettingsSheet d={d} act={act} />;
  return <Details d={d} act={act} />;
}

function Machines({ d, act }) {
  const [nm, setNm] = useState('');
  const [mt, setMt] = useState({});
  const [tk, setTk] = useState({ name: '', fuel: 'Petrol', capacity_litres: '' });
  const fuelSel = (v, on) => <select value={v} onChange={(e) => on(e.target.value)}>{FUELS.map((x) => <option key={x}>{x}</option>)}</select>;
  return (
    <>
      <Grid title="Machines and meters" heads={['Machine', 'Meter name', 'Fuel', 'Tank', '']}>
        {d.machines.map((m) => {
          const f = mt[m.id] || { name: '', fuel: 'Petrol' }, span = m.meters.length + 1;
          const grp = <td rowSpan={span} className="grp"><Editable value={m.name} onSave={(v) => v && act({ action: 'rename_machine', id: m.id, name: v })} />
            <button className="xb danger" onClick={() => window.confirm(`Delete ${m.name} and its meters?`) && act({ action: 'delete_machine', id: m.id })}>Delete machine</button></td>;
          return [
            ...m.meters.map((t, i) => (
              <Row key={t.id}>
                {i === 0 && grp}
                <td><Editable value={t.name} onSave={(v) => v && act({ action: 'update_meter', id: t.id, name: v })} /></td>
                <td>{fuelSel(t.fuel, (v) => act({ action: 'update_meter', id: t.id, fuel: v }))}</td>
                <td><select value={t.tank_id || ''} onChange={(e) => act({ action: 'update_meter', id: t.id, tank_id: e.target.value || null })}><option value="">— no tank —</option>{d.tanks.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></td>
                <td className="act"><button className="xb danger" aria-label={`Delete ${t.name}`} onClick={() => act({ action: 'delete_meter', id: t.id })}>✕</button></td>
              </Row>)),
            <Row key={'add' + m.id} cls="addrow">
              {m.meters.length === 0 && grp}
              <td><input placeholder="＋ new meter name" value={f.name} onChange={(e) => setMt({ ...mt, [m.id]: { ...f, name: e.target.value } })} /></td>
              <td>{fuelSel(f.fuel, (v) => setMt({ ...mt, [m.id]: { ...f, fuel: v } }))}</td><td className="ro" />
              <td className="act"><button className="xb primary" disabled={!f.name.trim()} onClick={async () => { if (await act({ action: 'add_meter', machine_id: m.id, name: f.name, fuel: f.fuel })) setMt({ ...mt, [m.id]: { name: '', fuel: f.fuel } }); }}>Add</button></td>
            </Row>,
          ];
        })}
        <Row cls="addrow"><td className="ro b">＋ New machine</td><td colSpan={3}><input placeholder={`Machine ${d.machines.length + 1}`} value={nm} onChange={(e) => setNm(e.target.value)} /></td>
          <td className="act"><button className="xb primary" onClick={async () => { if (await act({ action: 'add_machine', pump_id: d.pump.id, name: nm || `Machine ${d.machines.length + 1}` })) setNm(''); }}>Add</button></td></Row>
      </Grid>

      <Grid title="Tanks" heads={['Tank', 'Fuel', 'Capacity (litres)', '']} narrow>
        {d.tanks.map((t) => (
          <Row key={t.id}>
            <td><Editable value={t.name} onSave={(v) => v && act({ action: 'update_tank', id: t.id, name: v })} /></td>
            <td>{fuelSel(t.fuel, (v) => act({ action: 'update_tank', id: t.id, fuel: v }))}</td>
            <td><Editable type="number" inputMode="decimal" value={t.capacity_litres ?? ''} placeholder="—" onSave={(v) => act({ action: 'update_tank', id: t.id, capacity_litres: v === '' ? null : v })} /></td>
            <td className="act"><button className="xb danger" aria-label={`Delete ${t.name}`} onClick={() => act({ action: 'delete_tank', id: t.id })}>✕</button></td>
          </Row>))}
        <Row cls="addrow">
          <td><input placeholder="＋ new tank name" value={tk.name} onChange={(e) => setTk({ ...tk, name: e.target.value })} /></td>
          <td>{fuelSel(tk.fuel, (v) => setTk({ ...tk, fuel: v }))}</td>
          <td><input type="number" inputMode="decimal" placeholder="litres" value={tk.capacity_litres} onChange={(e) => setTk({ ...tk, capacity_litres: e.target.value })} /></td>
          <td className="act"><button className="xb primary" disabled={!tk.name.trim()} onClick={async () => { if (await act({ action: 'add_tank', pump_id: d.pump.id, ...tk })) setTk({ name: '', fuel: tk.fuel, capacity_litres: '' }); }}>Add</button></td>
        </Row>
      </Grid>
    </>
  );
}

const ROLE = { owner: 'Owner', manager: 'Manager', worker: 'Worker' };
function People({ d, act }) {
  const [f, setF] = useState({ role: 'manager', name: '', username: '', password: '' });
  const [edited, setEdited] = useState(false);
  const suggested = f.name.trim() ? `${d.pump.code}.${slugOf(f.name.trim().split(' ')[0])}` : '';
  const username = edited ? f.username : suggested;
  return (
    <Grid title="People and logins" heads={['Role', 'Name', 'Username', 'Password', 'Status', 'Last login', '']}>
      {d.users.map((u) => (
        <Row key={u.id} cls={u.active ? '' : 'off'}>
          <td className="ro b">{ROLE[u.role]}</td>
          <td><Editable value={u.name} onSave={(v) => v && act({ action: 'update_user', id: u.id, name: v })} /></td>
          <td className="ro mono">{u.username}</td>
          <td className="ro"><span className="muted">••••••••</span> <button className="xb" onClick={() => window.confirm(`Make a new password for ${u.name}? The old one stops working.`) && act({ action: 'update_user', id: u.id, reset: true })}>Reset</button></td>
          <td><select value={u.active ? 'yes' : 'no'} onChange={(e) => act({ action: 'update_user', id: u.id, active: e.target.value === 'yes' })}><option value="yes">Active</option><option value="no">Disabled</option></select></td>
          <td className="ro">{u.last_login ? new Date(u.last_login).toLocaleDateString('en-IN') : 'never'}</td><td className="ro" />
        </Row>))}
      <Row cls="addrow">
        <td><select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
        <td><input placeholder="＋ new person’s name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></td>
        <td><input autoCapitalize="none" placeholder="username (auto)" value={username} onChange={(e) => { setEdited(true); setF({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '') }); }} /></td>
        <td><input placeholder="password (auto)" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></td>
        <td className="ro" /><td className="ro" />
        <td className="act"><button className="xb primary" disabled={f.name.trim().length < 2} onClick={async () => { if (await act({ action: 'add_user', pump_id: d.pump.id, role: f.role, name: f.name, username, password: f.password })) { setF({ role: f.role, name: '', username: '', password: '' }); setEdited(false); } }}>Add</button></td>
      </Row>
    </Grid>
  );
}

function Details({ d, act }) {
  const p = d.pump, save = (k) => (v) => act({ action: 'update_pump', id: p.id, [k]: v });
  return (
    <Grid title="Pump details" heads={['Field', 'Value']} narrow>
      <Row><td className="ro b">Pump name</td><td><Editable value={p.name} onSave={(v) => v && save('name')(v)} /></td></Row>
      <Row><td className="ro b">Owner</td><td><Editable value={p.owner_name} onSave={save('owner_name')} /></td></Row>
      <Row><td className="ro b">Phone</td><td><Editable value={p.phone} inputMode="tel" onSave={save('phone')} /></td></Row>
      <Row><td className="ro b">City</td><td><Editable value={p.city} onSave={save('city')} /></td></Row>
      <Row><td className="ro b">Address</td><td><Editable value={p.address} onSave={save('address')} /></td></Row>
      <Row><td className="ro b">Link</td><td className="ro mono">{location.origin}/{p.code}</td></Row>
      <Row><td className="ro b">Status</td><td><select value={p.active ? 'yes' : 'no'} onChange={(e) => act({ action: 'update_pump', id: p.id, active: e.target.value === 'yes' })}><option value="yes">Active</option><option value="no">Disabled — nobody can sign in</option></select></td></Row>
    </Grid>
  );
}
