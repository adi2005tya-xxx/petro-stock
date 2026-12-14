import { useEffect, useState } from 'react';
import { adminGet, adminPost, getAdmin, setAdmin, clearAdmin } from './adminApi.js';
import { useBackStep } from '../nav.js';
import { Icon } from '../components.jsx';
import Pumps from './Pumps.jsx';
import NewPump from './NewPump.jsx';
import PumpSheets from './PumpSheets.jsx';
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

const TABS = [['machines', 'Machines'], ['people', 'People'], ['settings', 'Settings'], ['report', 'PDF report'], ['details', 'Details']];

// The admin portal is a workbook: sheet tabs along the bottom, one grid per sheet, a status bar under it.
export default function AdminApp() {
  const [auth, setAuth] = useState(getAdmin);
  const [view, setView] = useState({ sheet: 'pumps' });       // pumps | new | machines | people | settings | details (+ id)
  const [name, setName] = useState('');
  const [cred, setCred] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [status, setStatus] = useState({ m: 'Ready', bad: false });
  useEffect(() => { const f = (e) => setStatus(e.detail); window.addEventListener('xl-status', f); return () => window.removeEventListener('xl-status', f); }, []);
  useBackStep(view.sheet !== 'pumps', () => { setView({ sheet: 'pumps' }); setRefresh((n) => n + 1); });
  const go = (v) => { setView(v); setStatus({ m: 'Ready', bad: false }); };
  const openPump = (id) => { adminGet('?pump=' + id).then((d) => setName(d.pump.name)).catch(() => {}); go({ sheet: 'machines', id }); };
  if (!auth) return <AdminLogin onDone={setAuth} />;
  const inPump = view.id && !['pumps', 'new'].includes(view.sheet);
  return (
    <div className="xlapp">
      <header className="xlbar">
        <b>Admin workbook</b><span className="xlcrumb">{view.sheet === 'pumps' ? 'Petrol pumps' : view.sheet === 'new' ? 'New petrol pump' : name}</span>
        <span className="sp" /><button className="xb" onClick={() => { clearAdmin(); setAuth(null); }}>Sign out</button>
      </header>
      <main className="xlbody">
        {view.sheet === 'pumps' && <Pumps refreshKey={refresh} onOpen={openPump} onAdd={() => go({ sheet: 'new' })} onChanged={() => setRefresh((n) => n + 1)} />}
        {view.sheet === 'new' && <NewPump onCreated={(r) => { setCred({ ...r.credentials, pump: r.pump.name, code: r.pump.code }); setName(r.pump.name); setRefresh((n) => n + 1); go({ sheet: 'machines', id: r.pump.id }); }} />}
        {inPump && <PumpSheets key={view.id + view.sheet} id={view.id} sheet={view.sheet} onCred={(c, pump) => setCred({ ...c, pump })} onChanged={() => setRefresh((n) => n + 1)} />}
      </main>
      <footer className="xlfoot">
        <nav className="xltabs" aria-label="Sheets">
          <button className={view.sheet === 'pumps' ? 'on' : ''} onClick={() => go({ sheet: 'pumps' })}>Pumps</button>
          {inPump && TABS.map(([k, l]) => <button key={k} className={view.sheet === k ? 'on' : ''} onClick={() => go({ sheet: k, id: view.id })}>{l}</button>)}
          <button className={'plus' + (view.sheet === 'new' ? ' on' : '')} onClick={() => go({ sheet: 'new' })} aria-label="New pump">＋</button>
        </nav>
        <div className={'xlstatus' + (status.bad ? ' bad' : '')} role="status">{status.m}</div>
      </footer>
      {cred && <CredentialSheet cred={cred} pumpName={cred.pump} onClose={() => setCred(null)} />}
    </div>
  );
}
