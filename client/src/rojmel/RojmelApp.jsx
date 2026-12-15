import { useCallback, useEffect, useState } from 'react';
import { rj, getAuth, setAuth, clearAuth } from './rapi.js';
import Book from './Book.jsx';
import Ledger from './Ledger.jsx';
import Report from './Report.jsx';
import './rojmel.css';

// /rojmel: a daily cash book and party ledger. A separate product: own accounts, own data, own sign-in.
function Auth({ onIn }) {
  const [mode, setMode] = useState('login'); const [f, setF] = useState({ name: '', business: '', username: '', password: '' }); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  async function go() {
    setErr(''); setBusy(true);
    try { const r = await rj(mode === 'login' ? 'login' : 'register', {}, f); setAuth({ token: r.token, name: r.name, business: r.business }); onIn(); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="rj rj-auth">
      <div className="rj-card rj-authcard" onKeyDown={(e) => e.key === 'Enter' && go()}>
        <div className="rj-logo">₹</div>
        <h1>Rojmel</h1><p className="rj-muted">Daily cash book and ledger</p>
        <div className="rj-seg sm"><button className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>Sign in</button><button className={mode === 'register' ? 'on' : ''} onClick={() => setMode('register')}>Create my book</button></div>
        {mode === 'register' && <><label>Your name<input value={f.name} onChange={(e) => set('name', e.target.value)} /></label><label>Business name (optional)<input value={f.business} onChange={(e) => set('business', e.target.value)} /></label></>}
        <label>Username<input autoCapitalize="none" autoComplete="username" value={f.username} onChange={(e) => set('username', e.target.value)} /></label>
        <label>Password<input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={f.password} onChange={(e) => set('password', e.target.value)} /></label>
        {err && <p className="rj-err">{err}</p>}
        <button className="rj-btn pri big" disabled={busy} onClick={go}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create book'}</button>
      </div>
    </div>
  );
}

function Settings({ me, reload }) {
  const [f, setF] = useState({ business: me.business || '', opening_cash: String(me.opening_cash || ''), opening_bank: String(me.opening_bank || '') });
  const [msg, setMsg] = useState('');
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  async function save() { try { await rj('settings', {}, { ...f, opening_cash: f.opening_cash || 0, opening_bank: f.opening_bank || 0 }); setMsg('Saved'); reload(); } catch (e) { setMsg(e.message); } }
  return (
    <div className="rj-card">
      <h3>Book settings</h3>
      <label>Business name<input value={f.business} onChange={(e) => set('business', e.target.value)} /></label>
      <div className="rj-two"><label>Cash in hand at the start<input inputMode="decimal" value={f.opening_cash} onChange={(e) => set('opening_cash', e.target.value.replace(/[^0-9.-]/g, ''))} /></label>
        <label>Bank balance at the start<input inputMode="decimal" value={f.opening_bank} onChange={(e) => set('opening_bank', e.target.value.replace(/[^0-9.-]/g, ''))} /></label></div>
      <p className="rj-hint">These are your starting balances. Every day's opening cash is worked out from them and the entries before it.</p>
      <div className="rj-actions"><button className="rj-btn pri" onClick={save}>Save</button></div>
      {msg && <p className={msg === 'Saved' ? 'rj-ok' : 'rj-err'}>{msg}</p>}
      <hr />
      {getAuth() && <><p className="rj-muted">Signed in as <b>{me.name}</b></p>
      <button className="rj-btn danger" onClick={() => { clearAuth(); location.reload(); }}>Sign out</button></>}
    </div>
  );
}

const TABS = [['book', 'Rojmel', '📒'], ['ledger', 'Ledger', '👥'], ['report', 'Report', '📊'], ['set', 'Settings', '⚙️']];

export default function RojmelApp() {
  const [auth, setA] = useState(getAuth());
  const [need, setNeed] = useState(null);                 // does this deployment ask for a sign-in? (switched off for now)
  const [tab, setTab] = useState('book');
  const [me, setMe] = useState(null); const [heads, setHeads] = useState([]); const [parties, setParties] = useState([]); const [today, setToday] = useState(null);
  const reloadParties = useCallback(() => rj('parties').then((x) => setParties(x.parties)).catch(() => {}), []);
  const reloadMe = useCallback(() => rj('me').then((x) => { setMe(x.me); setHeads(x.heads); }), []);
  useEffect(() => { document.title = 'Rojmel'; }, []);
  useEffect(() => { rj('status').then((x) => { setToday(x.today); setNeed(!!x.login_required); }).catch(() => setNeed(false)); }, []);
  useEffect(() => { if (need === null || (need && !auth)) return; reloadMe().catch(() => {}); reloadParties(); }, [need, auth, reloadMe, reloadParties]);
  if (need === null) return <div className="rj"><div className="rj-card" style={{ margin: 24 }}><p className="rj-muted">Loading…</p></div></div>;
  if (need && !auth) return <Auth onIn={() => setA(getAuth())} />;
  if (!me || !today) return <div className="rj"><div className="rj-card" style={{ margin: 24 }}><p className="rj-muted">Loading your book…</p></div></div>;
  const ctx = { today, heads, parties, reloadParties };
  return (
    <div className="rj">
      <header className="rj-bar"><b>{me.business || 'Rojmel'}</b><small>{getAuth() ? me.name : ''}</small></header>
      <main className="rj-main">
        {tab === 'book' && <Book ctx={ctx} />}
        {tab === 'ledger' && <Ledger ctx={ctx} />}
        {tab === 'report' && <Report ctx={ctx} />}
        {tab === 'set' && <Settings me={me} reload={reloadMe} />}
      </main>
      <nav className="rj-tabs">{TABS.map(([k, l, i]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><span aria-hidden="true">{i}</span>{l}</button>)}</nav>
    </div>
  );
}
