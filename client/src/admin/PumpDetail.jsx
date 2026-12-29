import { useEffect, useState } from 'react';
import { adminGet, adminPost, slugOf, FUELS } from './adminApi.js';
import { Editable } from './Parts.jsx';
import SettingsSheet from './SettingsSheet.jsx';

const KIND = { owner: 'Owner', manager: 'Managers', worker: 'Workers' };

export default function PumpDetail({ id, onCred, onChanged }) {
  const [d, setD] = useState(null);
  const [tab, setTab] = useState('machines');
  const [err, setErr] = useState('');
  useEffect(() => { adminGet('?pump=' + id).then(setD).catch((e) => setErr(e.message)); }, [id]);
  async function act(body) {
    setErr('');
    try { const r = await adminPost(body); if (r.credentials) onCred({ ...r.credentials, name: r.credentials.name || undefined, code: r.pump.code }, r.pump.name); setD(r); onChanged?.(); return r; }
    catch (e) { setErr(e.message); return null; }
  }
  if (!d) return <div className="card">{err ? <p className="err">{err}</p> : <p className="muted">Loading…</p>}</div>;
  const { pump } = d;
  return (
    <>
      <div className="card">
        <div className="step"><h3>{pump.name}</h3><span className={'badge ' + (pump.active ? 'ok' : 'warn')}>{pump.active ? 'Active' : 'Disabled'}</span></div>
        <small className="muted">{[pump.city, pump.address].filter(Boolean).join(' · ')}{pump.phone ? ' · ' + pump.phone : ''} · link <b>/{pump.code}</b></small>
        <div className="seg">{[['machines', 'Machines'], ['people', 'People'], ['sheet', 'Settings'], ['about', 'Details']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      </div>
      {err && <p className="err">{err}</p>}
      {tab === 'machines' && <Machines d={d} act={act} />}
      {tab === 'people' && <People d={d} act={act} />}
      {tab === 'sheet' && <SettingsSheet d={d} act={act} />}
      {tab === 'about' && <About d={d} act={act} />}
    </>
  );
}

function Machines({ d, act }) {
  const [nm, setNm] = useState('');
  const [mt, setMt] = useState({});                       // new meter form per machine: {name, fuel}
  const [tk, setTk] = useState({ name: '', fuel: 'Petrol', capacity_litres: '' });
  return (
    <>
      {d.machines.map((m) => {
        const f = mt[m.id] || { name: '', fuel: 'Petrol' };
        return (
          <div key={m.id} className="card machinecard half">
            <div className="row"><Editable className="mname" value={m.name} onSave={(v) => v && act({ action: 'rename_machine', id: m.id, name: v })} />
              <button className="mini danger" style={{ flex: 'none' }} onClick={() => window.confirm(`Delete ${m.name} and its meters?`) && act({ action: 'delete_machine', id: m.id })}>Delete</button></div>
            {m.meters.map((t) => (
              <div key={t.id} className="meterrow">
                <Editable value={t.name} onSave={(v) => v && act({ action: 'update_meter', id: t.id, name: v })} />
                <select value={t.fuel} onChange={(e) => act({ action: 'update_meter', id: t.id, fuel: e.target.value })}>{FUELS.map((x) => <option key={x}>{x}</option>)}</select>
                <select value={t.tank_id || ''} onChange={(e) => act({ action: 'update_meter', id: t.id, tank_id: e.target.value || null })}><option value="">No tank</option>{d.tanks.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select>
                <button className="mini danger" aria-label={`Delete ${t.name}`} onClick={() => act({ action: 'delete_meter', id: t.id })}>✕</button>
              </div>))}
            <div className="meterrow addrow">
              <input placeholder="New meter name" value={f.name} onChange={(e) => setMt({ ...mt, [m.id]: { ...f, name: e.target.value } })} />
              <select value={f.fuel} onChange={(e) => setMt({ ...mt, [m.id]: { ...f, fuel: e.target.value } })}>{FUELS.map((x) => <option key={x}>{x}</option>)}</select>
              <button className="primary" disabled={!f.name.trim()} onClick={async () => { if (await act({ action: 'add_meter', machine_id: m.id, name: f.name, fuel: f.fuel })) setMt({ ...mt, [m.id]: { name: '', fuel: f.fuel } }); }}>＋ Meter</button>
            </div>
          </div>);
      })}
      <div className="card half">
        <h3>Add a machine</h3>
        <div className="row"><input placeholder={`Machine ${d.machines.length + 1}`} value={nm} onChange={(e) => setNm(e.target.value)} />
          <button className="primary" style={{ flex: 'none' }} onClick={async () => { if (await act({ action: 'add_machine', pump_id: d.pump.id, name: nm || `Machine ${d.machines.length + 1}` })) setNm(''); }}>＋ Machine</button></div>
      </div>
      <div className="card">
        <h3>Tanks</h3>
        {d.tanks.map((t) => (
          <div key={t.id} className="tankrow">
            <Editable value={t.name} onSave={(v) => v && act({ action: 'update_tank', id: t.id, name: v })} />
            <select value={t.fuel} onChange={(e) => act({ action: 'update_tank', id: t.id, fuel: e.target.value })}>{FUELS.map((x) => <option key={x}>{x}</option>)}</select>
            <Editable type="number" inputMode="decimal" value={t.capacity_litres ?? ''} placeholder="Litres" onSave={(v) => act({ action: 'update_tank', id: t.id, capacity_litres: v === '' ? null : v })} />
            <button className="mini danger" aria-label={`Delete ${t.name}`} onClick={() => act({ action: 'delete_tank', id: t.id })}>✕</button>
          </div>))}
        <div className="tankrow addrow">
          <input placeholder="New tank name" value={tk.name} onChange={(e) => setTk({ ...tk, name: e.target.value })} />
          <select value={tk.fuel} onChange={(e) => setTk({ ...tk, fuel: e.target.value })}>{FUELS.map((x) => <option key={x}>{x}</option>)}</select>
          <input type="number" inputMode="decimal" placeholder="Litres" value={tk.capacity_litres} onChange={(e) => setTk({ ...tk, capacity_litres: e.target.value })} />
          <button className="primary" disabled={!tk.name.trim()} onClick={async () => { if (await act({ action: 'add_tank', pump_id: d.pump.id, ...tk })) setTk({ name: '', fuel: tk.fuel, capacity_litres: '' }); }}>＋ Tank</button>
        </div>
      </div>
    </>
  );
}

function People({ d, act }) {
  const [f, setF] = useState({ role: 'manager', name: '', username: '', password: '' });
  const [edited, setEdited] = useState(false);
  const suggested = f.name.trim() ? `${d.pump.code}.${slugOf(f.name.trim().split(' ')[0])}` : '';
  const username = edited ? f.username : suggested;
  return (
    <>
      {['owner', 'manager', 'worker'].map((k) => (
        <div key={k} className="card half">
          <h3>{KIND[k]}</h3>
          {d.users.filter((u) => u.role === k).length === 0 && <small className="muted">None yet</small>}
          {d.users.filter((u) => u.role === k).map((u) => (
            <div key={u.id} className={'person' + (u.active ? '' : ' off')}>
              <div className="who"><Editable className="pname" value={u.name} onSave={(v) => v && act({ action: 'update_user', id: u.id, name: v })} />
                <small className="muted"><span className="mono">{u.username}</span>{u.last_login ? ' · last login ' + new Date(u.last_login).toLocaleDateString('en-IN') : ' · never signed in'}</small></div>
              <div className="row2">
                {u.active && <button className="mini" data-testid={'open-' + u.id} onClick={async () => { try { const r = await adminPost({ action: 'open_portal', id: u.id }); window.open(r.path + '#as=' + btoa(unescape(encodeURIComponent(JSON.stringify(r.session)))), '_blank'); } catch (e) { window.alert(e.message); } }}>Open portal</button>}
                <button className="mini" disabled={!u.pins} title={u.pins ? '' : 'No PIN set'} onClick={() => act({ action: 'reset_pin', id: u.id })}>{u.pins ? `Reset PIN (${u.pins})` : 'No PIN'}</button>
                <button className="mini" onClick={() => window.confirm(`Make a new password for ${u.name}? The old one stops working.`) && act({ action: 'update_user', id: u.id, reset: true })}>Reset password</button>
                <button className="mini" onClick={() => act({ action: 'update_user', id: u.id, active: !u.active })}>{u.active ? 'Disable' : 'Enable'}</button>
              </div>
            </div>))}
        </div>))}
      <div className="card half">
        <h3>Add a person</h3>
        <div className="seg">{[['manager', 'Manager'], ['worker', 'Worker'], ['owner', 'Owner']].map(([k, l]) => <button key={k} className={f.role === k ? 'on' : ''} onClick={() => setF({ ...f, role: k })}>{l}</button>)}</div>
        <input placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <label className="lbl">Username<input autoCapitalize="none" placeholder="auto" value={username} onChange={(e) => { setEdited(true); setF({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '') }); }} /></label>
        <label className="lbl">Password (leave empty to make one)<input placeholder="auto" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></label>
        <button className="primary big" disabled={f.name.trim().length < 2} onClick={async () => { if (await act({ action: 'add_user', pump_id: d.pump.id, role: f.role, name: f.name, username, password: f.password })) { setF({ role: f.role, name: '', username: '', password: '' }); setEdited(false); } }}>Add and show login</button>
      </div>
    </>
  );
}

function About({ d, act }) {
  const p = d.pump;
  const save = (k) => (v) => act({ action: 'update_pump', id: p.id, [k]: v });
  return (
    <div className="card">
      <h3>Details</h3>
      <label className="lbl">Pump name<Editable value={p.name} onSave={(v) => v && save('name')(v)} /></label>
      <label className="lbl">Owner<Editable value={p.owner_name} onSave={save('owner_name')} /></label>
      <label className="lbl">Phone<Editable value={p.phone} inputMode="tel" onSave={save('phone')} /></label>
      <label className="lbl">City<Editable value={p.city} onSave={save('city')} /></label>
      <label className="lbl">Address<Editable value={p.address} onSave={save('address')} /></label>
      <div className="seg"><button className={p.active ? 'on' : ''} onClick={() => !p.active && act({ action: 'update_pump', id: p.id, active: true })}>Active</button>
        <button className={!p.active ? 'on' : ''} onClick={() => p.active && window.confirm('Disable this pump? Nobody from it can sign in until you enable it again.') && act({ action: 'update_pump', id: p.id, active: false })}>Disabled</button></div>
    </div>
  );
}
