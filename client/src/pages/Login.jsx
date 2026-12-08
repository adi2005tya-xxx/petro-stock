import { useState } from 'react';
import { api } from '../api.js';

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('owner@pump.local');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  async function submit(e) {
    e.preventDefault();
    try {
      const d = await api('/login', { method: 'POST', body: { email, password } });
      localStorage.setItem('token', d.token);
      localStorage.setItem('user', JSON.stringify(d.user));
      onLogin(d.user);
    } catch (e) { setErr(e.message); }
  }
  return (
    <form className="card login" onSubmit={submit}>
      <h2>⛽ Petrol Pump Manager</h2>
      <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" />
      <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" />
      {err && <p className="err">{err}</p>}
      <button className="primary">Sign in</button>
    </form>
  );
}
