import { useState } from 'react';
import { api, setAuth } from '../api.js';

export default function Login({ onLogin }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setErr(''); setBusy(true);
    try { const d = await api('login', { method: 'POST', body: { pin } }); setAuth(d); onLogin(d); }
    catch (x) { setErr(x.message); setPin(''); }
    setBusy(false);
  }
  return (
    <form className="card login" onSubmit={submit}>
      <h2>⛽ Petrol Pump</h2>
      <p className="muted">Enter your PIN</p>
      <input className="pin" type="password" inputMode="numeric" autoComplete="off" autoFocus value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="••••" />
      {err && <p className="err">{err}</p>}
      <button className="primary big" disabled={!pin || busy}>{busy ? 'Checking…' : 'Sign in'}</button>
    </form>
  );
}
