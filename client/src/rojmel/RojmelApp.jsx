import { useCallback, useEffect, useState } from 'react';
import { rj, getSession, setSession, clearSession, NetError } from './rapi.js';
import { t, setLang, useLang, getLang } from './i18n.js';
import { LANGS } from './locales.js';
import { startAutoSync } from './queue.js';
import Wizard from './Wizard.jsx';
import Day from './Day.jsx';
import DayClose from './DayClose.jsx';
import Settings from './Settings.jsx';
import Khata from './Khata.jsx';
import Reports from './Reports.jsx';
import { useWide } from './useMedia.js';
import Icon from './Icon.jsx';
import './rojmel.css';

// /rojmel: a daily cash book (rojmel) and party ledger on a double-entry book. A separate product: own tables, own sign-in.
function Landing({ status, onSession, onNew }) {
  const [books, setBooks] = useState(null); const [pick, setPick] = useState(null); const [f, setF] = useState({ phone: '', pin: '' }); const [err, setErr] = useState('');
  useEffect(() => { if (!status.login_required) rj('bootstrap').then((x) => setBooks(x.businesses)).catch((e) => setErr(e.message)); }, [status]);
  if (!status.login_required && books && !books.length) return <Wizard today={status.today} onDone={onSession} />;
  const login = async () => { setErr(''); try { const r = await rj('login', {}, f); const b = r.businesses[0]; if (!b) return setErr('No book found'); setSession({ token: r.token, user: r.user.id, biz: b.id }); onSession(); } catch (e) { setErr(e.message); } };
  return (
    <div className="rj rj-auth"><div className="rj-card rj-authcard">
      <div className="rj-logo">₹</div><h1>{t('app')}</h1>
      {status.login_required ? <div onKeyDown={(e) => e.key === 'Enter' && login()}>
        <label>{t('phone')}<input inputMode="tel" autoComplete="username" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
        <label>{t('pin')}<input type="password" inputMode="numeric" autoComplete="current-password" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value })} /></label>
        <button className="rj-btn pri big" onClick={login}>{t('login')}</button></div>
        : !books ? <p className="rj-muted">{t('loading')}</p>
        : !pick ? <>{books.length > 1 && <p className="rj-muted">{t('pick_book')}</p>}{books.map((b) => <button key={b.id} className="rj-opt" data-testid={'book-' + b.id} onClick={() => (books.length === 1 && b.users.length === 1 ? (setSession({ biz: b.id, user: b.users[0].id }), onSession()) : setPick(b))}><b>{b.name}</b></button>)}</>
        : <><p className="rj-muted">{t('pick_who')}</p>{pick.users.map((u) => <button key={u.id} className="rj-opt" data-testid={'user-' + u.id} onClick={() => { setSession({ biz: pick.id, user: u.id }); onSession(); }}><b>{u.name}</b><small>{t(u.role)}</small></button>)}<button className="rj-link" onClick={() => setPick(null)}>{t('back')}</button></>}
      {err && <p className="rj-err">{err}</p>}
      {!status.login_required && books && books.length > 0 && <button className="rj-link" data-testid="new-book" onClick={onNew}>+ {t('new_book')}</button>}
      {status.login_required && <button className="rj-link" onClick={onNew}>+ {t('new_book')}</button>}
      {!status.login_required && <p className="rj-hint">{t('session_note')}</p>}
    </div></div>
  );
}

