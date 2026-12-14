import { useState } from 'react';
import Login from './pages/Login.jsx';
import AddDebt from './pages/AddDebt.jsx';
import Customers from './pages/Customers.jsx';
import DayEnd from './pages/DayEnd.jsx';
import Meter from './pages/Meter.jsx';
import { Icon } from './components.jsx';
import { getAuth, clearAuth } from './api.js';
import { ROLE_LABEL } from './config.js';

export default function App() {
  const [auth, setAuth] = useState(getAuth);
  const [tab, setTab] = useState('add');
  if (!auth) return <Login onLogin={setAuth} />;
  const role = auth.role;
  const tabs = [['add', 'Debt', 'plus'], ['meter', 'Meter', 'camera'],
    ...(role !== 'sales' ? [['cust', 'Customers', 'users'], ['day', 'Day end', 'send']] : [])];
  return (
    <div>
      <header className="appbar">
        <div className="logo"><Icon name="pump" size={24} /> Petrol Pump</div>
        <span className="rolepill">{ROLE_LABEL[role]}</span>
        <button className="iconbtn" aria-label="Log out" onClick={() => { clearAuth(); setAuth(null); }}><Icon name="logout" size={20} /></button>
      </header>
      <main>
        {tab === 'add' && <AddDebt role={role} />}
        {tab === 'meter' && <Meter />}
        {tab === 'cust' && role !== 'sales' && <Customers role={role} />}
        {tab === 'day' && role !== 'sales' && <DayEnd />}
      </main>
      <nav className="tabbar"><div className="tabbar-in">
        {tabs.map(([k, label, icon]) => <button key={k} className={'tab' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}><Icon name={icon} />{label}</button>)}
      </div></nav>
    </div>
  );
}
