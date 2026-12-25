import { useEffect, useState } from 'react';
import { adminGet, adminAct, slugOf, FUELS } from './adminApi.js';
import { Editable } from './Parts.jsx';
import { Chip, Toggle, Field, Copy, initials } from './Pieces.jsx';
import Look from './Look.jsx';
import ShiftsTab from './ShiftsTab.jsx';
import AddMachine from './AddMachine.jsx';
import MachineView from '../machine/MachineView.jsx';
import { tr } from '../i18n.js';
import { SHIFT_HOURS, shiftsPerDay, shiftNamesFor } from '../../shared/pump.js';

export const TABS = [['machines', 'Machines'], ['people', 'People'], ['look', 'Look & settings'],['shifts', 'Shifts'], ['details', 'Details']];

export default function PumpPage({ id, tab, onTab, onCred, onChanged }) {
  const [d, setD] = useState(null);
  useEffect(() => { setD(null); adminGet('?pump=' + id).then(setD).catch(() => setD(false)); }, [id]);
  async function act(body) {
    const r = await adminAct(body);
    if (r) { if (r.credentials) onCred({ ...r.credentials, code: r.pump.code }, r.pump.name); setD(r); onChanged?.(); }
    return r;
  }
  if (d === false) return <p className="ac-err">Could not load this pump.</p>;
  if (!d) return <p className="ac-muted">Loading…</p>;
  const p = d.pump, meters = d.machines.reduce((a, m) => a + m.meters.length, 0);
  return (
    <>
      <section className="ac-card hero">
        <div className="ac-row between wrap"><div><h2>{p.name}</h2><p className="ac-muted">{[p.city, p.phone].filter(Boolean).join(' · ') || 'No city or phone yet'}</p></div>
          <span className={'ac-pill ' + (p.active ? 'ok' : 'off')}>{p.active ? 'Active' : 'Disabled'}</span></div>
        <div className="ac-row between wrap"><div className="ac-facts"><span><b>{d.machines.length}</b> machines</span><span><b>{meters}</b> meters</span><span><b>{d.tanks.length}</b> tanks</span><span><b>{d.users.length}</b> people</span></div>
          <div className="ac-row"><code>{location.origin}/{p.code}</code><Copy text={`${location.origin}/${p.code}`} /></div></div>
      </section>
      <nav className="ac-tabs" aria-label="Pump sections">{TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => onTab(k)}>{l}</button>)}</nav>
      {tab === 'machines' && <Machines d={d} act={act} />}
      {tab === 'people' && <People d={d} act={act} />}
      {tab === 'look' && <Look d={d} act={act} />}
      {tab === 'shifts' && <ShiftsTab />}
      {tab === 'details' && <Details d={d} act={act} />}
    </>
  );
}

// How long one shift is. The app works out the shifts of the day from it (6 h = 4, 8 h = 3, 12 h = 2, 24 h = 1).
function ShiftLength({ d, act }) {
  const cur = d.pump.settings.shift_hours || 12, [busy, setBusy] = useState(false);
  const n = shiftsPerDay(cur), names = shiftNamesFor(n).join(', ');
  const pick = async (h) => { if (h === cur || busy) return; setBusy(true); await act({ action: 'save_settings', id: d.pump.id, settings: { ...d.pump.settings, shift_hours: h } }); setBusy(false); };
  return (
    <section className="ac-card">
      <h3>{tr('shift.title')}</h3><small className="ac-muted">{tr('shift.hint')}</small>
      <div className="ac-seg" role="group" aria-label={tr('shift.title')}>{SHIFT_HOURS.map((h) => <button key={h} type="button" disabled={busy} className={cur === h ? 'on' : ''} onClick={() => pick(h)}>{tr('shift.hours', { n: h })}</button>)}</div>
      <small className="ac-muted">{tr(n === 1 ? 'shift.one' : 'shift.result', { n, names })}</small>
    </section>);
}

