import { useEffect, useRef, useState } from 'react';
import Login from './pages/Login.jsx';
import AddDebt from './pages/AddDebt.jsx';
import Customers from './pages/Customers.jsx';
import Close from './pages/Close.jsx';
import Workers from './pages/Workers.jsx';
import OwnerHome from './owner/Home.jsx';
import Tally from './owner/Tally.jsx';
import History from './owner/History.jsx';
import ConnectRojmel from './owner/ConnectRojmel.jsx';
import CashCount from './pages/CashCount.jsx';
import Attendance from './pages/Attendance.jsx';
import { Icon, BrandMark } from './components.jsx';
import { getAuth } from './api.js';
import { useShift } from './rates.js';
import { SignOut } from './components.jsx';
import { Toaster } from './ui.jsx';
import { useSettings, useLoadSettings, pumpName } from './settings.js';
import { PUMP_TYPES, FONTS, leftLogo } from '../shared/brand.js';

const shortDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' });

export default function App() {
  const [auth, setAuth] = useState(getAuth);
  const [tab, setTab] = useState(() => (getAuth()?.role === 'owner' ? 'home' : 'add'));
  const [tallyId, setTallyId] = useState(null);
  useEffect(() => { if (auth?.role === 'owner' && tab === 'add') setTab('home'); }, [auth, tab]);
  const shift = useShift(tab, !!auth);
  const cfg = useSettings();
  useLoadSettings(!!auth);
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
  // Bottom bar: at most 4 items, each with an icon and a word. Rarely used screens live under "More". A salesperson has no bar at all.
  const tabs = role === 'sales' ? [] : owner ? [['home', 'Today', 'pump'], ['tally', 'Shifts', 'clipboard'], ['cust', 'Customers', 'users'], ['more', 'More', 'more']] : [['add', 'Credit', 'plus'], ['close', 'Close shift', 'send'], ['cust', 'Customers', 'users'], ['more', 'More', 'more']];
  const MORE = owner ? [['close', 'Close shift', 'send'], ['cash', 'Cash count', 'wallet'], ['hist', 'History', 'history'], ['att', 'Attendance', 'calendar'], ['link', 'Settings', 'link']] : [['cash', 'Cash count', 'wallet'], ['work', 'Workers', 'user'], ['att', 'Attendance', 'calendar']];
  const inMore = MORE.some(([k]) => k === tab);
  const barOn = (k) => (k === 'more' ? tab === 'more' || inMore : tab === k);
  return (
    <div className={owner ? 'ownerview' : undefined}>
      <header className={'appbar' + (owner ? ' ownerbar' : '') + (closing ? ' closing' : ' branded')}>
        <div className="barclose"><div className="bartitle">{shift ? `${shortDate(shift.date)} · Shift ${shift.no}` : ' '}</div><div id="bar-extra" /></div>
        <div className="barbrand">
          <BrandMark logo={leftLogo(cfg)} text={type.short} side="l" />
          <div className="barname" style={{ color: cfg.heading_color, fontFamily: FONTS[cfg.heading_font].css }}>{cfg.heading || pumpName() || 'Petrol Pump'}</div>
          <BrandMark logo={cfg.logo_right} text="" side="r" />
        </div>
      </header>
      <main>
        {owner && tab === 'home' && <OwnerHome role={role} goTally={(id) => { setTallyId(id); setTab('tally'); }} />}
        {owner && tab === 'tally' && <Tally key={tallyId || 'list'} initialId={tallyId} goEdit={() => setTab('edit')} />}
        {owner && tab === 'close' && <Close role="ledger" goTab={setTab} />}
        {tab === 'more' && role !== 'sales' && (
          <div className="morelist" data-testid="more-page">
            <h3 style={{ margin: 0 }}>More</h3>
            {MORE.map(([k, label, icon]) => <button key={k} data-testid={'more-' + k} onClick={() => setTab(k)}><Icon name={icon} />{label}</button>)}
            <SignOut role={role} />
          </div>)}
        {role !== 'sales' && tab === 'cash' && <CashCount role={role} />}
        {owner && tab === 'edit' && <Close role="ledger" goTab={setTab} autoContinue backTab="tally" />}
        {owner && tab === 'hist' && <History />}
        {owner && tab === 'link' && <ConnectRojmel />}
        {tab === 'att' && role === 'sales' && <button className="ghost" onClick={() => setTab('add')}>← Back to credit</button>}
        {tab === 'att' && <Attendance role={role} />}
        {owner && tab === 'cust' && <Customers role={role} />}
        {!owner && tab === 'add' && <AddDebt role={role} goAttendance={role === 'sales' ? () => setTab('att') : undefined} goClose={role !== 'sales' ? () => setTab('close') : undefined} />}
        {!owner && tab === 'close' && role !== 'sales' && <Close role={role} goTab={setTab} />}
        {!owner && tab === 'cust' && role !== 'sales' && <Customers role={role} />}
        {!owner && tab === 'work' && role !== 'sales' && <Workers role={role} />}
      </main>
      <Toaster />
      {cfg.footer_text && <footer className="appfoot" style={{ color: cfg.footer_color }}>{cfg.footer_text}</footer>}
      {tabs.length > 1 && <nav className="tabbar" aria-label="Main"><div className="tabbar-in">
        {tabs.map(([k, label, icon]) => <button key={k} className={'tab' + (barOn(k) ? ' on' : '')} onClick={() => setTab(k)}><Icon name={icon} />{label}</button>)}
      </div></nav>}
    </div>
  );
}
