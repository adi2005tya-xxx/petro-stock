import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Attendance from './Attendance.jsx';

const ROLE = { salesperson: 'Salesperson', manager: 'Manager', other: 'Other' };

export default function Workers({ role }) {
  const [list, setList] = useState(null);
  const [f, setF] = useState({ name: '', phone: '', role: 'salesperson' });
  const [err, setErr] = useState('');
  const [view, setView] = useState('attendance');             // people | attendance: opens on the attendance
  const load = () => api('workers').then((d) => setList(d.workers)).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  async function add(e) { e.preventDefault(); setErr(''); try { await api('workers', { method: 'POST', body: f }); setF({ name: '', phone: '', role: 'salesperson' }); load(); } catch (x) { setErr(x.message); } }
  async function toggle(w) { try { await api('workers', { method: 'PATCH', body: { id: w.id, active: !w.active } }); load(); } catch (x) { setErr(x.message); } }
  return (
    <>
      <div className="seg" role="tablist" aria-label="Workers"><button role="tab" data-testid="workers-people" className={view === 'people' ? 'on' : ''} onClick={() => setView('people')}>Workers</button><button role="tab" data-testid="workers-attendance" className={view === 'attendance' ? 'on' : ''} onClick={() => setView('attendance')}>Attendance</button></div>
      {view === 'attendance' ? <Attendance role={role} noAdd /> : (<>
      <form className="card" onSubmit={add}>
        <h3>Add a worker</h3>
        <input required placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <div className="row"><input inputMode="tel" placeholder="Phone (optional)" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        {err && <p className="err">{err}</p>}
        <button className="primary big" disabled={f.name.trim().length < 2}>Add worker</button>
      </form>
      <div className="card">
        <h3>Workers</h3>
        {list === null && <div className="skel"><i className="card" /><i className="card" /></div>}
        {list && !list.length && <div className="empty"><b>👷</b>No workers yet. Add your salespeople so they can be chosen at shift close.</div>}
        {list?.map((w) => (
          <div key={w.id} className={'entryrow' + (w.active ? '' : ' done')}>
            <div><b>{w.name}</b><small>{ROLE[w.role]}{w.phone ? ' · ' + w.phone : ''}{w.active ? '' : ' · not working'}</small></div>
            <button className="mini" onClick={() => toggle(w)}>{w.active ? 'Remove' : 'Bring back'}</button>
          </div>))}
      </div>
      </>)}
    </>
  );
}
