import { useEffect, useState } from 'react';
import { adminGet, adminPost, getAdmin, setAdmin, clearAdmin } from './adminApi.js';
import { useBackStep } from '../nav.js';
import { Icon } from '../components.jsx';
import AddPump from './AddPump.jsx';
import PumpDetail from './PumpDetail.jsx';
import { CredentialSheet } from './Parts.jsx';

function AdminLogin({ onDone }) {
  const [pw, setPw] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);
  // when the server has no ADMIN_PASSWORD, signing in with nothing works: go straight in
  useEffect(() => { adminPost({ action: 'login', password: '' }).then((d) => { if (d.open) { setAdmin(d); onDone(d); } else setChecking(false); }).catch(() => setChecking(false)); }, []);
  if (checking) return <main><div className="card login"><p className="muted center">Loading…</p></div></main>;
  async function submit(e) { e.preventDefault(); setErr(''); setBusy(true); try { const d = await adminPost({ action: 'login', password: pw }); setAdmin(d); onDone(d); } catch (x) { setErr(x.message); setPw(''); } setBusy(false); }
  return (
    <main><form className="card login" onSubmit={submit}>
      <div className="brand"><Icon name="pump" size={64} /><h2>Admin portal</h2></div>
      <input type="password" autoFocus placeholder="Admin password" value={pw} onChange={(e) => setPw(e.target.value)} />
      {err && <p className="err">{err}</p>}
      <button className="primary big" disabled={!pw || busy}>{busy ? 'Checking…' : 'Sign in'}</button>
    </form></main>
  );
}

function PumpList({ onOpen, onAdd, refreshKey }) {
  const [pumps, setPumps] = useState(null); const [err, setErr] = useState('');
  useEffect(() => { adminGet().then((d) => setPumps(d.pumps)).catch((e) => setErr(e.message)); }, [refreshKey]);
  return (
    <>
      <div className="step"><h2>Petrol pumps</h2><button className="primary" onClick={onAdd}>＋ Add petrol pump</button></div>
      {err && <p className="err">{err}</p>}
      {pumps && !pumps.length && <div className="card empty"><b>⛽</b>No petrol pumps yet. Add the first one.</div>}
      {pumps?.map((p) => (
        <button key={p.id} className="card pumpcard" onClick={() => onOpen(p.id)}>
          <div className="step"><b className="pname">{p.name}</b><span className={'badge ' + (p.active ? 'ok' : 'warn')}>{p.active ? 'Active' : 'Disabled'}</span></div>
          <small className="muted">{[p.city, p.owner_name].filter(Boolean).join(' · ')}</small>
          <small>{p.machines} machine{p.machines === 1 ? '' : 's'} · {p.meters} meter{p.meters === 1 ? '' : 's'} · {p.people} {p.people === 1 ? 'person' : 'people'}</small>
        </button>))}
    </>
  );
}

export default function AdminApp() {
  const [auth, setAuth] = useState(getAdmin);
  const [view, setView] = useState({ name: 'list' });
  const [cred, setCred] = useState(null);
  const [refresh, setRefresh] = useState(0);
  useBackStep(view.name !== 'list', () => { setView({ name: 'list' }); setRefresh((n) => n + 1); });
  if (!auth) return <AdminLogin onDone={setAuth} />;
  const title = view.name === 'add' ? 'Add petrol pump' : view.name === 'pump' ? 'Petrol pump' : 'Admin portal';
  return (
    <div>
      <header className="appbar adminbar">
        {view.name !== 'list' && <button className="barback" aria-label="Back to the pump list" onClick={() => { setView({ name: 'list' }); setRefresh((n) => n + 1); }}>←</button>}
        <div className="bartitle">{title}</div>
        <button className="signbtn" onClick={() => { clearAdmin(); setAuth(null); }}>Sign out</button>
      </header>
      <main className="adminmain">
        {view.name === 'list' && <PumpList refreshKey={refresh} onAdd={() => setView({ name: 'add' })} onOpen={(id) => setView({ name: 'pump', id })} />}
        {view.name === 'add' && <AddPump onCreated={(r) => { setCred({ ...r.credentials, pump: r.pump.name, code: r.pump.code }); setView({ name: 'pump', id: r.pump.id }); }} />}
        {view.name === 'pump' && <PumpDetail key={view.id} id={view.id} onCred={(c, pump) => setCred({ ...c, pump })} onChanged={() => setRefresh((n) => n + 1)} />}
      </main>
      {cred && <CredentialSheet cred={cred} pumpName={cred.pump} onClose={() => setCred(null)} />}
    </div>
  );
}
