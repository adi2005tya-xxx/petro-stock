import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useLock, PinLock, markActive } from './pinLock.jsx';
import { SyncBadge, TabPill } from './touch/Motion.jsx';
import { setLockGate } from './api.js';
import { tr } from './i18n.js';
import { useOwnerBadges } from './ownerBadges.js';
import Login from './pages/Login.jsx';
import AddDebt from './pages/AddDebt.jsx';
const Customers = lazy(() => import('./pages/Customers.jsx'));
const Close = lazy(() => import('./pages/Close.jsx'));
const Workers = lazy(() => import('./pages/Workers.jsx'));
import OwnerHome from './owner/Home.jsx';
import { RemindersTab } from './reminders/Reminders.jsx';
const DailySales = lazy(() => import('./owner/DailySales.jsx'));
const Tally = lazy(() => import('./owner/Tally.jsx'));
const History = lazy(() => import('./owner/History.jsx'));
const SettingsPage = lazy(() => import('./pages/SettingsPage.jsx'));
const CashCount = lazy(() => import('./pages/CashCount.jsx'));
const Attendance = lazy(() => import('./pages/Attendance.jsx'));
import { Icon, BrandMark } from './components.jsx';
import { getAuth } from './api.js';
import { useTheme } from './themeMode.jsx';
import { useShift } from './rates.js';
import { Toaster } from './ui.jsx';
import { ThemeSwitch, useComfort } from './themeMode.jsx';
import StaffMessage from './StaffMessage.jsx';
import { clearAuth } from './api.js';
import { useSettings, useLoadSettings, pumpName } from './settings.js';
import { PUMP_TYPES, FONTS, leftLogo } from '../shared/brand.js';

// once the first screen is up, fetch the other pages' code quietly so moving between them is instant
const warm = () => { for (const f of [() => import('./pages/Close.jsx'), () => import('./pages/Customers.jsx'), () => import('./owner/Tally.jsx'), () => import('./pages/CashCount.jsx')]) f().catch(() => {}); };

const shortDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' });

// Phone only: a menu at the top right with Settings, the light/dark mode and Sign out
function PhoneMenu({ canSettings, goSettings }) {
  const [open, setOpen] = useState(false); const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const f = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', f); return () => document.removeEventListener('pointerdown', f);
  }, [open]);
  return (
    <div className="phonemenu" ref={box}>
      <button type="button" className="iconbtn" data-testid="phone-menu" aria-label="Settings" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="settings" size={22} /></button>
      {open && (
        <div className="phonemenu-pop" role="menu">
          {canSettings && <button type="button" role="menuitem" data-testid="menu-settings" onClick={() => { setOpen(false); goSettings(); }}>Settings</button>}
          <div className="phonemenu-mode"><small>Mode</small><ThemeSwitch /></div>
          <button type="button" role="menuitem" data-testid="menu-signout" onClick={() => { clearAuth(); location.reload(); }}>Sign out</button>
        </div>)}
    </div>
  );
}

