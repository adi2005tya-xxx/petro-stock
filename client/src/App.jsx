import { useState } from 'react';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Meter from './pages/Meter.jsx';
import POS from './pages/POS.jsx';
import Stock from './pages/Stock.jsx';

export default function App() {
  const [user, setUser] = useState(() => JSON.parse(localStorage.getItem('user') || 'null'));
  const [tab, setTab] = useState('meter');
  if (!user) return <Login onLogin={setUser} />;
  const isMgr = user.role !== 'attendant';
  const tabs = [['meter', '📷 Meter Scan'], ['pos', 'POS / Billing'], ...(isMgr ? [['stock', 'Fuel Stock'], ['dash', 'Dashboard']] : [])];
  return (
    <div>
      <header>
        <b>⛽ Petrol Pump Manager</b>
        <nav>{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</nav>
        <span>{user.name} ({user.role}) <button onClick={() => { localStorage.clear(); setUser(null); }}>Logout</button></span>
      </header>
      <main>
        {tab === 'meter' && <Meter />}
        {tab === 'pos' && <POS />}
        {tab === 'stock' && isMgr && <Stock />}
        {tab === 'dash' && isMgr && <Dashboard />}
      </main>
    </div>
  );
}
