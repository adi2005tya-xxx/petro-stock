import { useEffect, useState } from 'react';
import { api, setAuth } from '../api.js';

const ROLES = [
  ['sales', 'Sales person', 'Add debt · online payments'],
  ['stock', 'Manager · stock', 'Debt · stock updates'],
  ['ledger', 'Manager · ledger', 'Record payments · customer ledger'],
];

export default function Login({ onLogin }) {
  const [pinRequired, setPinRequired] = useState(null);      // null = still checking
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { api('login').then((d) => setPinRequired(d.pinRequired)).catch((e) => { setErr(e.message); setPinRequired(false); }); }, []);

  async function go(body) {
    setErr(''); setBusy(true);
    try { const d = await api('login', { method: 'POST', body }); setAuth(d); onLogin(d); }
    catch (x) { setErr(x.message); setPin(''); }
    setBusy(false);
  }

  if (pinRequired === null) return <div className="card login"><p className="muted">Loading…</p></div>;
  if (!pinRequired) return (
    <div className="card login">
      <h2>⛽ Petrol Pump</h2>
      <p className="muted">Who is using this phone?</p>
      {ROLES.map(([r, label, sub]) => (
        <button key={r} className="chip" disabled={busy} onClick={() => go({ role: r })}>{label}<small style={{ color: '#6b7280' }}>{sub}</small></button>))}
      {err && <p className="err">{err}</p>}
    </div>
  );
  return (
    <form className="card login" onSubmit={(e) => { e.preventDefault(); go({ pin }); }}>
      <h2>⛽ Petrol Pump</h2>
      <p className="muted">Enter your PIN</p>
      <input className="pin" type="password" inputMode="numeric" autoComplete="off" autoFocus value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="••••" />
      {err && <p className="err">{err}</p>}
      <button className="primary big" disabled={!pin || busy}>{busy ? 'Checking…' : 'Sign in'}</button>
    </form>
  );
}