export default function App() {
  const [auth, setAuth] = useState(getAuth);
  const [locked, setLockedTo] = useLock(auth);
  setLockGate(locked);                                                  // locked: no request leaves the app, so nothing private is loaded
  const bootLocked = useRef(null); if (bootLocked.current === null) bootLocked.current = locked; if (!locked) bootLocked.current = false;       // the page opened already locked: show only the lock screen until the PIN
  // a refresh keeps you on the page you were on (remembered for this tab only)
  const TABKEY = 'last-tab-v1', OK_TABS = { owner: ['home', 'rem', 'dsr', 'tally', 'cust', 'cash', 'att', 'link'], other: ['add', 'close', 'cust', 'cash', 'work', 'link'] };
  const [tab, setTabRaw] = useState(() => {
    const a = getAuth(), first = a?.role === 'owner' ? 'home' : 'add';
    try { const v = JSON.parse(sessionStorage.getItem(TABKEY)); if (v && v.who === (a && (a.name || a.role)) && (a?.role === 'owner' ? OK_TABS.owner : a?.role === 'sales' ? ['add', 'att'] : OK_TABS.other).includes(v.tab)) return v.tab; } catch { /* ignore */ }
    return first;
  });
  const setTab = (t) => { setTabRaw(t); try { const a = getAuth(); sessionStorage.setItem(TABKEY, JSON.stringify({ who: a && (a.name || a.role), tab: t })); } catch { /* ignore */ } };
  const [tallyId, setTallyId] = useState(null);
  useTheme(auth && (auth.name || auth.role)); useComfort(auth && (auth.name || auth.role));              // applies the saved or system theme; the switch itself is in Settings
  useEffect(() => { if (auth?.role === 'owner' && tab === 'add') setTab('home'); }, [auth, tab]);
  useEffect(() => { if (!auth) return undefined; const t = setTimeout(warm, 1500); return () => clearTimeout(t); }, [!!auth]);      // eslint-disable-line react-hooks/exhaustive-deps
  const shift = useShift(tab, !!auth);
  const cfg = useSettings();
  useLoadSettings(!!auth, auth && auth.role === 'sales' ? 60000 : 0);
  const [closing, setClosing] = useState(false);          // the date / shift bar only shows while a shift is being closed
  useEffect(() => { const f = (e) => setClosing(!!e.detail); window.addEventListener('closing', f); return () => window.removeEventListener('closing', f); }, []);
  useEffect(() => { if (tab !== 'close') setClosing(false); }, [tab]);
  const closingRef = useRef(false); closingRef.current = closing;
  const type = PUMP_TYPES[cfg.type] || PUMP_TYPES.OTHER;

  // The bottom bar is always there, except while a shift is being closed.
  useEffect(() => {
    if (!auth) return undefined;
    const root = document.documentElement;
    root.classList.toggle('nav-hidden', !!closing);
    return () => root.classList.remove('nav-hidden');
  }, [auth, tab, closing]);

  const badges = useOwnerBadges(!!auth && auth.role === 'owner' && !locked, tab);
  if (!auth) return <Login onLogin={(d) => { markActive(); setAuth(d); }} />;
  if (locked && bootLocked.current) return <PinLock auth={auth} onUnlock={(d, target) => { if (d) setAuth(d); setLockedTo(false); if (target) setTab(target); }} onSignOut={() => { clearAuth(); setAuth(null); setLockedTo(false); }} />;
  const role = auth.role;
  const owner = role === 'owner';
  // Every screen has its own item (no "More"). A salesperson has no bar at all. On a narrow phone the bar scrolls sideways.
  const tabs = role === 'sales' ? [] : owner
    ? [['home', 'Today', 'pump'], ['tally', 'Shifts', 'clipboard'], ['dsr', 'Daily Sales', 'clipboard'], ['cust', 'Customers', 'users'], ['cash', 'Cash count', 'wallet'], ['att', 'Attendance', 'calendar'], ['rem', 'Reminders', 'bell'], ['link', 'Settings', 'link']]
    : [['add', 'Credit', 'plus'], ['close', 'Close shift', 'send'], ['cash', 'Cash count', 'wallet'], ['cust', 'Customers', 'users'], ['work', 'Workers', 'user'], ['link', 'Settings', 'link']];
  const barOn = (k) => tab === k;
  return (
    <div className={owner ? 'ownerview' : undefined}>
      <header className={'appbar' + (owner ? ' ownerbar' : '') + (closing ? ' closing' : ' branded')}>
        <div className="barclose"><div className="bartitle">{shift ? `${shortDate(shift.date)} · Shift ${shift.no}` : ' '}</div><div id="bar-extra" /></div>
        <div className="barbrand">
          <BrandMark logo={leftLogo(cfg)} text={type.short} side="l" />
          <div className="barname" style={{ fontFamily: FONTS[cfg.heading_font].css }}>{cfg.heading || pumpName() || 'Petrol Pump'}</div>
          <span className="brandright"><BrandMark logo={cfg.logo_right} text="" side="r" /></span>
          {auth.kind && !auth.viaAdmin && <button type="button" className="iconbtn locknow" data-testid="lock-now" aria-label={tr('lock.now')} title={tr('lock.now')} onClick={() => setLockedTo(true)}>🔒</button>}
          <PhoneMenu canSettings goSettings={() => setTab('link')} />
        </div>
      </header>
      <main>
        <Suspense fallback={<div className="skel"><i className="card" /></div>}>
        {owner && tab === 'home' && <OwnerHome role={role} goTab={setTab} goTally={(id) => { setTallyId(id); setTab('tally'); }} />}
        {owner && tab === 'rem' && <RemindersTab />}
        {owner && tab === 'dsr' && <DailySales goTally={(id) => { setTallyId(id); setTab('tally'); }} />}
        {owner && tab === 'tally' && <Tally key={tallyId || 'list'} initialId={tallyId} goEdit={() => setTab('edit')} goClose={() => setTab('close')} />}
        {owner && tab === 'close' && <Close role="ledger" goTab={setTab} />}
        {role !== 'sales' && tab === 'cash' && <CashCount role={role} />}
        {owner && tab === 'edit' && <Close role="ledger" goTab={setTab} autoContinue backTab="tally" />}
        {owner && tab === 'hist' && <History />}
        {tab === 'link' && <SettingsPage role={role} />}
        {tab === 'att' && role === 'sales' && <button className="ghost" onClick={() => setTab('link')}>← Back to settings</button>}
        {tab === 'att' && <Attendance role={role} />}
        {owner && tab === 'cust' && <Customers role={role} />}
        {!owner && tab === 'add' && <AddDebt role={role} goClose={role !== 'sales' ? () => setTab('close') : undefined} />}
        {!owner && tab === 'close' && role !== 'sales' && <Close role={role} goTab={setTab} />}
        {!owner && tab === 'cust' && role !== 'sales' && <Customers role={role} />}
        {!owner && tab === 'work' && role !== 'sales' && <Workers role={role} />}
        </Suspense>
      </main>
      <Toaster />
      <SyncBadge />
      {locked && <PinLock auth={auth} onUnlock={(d, target) => { if (d) setAuth(d); setLockedTo(false); if (target) setTab(target); }} onSignOut={() => { clearAuth(); setAuth(null); setLockedTo(false); }} />}
      {role === 'sales' && <StaffMessage />}
      {cfg.footer_text && <footer className="appfoot" style={{ color: cfg.footer_color }}>{cfg.footer_text}</footer>}
      {tabs.length > 1 && <nav className="tabbar" aria-label="Main"><div className="tabbar-in"><TabPill on={tab} />
        {tabs.map(([k, label, icon]) => <button key={k} className={'tab t-' + k + (barOn(k) ? ' on' : '')} onClick={() => setTab(k)}><Icon name={icon} />{label}{((k === 'tally' && badges.tally) || (k === 'cash' && badges.cash)) ? <i className="tabdot" data-testid={'badge-' + k} aria-label={(k === 'tally' ? badges.tally : badges.cash) + ' new'}>{Math.min(9, k === 'tally' ? badges.tally : badges.cash)}</i> : null}</button>)}
      </div></nav>}
    </div>
  );
}
