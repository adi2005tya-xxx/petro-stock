import { useEffect, useState } from 'react';
import { adminGet, adminPost, getAdmin, setAdmin, clearAdmin } from './adminApi.js';
import { useBackStep } from '../nav.js';
import { useTheme, ThemeSwitch } from '../themeMode.jsx';
import { Icon } from '../components.jsx';
import Overview from './Overview.jsx';
import NewPump from './NewPump.jsx';
import PumpPage from './PumpPage.jsx';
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

// Admin console: pump list on the left, the chosen pump's work area on the right. (Only the PDF report is a spreadsheet.)
export default function AdminApp() {
  const [auth, setAuth] = useState(getAdmin);
  useTheme('admin');                                         // the same light / dark theme as the rest of the app
  const [view, setView] = useState({ name: 'home' });          // home | new | pump (+ id, tab)
  const [pumps, setPumps] = useState(null);
  const [cred, setCred] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [toast, setToast] = useState(null);
  useEffect(() => { if (auth) adminGet().then((d) => setPumps(d.pumps)).catch(() => setPumps([])); }, [auth, refresh]);
  useEffect(() => { const f = (e) => setToast(e.detail); window.addEventListener('xl-status', f); return () => window.removeEventListener('xl-status', f); }, []);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(null), toast.bad ? 6000 : 2200); return () => clearTimeout(t); }, [toast]);
  useBackStep(view.name !== 'home', () => { setView({ name: 'home' }); setRefresh((n) => n + 1); });
  if (!auth) return <AdminLogin onDone={setAuth} />;
  const cur = view.name === 'pump' && pumps ? pumps.find((p) => p.id === view.id) : null;
  const title = view.name === 'new' ? 'Add petrol pump' : view.name === 'pump' ? (cur ? cur.name : 'Petrol pump') : 'Overview';
  const openPump = (id) => setView({ name: 'pump', id, tab: 'machines' });
  return (
    <div className={'ac' + (view.name !== 'home' ? ' inner' : '')}>
      <aside className="ac-side">
        <div className="ac-brand"><Icon name="pump" size={28} /><b>Admin</b></div>
        <nav>
          <button className={'ac-nav' + (view.name === 'home' ? ' on' : '')} onClick={() => { setView({ name: 'home' }); setRefresh((n) => n + 1); }}>Overview</button>
          <div className="ac-navhead">Petrol pumps</div>
          <div className="ac-navlist">{(pumps || []).map((p) => <button key={p.id} className={'ac-nav sub' + (view.name === 'pump' && view.id === p.id ? ' on' : '') + (p.active ? '' : ' off')} onClick={() => openPump(p.id)}>{p.name}</button>)}</div>
          <button className={'ac-nav add' + (view.name === 'new' ? ' on' : '')} onClick={() => setView({ name: 'new' })}>＋ Add petrol pump</button>
        </nav>
        <div className="ac-themebox"><ThemeSwitch /></div>
        <button className="ac-nav out" onClick={() => { clearAdmin(); setAuth(null); }}>Sign out</button>
      </aside>
      <div className="ac-main">
        <header className="ac-top">
          {view.name !== 'home' && <button className="ac-back" aria-label="Back to all pumps" onClick={() => { setView({ name: 'home' }); setRefresh((n) => n + 1); }}>←</button>}
          <h1>{title}</h1>
        </header>
        <div className="ac-content">
          {view.name === 'home' && <Overview pumps={pumps} onOpen={openPump} onAdd={() => setView({ name: 'new' })} />}
          {view.name === 'new' && <NewPump onCreated={(r) => { setCred({ ...r.credentials, pump: r.pump.name, code: r.pump.code }); setRefresh((n) => n + 1); openPump(r.pump.id); }} />}
          {view.name === 'pump' && <PumpPage key={view.id} id={view.id} tab={view.tab} onTab={(tab) => setView({ ...view, tab })} onCred={(c, pump) => setCred({ ...c, pump })} onChanged={() => setRefresh((n) => n + 1)} />}
        </div>
      </div>
      {toast && <div className={'ac-toast' + (toast.bad ? ' bad' : '')} role="status">{toast.m}</div>}
      {cred && <CredentialSheet cred={cred} pumpName={cred.pump} onClose={() => setCred(null)} />}
    </div>
  );
}