function Machines({ d, act }) {
  const [adding, setAdding] = useState(false);
  const [mt, setMt] = useState({});
  const [tk, setTk] = useState({ name: '', fuel: 'Petrol', capacity_litres: '' });
  const fuelSel = (v, on) => <select value={v} onChange={(e) => on(e.target.value)}>{FUELS.map((x) => <option key={x}>{x}</option>)}</select>;
  if (adding) return <AddMachine d={d} act={act} onClose={() => setAdding(false)} />;
  return (
    <>
      <ShiftLength d={d} act={act} />
      <div className="ac-row between wrap"><span className="ac-muted">{tr('mach.effective')}</span><button className="ac-btn primary" onClick={() => setAdding(true)}>{tr('mach.add')}</button></div>
      <div className="ac-grid2">
        {d.machines.map((m) => {
          const f = mt[m.id] || { name: '', fuel: 'Petrol' };
          return (
            <section key={m.id} className="ac-card">
              <div className="ac-row between"><Editable className="ac-mname" value={m.name} onSave={(v) => v && act({ action: 'rename_machine', id: m.id, name: v })} />
                <button className="ac-btn ghost sm danger" onClick={() => window.confirm(`Delete ${m.name} and its meters?`) && act({ action: 'delete_machine', id: m.id })}>Delete</button></div>
              {m.nozzles && m.nozzles.length > 0 && <MachineView name={m.name} brand={m.brand} size="compact" nozzles={m.nozzles.map((n) => ({ key: String(n.id), side: n.side, slot: n.slot, fuel: (d.products.find((p) => p.id === n.product_id) || {}).base_type || 'Other', product: (d.products.find((p) => p.id === n.product_id) || {}).name || '', master: n.has_own_meter ? null : n.master_slot }))} />}
              {m.nozzles && m.nozzles.some((n) => n.has_own_meter) && <div className="ac-tags"><h4>{tr('mach.edit')}</h4><p className="ac-muted">{tr('mach.tagsHint')}</p>
                <div className="ac-editcols"><span /><span>{tr('mach.colName')}</span><span>{tr('mach.tags')}</span><span>{tr('mach.colOpen')}</span></div>
                {m.nozzles.filter((n) => n.has_own_meter).map((n) => <div key={n.id} className="ac-editrow"><Chip fuel={(d.products.find((p) => p.id === n.product_id) || {}).base_type || 'Other'} /><Editable value={n.name} onSave={(v) => v && act({ action: 'update_nozzle', id: n.id, name: v })} /><Editable value={n.meter_tag || ''} placeholder="2N" onSave={(v) => act({ action: 'set_nozzle_tag', id: n.id, tag: v })} /><Editable type="number" inputMode="decimal" value={n.opening_reading ?? ''} placeholder="0" onSave={(v) => act({ action: 'update_nozzle', id: n.id, opening_reading: v })} /></div>)}</div>}
              {m.nozzles && m.nozzles.length > 0 && <button className="ac-btn ghost sm" onClick={() => act({ action: 'copy_machine', id: m.id })}>{tr('mach.copy')}</button>}
              {m.meters.map((t) => (
                <div key={t.id} className="ac-meterrow">
                  <Chip fuel={t.fuel} />
                  <Editable value={t.name} onSave={(v) => v && act({ action: 'update_meter', id: t.id, name: v })} />
                  <select aria-label="Tank" value={t.tank_id || ''} onChange={(e) => act({ action: 'update_meter', id: t.id, tank_id: e.target.value || null })}><option value="">No tank</option>{d.tanks.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select>
                  <button className="ac-x" aria-label={`Delete ${t.name}`} onClick={() => act({ action: 'delete_meter', id: t.id })}>✕</button>
                </div>))}
              <div className="ac-meterrow add">
                <input placeholder="New meter name" value={f.name} onChange={(e) => setMt({ ...mt, [m.id]: { ...f, name: e.target.value } })} />
                {fuelSel(f.fuel, (v) => setMt({ ...mt, [m.id]: { ...f, fuel: v } }))}
                <button className="ac-btn primary sm" disabled={!f.name.trim()} onClick={async () => { if (await act({ action: 'add_meter', machine_id: m.id, name: f.name, fuel: f.fuel })) setMt({ ...mt, [m.id]: { name: '', fuel: f.fuel } }); }}>Add</button>
              </div>
            </section>);
        })}
      </div>
      <section className="ac-card">
        <h3>Tanks</h3>
        {d.tanks.map((t) => (
          <div key={t.id} className="ac-tankrow">
            <Editable value={t.name} onSave={(v) => v && act({ action: 'update_tank', id: t.id, name: v })} />
            {fuelSel(t.fuel, (v) => act({ action: 'update_tank', id: t.id, fuel: v }))}
            <Editable type="number" inputMode="decimal" value={t.capacity_litres ?? ''} placeholder="Litres" onSave={(v) => act({ action: 'update_tank', id: t.id, capacity_litres: v === '' ? null : v })} />
            <button className="ac-x" aria-label={`Delete ${t.name}`} onClick={() => act({ action: 'delete_tank', id: t.id })}>✕</button>
          </div>))}
        <div className="ac-tankrow add">
          <input placeholder="New tank name" value={tk.name} onChange={(e) => setTk({ ...tk, name: e.target.value })} />
          {fuelSel(tk.fuel, (v) => setTk({ ...tk, fuel: v }))}
          <input type="number" inputMode="decimal" placeholder="Litres" value={tk.capacity_litres} onChange={(e) => setTk({ ...tk, capacity_litres: e.target.value })} />
          <button className="ac-btn primary sm" disabled={!tk.name.trim()} onClick={async () => { if (await act({ action: 'add_tank', pump_id: d.pump.id, ...tk })) setTk({ name: '', fuel: tk.fuel, capacity_litres: '' }); }}>Add</button>
        </div>
      </section>
    </>
  );
}

const KIND = { owner: ['Owner', 'Sees the dashboard and counts the cash'], manager: ['Managers', 'Close shifts, manage credit'], worker: ['Workers', 'Add credit sales and payments'] };
function People({ d, act }) {
  const [f, setF] = useState({ role: 'manager', name: '', username: '', password: '' });
  const [edited, setEdited] = useState(false);
  const suggested = f.name.trim() ? `${d.pump.code}.${slugOf(f.name.trim().split(' ')[0])}` : '';
  const username = edited ? f.username : suggested;
  return (
    <div className="ac-two wide-right">
      <div className="ac-col">
        {Object.entries(KIND).map(([k, [title, sub]]) => (
          <section key={k} className="ac-card">
            <div className="ac-row between"><h3>{title}</h3><small className="ac-muted">{sub}</small></div>
            {!d.users.some((u) => u.role === k) && <p className="ac-muted">None yet</p>}
            {d.users.filter((u) => u.role === k).map((u) => (
              <div key={u.id} className={'ac-person' + (u.active ? '' : ' off')}>
                <span className="ac-avatar">{initials(u.name)}</span>
                <div className="who"><Editable value={u.name} onSave={(v) => v && act({ action: 'update_user', id: u.id, name: v })} />
                  <small><code>{u.username}</code> · {u.last_login ? 'last login ' + new Date(u.last_login).toLocaleDateString('en-IN') : 'never signed in'}</small></div>
                <button className="ac-btn ghost sm" onClick={() => window.confirm(`Make a new password for ${u.name}? The old one stops working.`) && act({ action: 'update_user', id: u.id, reset: true })}>Reset password</button>
                <Toggle on={u.active} label={`${u.name} active`} onChange={(v) => act({ action: 'update_user', id: u.id, active: v })} />
              </div>))}
          </section>))}
      </div>
      <section className="ac-card sticky">
        <h3>Add a person</h3>
        <div className="ac-seg">{[['manager', 'Manager'], ['worker', 'Worker'], ['owner', 'Owner']].map(([k, l]) => <button key={k} type="button" className={f.role === k ? 'on' : ''} onClick={() => setF({ ...f, role: k })}>{l}</button>)}</div>
        <Field label="Name"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Username"><input autoCapitalize="none" placeholder="auto" value={username} onChange={(e) => { setEdited(true); setF({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '') }); }} /></Field>
        <Field label="Password" hint="Leave empty to make one (6 digits for workers)"><input placeholder="auto" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        <button className="ac-btn primary lg" disabled={f.name.trim().length < 2} onClick={async () => { if (await act({ action: 'add_user', pump_id: d.pump.id, role: f.role, name: f.name, username, password: f.password })) { setF({ role: f.role, name: '', username: '', password: '' }); setEdited(false); } }}>Add and show login</button>
      </section>
    </div>
  );
}

function Details({ d, act }) {
  const p = d.pump, save = (k) => (v) => act({ action: 'update_pump', id: p.id, [k]: v });
  return (
    <section className="ac-card narrow">
      <h3>Pump details</h3>
      <Field label="Pump name"><Editable value={p.name} onSave={(v) => v && save('name')(v)} /></Field>
      <Field label="Owner name"><Editable value={p.owner_name} onSave={save('owner_name')} /></Field>
      <div className="ac-pair"><Field label="Phone"><Editable value={p.phone} inputMode="tel" onSave={save('phone')} /></Field><Field label="City"><Editable value={p.city} onSave={save('city')} /></Field></div>
      <Field label="Address"><Editable value={p.address} onSave={save('address')} /></Field>
      <Field label="Status" hint="A disabled pump’s people cannot sign in."><div className="ac-seg"><button className={p.active ? 'on' : ''} onClick={() => !p.active && act({ action: 'update_pump', id: p.id, active: true })}>Active</button>
        <button className={!p.active ? 'on' : ''} onClick={() => p.active && window.confirm('Disable this pump? Nobody from it can sign in until you enable it again.') && act({ action: 'update_pump', id: p.id, active: false })}>Disabled</button></div></Field>
    </section>
  );
}
