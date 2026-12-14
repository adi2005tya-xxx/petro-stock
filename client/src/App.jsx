import { useEffect, useState } from 'react';
import Login from './pages/Login.jsx';
import AddDebt from './pages/AddDebt.jsx';
import Customers from './pages/Customers.jsx';
import Close from './pages/Close.jsx';
import Workers from './pages/Workers.jsx';
import { Icon } from './components.jsx';
import { getAuth } from './api.js';
import { useShift } from './rates.js';

const shortDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' });

export default function App() {
  const [auth, setAuth] = useState(getAuth);
  const [tab, setTab] = useState('add');
  const shift = useShift(tab, !!auth);

  // The bottom bar hides while you scroll down and comes back when you scroll up, reach the bottom, or the page is short.
  useEffect(() => {
    if (!auth) return undefined;
    const root = document.documentElement;
    const metrics = () => { const y = window.scrollY, h = root.scrollHeight, vh = window.innerHeight; return { y, scrollable: h > vh + 80, atBottom: y + vh >= h - 24 }; };
    const set = (hide) => root.classList.toggle('nav-hidden', hide);
    let last = window.scrollY;
    const reset = () => { const m = metrics(); set(m.scrollable && !m.atBottom); last = m.y; };
    const onScroll = () => {
      const m = metrics(), d = m.y - last;
      if (!m.scrollable || m.atBottom) set(false); else if (m.y <= 4) set(true); else if (d < -6) set(false); else if (d > 6) set(true);
      if (Math.abs(d) > 6) last = m.y;
    };
    reset();
    const ro = new ResizeObserver(() => { const m = metrics(); if (!m.scrollable) set(false); else if (m.y <= 4 && !m.atBottom) set(true); });
    ro.observe(document.body);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', reset);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', reset); ro.disconnect(); root.classList.remove('nav-hidden'); };
  }, [auth, tab]);

  if (!auth) return <Login onLogin={setAuth} />;
  const role = auth.role;
  const tabs = [['add', 'Debt', 'plus'], ...(role !== 'sales' ? [['close', 'Close shift', 'clipboard'], ['cust', 'Customers', 'users'], ['work', 'Workers', 'user']] : [])];
  return (
    <div>
      <header className="appbar">
        <div className="bartitle">{shift ? `${shortDate(shift.date)} · Shift ${shift.no}` : ' '}</div>
        <div id="bar-extra" />
      </header>
      <main>
        {tab === 'add' && <AddDebt role={role} />}
        {tab === 'close' && role !== 'sales' && <Close role={role} goTab={setTab} />}
        {tab === 'cust' && role !== 'sales' && <Customers role={role} />}
        {tab === 'work' && role !== 'sales' && <Workers role={role} />}
      </main>
      {tabs.length > 1 && <nav className="tabbar"><div className="tabbar-in">
        {tabs.map(([k, label, icon]) => <button key={k} className={'tab' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}><Icon name={icon} />{label}</button>)}
      </div></nav>}
    </div>
  );
}
