import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import Login from './pages/Login.jsx';
import AddDebt from './pages/AddDebt.jsx';
const Customers = lazy(() => import('./pages/Customers.jsx'));
const Close = lazy(() => import('./pages/Close.jsx'));
const Workers = lazy(() => import('./pages/Workers.jsx'));
import OwnerHome from './owner/Home.jsx';
import { RemindersTab } from './reminders/Reminders.jsx';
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
  // a refresh keeps you on the page you were on (remembered for this tab only)
  const TABKEY = 'last-tab-v1', OK_TABS = { owner: ['home', 'rem', 'tally', 'cust', 'cash', 'att', 'link'], other: ['add', 'close', 'cust', 'cash', 'work', 'link'] };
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

  // The bottom bar hides while you scroll down and comes back when you scroll up, reach the bottom, or the page is short.
  useEffect(() => {
    if (!auth) return undefined;
    const root = document.documentElement;
    const metrics = () => { const y = window.scrollY, h = root.scrollHeight, vh = window.innerHeight; return { y, scrollable: h > vh + 80, atBottom: y + vh >= h - 24 }; };
    const set = (hide) => root.classList.toggle('nav-hidden', hide);
    let last = window.scrollY;
    const reset = () => { const m = metrics(); set(closingRef.current ? true : m.scrollable && !m.atBottom); last = m.y; };
    const onScroll = () => {
      const m = metrics(), d = m.y - last;
      if (closingRef.current) { if (d < -6) set(false); else if (d > 6 || m.y <= 4 || m.atBottom) set(true); }     // closing a shift: hidden, back only when you scroll up
      else if (!m.scrollable || m.atBottom) set(false); else if (m.y <= 4) set(true); else if (d < -6) set(false); else if (d > 6) set(true);
      if (Math.abs(d) > 6) last = m.y;
    };
    reset();
    const ro = new ResizeObserver(() => { const m = metrics(); if (closingRef.current) set(true); else if (!m.scrollable) set(false); else if (m.y <= 4 && !m.atBottom) set(true); });
    ro.observe(document.body);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', reset);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', reset); ro.disconnect(); root.classList.remove('nav-hidden'); };
  }, [auth, tab, closing]);

  if (!auth) return <Login onLogin={setAuth} />;
  const role = auth.role;
  const owner = role === 'owner';
  // Every screen has its own item (no "More"). A salesperson has no bar at all. On a narrow phone the bar scrolls sideways.
  const tabs = role === 'sales' ? [] : owner
    ? [['home', 'Today', 'pump'], ['rem', 'Reminders', 'bell'], ['tally', 'Shifts', 'clipboard'], ['cust', 'Customers', 'users'], ['cash', 'Cash count', 'wallet'], ['att', 'Attendance', 'calendar'], ['link', 'Settings', 'link']]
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
          <PhoneMenu canSettings goSettings={() => setTab('link')} />
        </div>
      </header>
      <main>
        <Suspense fallback={<div className="skel"><i className="card" /></div>}>
        {owner && tab === 'home' && <OwnerHome role={role} goTab={setTab} goTally={(id) => { setTallyId(id); setTab('tally'); }} />}
        {owner && tab === 'rem' && <RemindersTab />}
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
      {role === 'sales' && <StaffMessage />}
      {cfg.footer_text && <footer className="appfoot" style={{ color: cfg.footer_color }}>{cfg.footer_text}</footer>}
      {tabs.length > 1 && <nav className="tabbar" aria-label="Main"><div className="tabbar-in">
        {tabs.map(([k, label, icon]) => <button key={k} className={'tab t-' + k + (barOn(k) ? ' on' : '')} onClick={() => setTab(k)}><Icon name={icon} />{label}</button>)}
      </div></nav>}
    </div>
  );
}
