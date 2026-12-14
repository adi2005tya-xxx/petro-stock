import { useState } from 'react';
import Login from './pages/Login.jsx';
import AddDebt from './pages/AddDebt.jsx';
import Customers from './pages/Customers.jsx';
import Close from './pages/Close.jsx';
import Workers from './pages/Workers.jsx';
import { Icon } from './components.jsx';
import { getAuth, clearAuth } from './api.js';
import { ROLE_LABEL } from './config.js';

export default function App() {
  const [auth, setAuth] = useState(getAuth);
  const [tab, setTab] = useState('add');
  if (!auth) return <Login onLogin={setAuth} />;
  const role = auth.role;
  const tabs = [['add', 'Debt', 'plus'], ...(role !== 'sales' ? [['close', 'Close shift', 'clipboard'], ['cust', 'Customers', 'users'], ['work', 'Workers', 'user']] : [])];
  return (
    <div>
      <header className="appbar">
        <div className="logo"><Icon name="pump" size={24} /> Petrol Pump</div>
        <span className="rolepill">{ROLE_LABEL[role]}</span>
        <button className="iconbtn" aria-label="Log out" onClick={() => { clearAuth(); setAuth(null); }}><Icon name="logout" size={20} /></button>
      </header>
      <main>
        {tab === 'add' && <AddDebt role={role} />}
        {tab === 'close' && role !== 'sales' && <Close role={role} />}
        {tab === 'cust' && role !== 'sales' && <Customers role={role} />}
        {tab === 'work' && role !== 'sales' && <Workers />}
      </main>
      {tabs.length > 1 && <nav className="tabbar"><div className="tabbar-in">
        {tabs.map(([k, label, icon]) => <button key={k} className={'tab' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}><Icon name={icon} />{label}</button>)}
      </div></nav>}
    </div>
  );
}