export default function RojmelApp() {
  useLang();
  const wide = useWide();
  const [closeDate, setCloseDate] = useState(null);
  const [status, setStatus] = useState(null); const [session, setS] = useState(getSession()); const [me, setMe] = useState(null); const [accounts, setAccounts] = useState([]); const [wizard, setWizard] = useState(false);
  const [tab, setTab] = useState('book'); const [boot, setBoot] = useState(''); const [menu, setMenu] = useState(false); const [partyId, setPartyId] = useState(null);
  useEffect(() => { document.title = 'Rojmel'; }, []);
  useEffect(() => {                                              // installable app: manifest + service worker (own scope, the pump app is untouched)
    try {
      if (!document.querySelector('link[rel=manifest][data-rojmel]')) { const l = document.createElement('link'); l.rel = 'manifest'; l.href = '/rojmel-manifest.webmanifest'; l.dataset.rojmel = '1'; document.head.appendChild(l); }
      if ('serviceWorker' in navigator) navigator.serviceWorker.register('/rojmel-sw.js', { scope: '/rojmel' }).catch(() => {});
    } catch { /* not supported */ }
  }, []);
  useEffect(() => { rj('status').then(setStatus).catch((e) => setBoot(e instanceof NetError ? 'offline' : e.message)); }, []);
  const reloadMe = useCallback(() => rj('me').then((x) => { setMe(x); try { if (!localStorage.getItem('rojmel-lang')) setLang(x.business.language); } catch { setLang(x.business.language); } setAccounts(x.accounts); }), []);
  const reloadAccounts = useCallback(() => rj('accounts').then((x) => setAccounts(x.accounts)), []);
  useEffect(() => {
    if (!session) return undefined;
    reloadMe().catch((e) => { if (e.status === 401 || e.status === 403) { clearSession(); setS(null); } else setBoot(e.message); });
    return startAutoSync();
  }, [session, reloadMe]);
  const onSession = () => { setS(getSession()); setWizard(false); setMe(null); setTab('book'); };

  if (boot && !status) return <div className="rj"><div className="rj-card" style={{ margin: 24 }}><p className="rj-err">{boot === 'offline' ? t('offline') : boot}</p></div></div>;
  if (!status) return <div className="rj"><div className="rj-card" style={{ margin: 24 }}><p className="rj-muted">{t('loading')}</p></div></div>;
  if (wizard) return <Wizard today={status.today} loginRequired={status.login_required} onDone={onSession} onCancel={() => setWizard(false)} />;
  if (!session) return <Landing status={status} onSession={onSession} onNew={() => setWizard(true)} />;
  if (!me) return <div className="rj"><div className="rj-card" style={{ margin: 24 }}><p className={boot ? 'rj-err' : 'rj-muted'}>{boot || t('loading')}</p></div></div>;

  const role = me.user.role;
  const ctx = { partyId, goParty: (id) => { setPartyId(id); setTab('khata'); }, leaveParty: () => { setPartyId(null); setTab('book'); }, goClose: (d) => { setCloseDate(d); setTab('close'); }, closeDate, session, role, me, business: me.business, accounts, booksStart: me.books_start, startPage: me.start_page || 1, quick: me.quick, quickAll: me.quick_all || me.quick, today: me.today, reloadAccounts, reloadMe };
  const om = role === 'owner' || role === 'manager';
  const tabs = [['book', 'tab_rojmel', 'book'], ...(om ? [['khata', 'tab_khata', 'khata'], ['close', 'tab_close', 'close'], ['reports', 'tab_reports', 'reports']] : []), ...(role === 'owner' ? [['set', 'tab_settings', 'set']] : [])];
  const leave = () => { clearSession(); setS(null); setMe(null); setMenu(false); };
  const initials = me.user.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const go = (k) => { if (k !== 'close') setCloseDate(null); setPartyId(null); setTab(k); };
  return (
    <div className="rj">
      <header className="rj-bar"><div className="rj-brand"><b>{me.business.name}</b><small>{me.user.name} · {t(role)}</small></div>
        {wide && tabs.length > 1 && <nav className="rj-topnav" aria-label="main">{tabs.map(([k, l]) => <button key={k} data-testid={'tab-' + k} className={tab === k ? 'on' : ''} onClick={() => go(k)}>{t(l)}</button>)}</nav>}
        <div className="rj-barr"><select aria-label={t('language')} value={getLang()} onChange={(e) => setLang(e.target.value)}>{Object.entries(LANGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <div className="rj-usermenu"><button className="rj-avatar" data-testid="user-menu" aria-label={me.user.name} aria-expanded={menu} onClick={() => setMenu(!menu)}>{initials}</button>
            {menu && <div className="rj-menu" onMouseLeave={() => setMenu(false)}><div className="who">{me.user.name} · {t(role)}</div>
              {!status.login_required && <button data-testid="switch-user" onClick={leave}><Icon n="swap" />{t('switch_user')}</button>}
              <button data-testid="sign-out" onClick={leave}><Icon n="out" />{status.login_required ? t('logout') : t('sign_out')}</button></div>}</div></div></header>
      <main className="rj-main">
        {tab === 'book' && <Day ctx={ctx} />}
        {tab === 'khata' && <Khata key={partyId || 'list'} ctx={ctx} />}
        {tab === 'close' && <DayClose key={closeDate || 'today'} ctx={ctx} />}
        {tab === 'reports' && <Reports ctx={ctx} />}
        {tab === 'set' && <Settings ctx={ctx} />}
      </main>
      {!wide && tabs.length > 1 && <nav className="rj-tabs">{tabs.map(([k, l, i]) => <button key={k} data-testid={'tab-' + k} className={tab === k ? 'on' : ''} onClick={() => go(k)}><Icon n={i} size={20} />{t(l)}</button>)}</nav>}
    </div>
  );
}
