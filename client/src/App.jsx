import { useState } from 'react';
import Login from './pages/Login.jsx';
import AddDebt from './pages/AddDebt.jsx';
import Customers from './pages/Customers.jsx';
import Meter from './pages/Meter.jsx';
import DayEnd from './pages/DayEnd.jsx';
import { getAuth, clearAuth } from './api.js';
import { ROLE_LABEL } from './config.js';

export default function App() {
  const [auth, setAuth] = useState(getAuth);
  const [tab, setTab] = useState('add');
  if (!auth) return <Login onLogin={setAuth} />;
  const role = auth.role;
  const tabs = [['add', '➕ Debt'], ['meter', '📷 Meter'], ...(role !== 'sales' ? [['cust', '👥 Customers'], ['day', '📨 Day end']] : [])];
  return (
    <div>
      <header>
        <b>⛽ Petrol Pump</b>
        <nav>{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</nav>
        <span>{ROLE_LABEL[role]} <button onClick={() => { clearAuth(); setAuth(null); }}>Logout</button></span>
      </header>
      <main>
        {tab === 'add' && <AddDebt role={role} />}
        {tab === 'meter' && <Meter />}
        {tab === 'cust' && role !== 'sales' && <Customers role={role} />}
        {tab === 'day' && role !== 'sales' && <DayEnd />}
      </main>
    </div>
  );
}
