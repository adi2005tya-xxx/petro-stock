import { useEffect, useState } from 'react';
import { api, setAuth } from '../api.js';
import { Icon, BrandMark } from '../components.jsx';
import { applySettings } from '../settings.js';
import { leftLogo, PUMP_TYPES } from '../../shared/brand.js';
import PinPad from '../touch/PinPad.jsx';
import { rememberPin, markActive } from '../pinLock.jsx';
import { tr } from '../i18n.js';

// a 4-digit PIN for this phone: the person signs in once with the password, then only needs the PIN
const deviceId = () => { try { let d = localStorage.getItem('device-id-v1'); if (!d) { d = (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(16).slice(2)) + '-0000000000'; localStorage.setItem('device-id-v1', d); } return d; } catch { return 'no-storage-0000000000'; } };
const savedPin = () => { try { return JSON.parse(localStorage.getItem('pin-user-v1')); } catch { return null; } };

const ROLES = [
  ['sales', 'Sales person', 'Add credit sales and online payments', 'fuel'],
  ['stock', 'Manager · stock', 'Debt entries, customers, day-end messages', 'wallet'],
  ['ledger', 'Manager · ledger', 'Record payments, customer ledgers, day-end', 'users'],
  ['owner', 'Owner', 'Dashboard and cash tally', 'pump'],
];

export default function Login({ onLogin }) {
  const [pinRequired, setPinRequired] = useState(null);      // null = still checking
  const [pin, setPin] = useState('');
  const [creds, setCreds] = useState(false);
  const [pump, setPump] = useState(null);
  const code = (() => { const s = location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase(); if (s && s !== 'admin') return s; try { return localStorage.getItem('pump-code') || ''; } catch { return ''; } })();
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(savedPin); const [usePw, setUsePw] = useState(false);
  const [offer, setOffer] = useState(null); const [first, setFirst] = useState(null); const [pinErr, setPinErr] = useState('');

  useEffect(() => { api('login' + (code ? '?pump=' + encodeURIComponent(code) : '')).then((d) => { setPump(d.pump || null); if (d.pump && d.pump.look) applySettings(d.pump.look); setCreds(!!d.credentials); setPinRequired(d.pinRequired); }).catch((e) => { setErr(e.message); setPinRequired(false); }); }, []);

  async function go(body) {
    setErr(''); setBusy(true);
    try {
      const d = await api('login', { method: 'POST', body }); setAuth(d);
      if (body.username !== undefined && d.kind && !(saved && saved.username === String(body.username).trim().toLowerCase())) { setOffer({ d, username: body.username }); setBusy(false); return; }      // offer a PIN for this phone
      onLogin(d);
    }
    catch (x) { setErr(x.message); setPin(''); }
    setBusy(false);
  }
  async function pinLogin(pin) {
    setBusy(true); setPinErr('');
    try { const d = await api('login', { method: 'POST', body: { pin_login: true, device_id: deviceId(), username: saved.username, pin } }); setAuth(d); await rememberPin(pin); markActive(); onLogin(d); }
    catch (x) { setPinErr(x.message); if (x.data && x.data.usePassword) { try { localStorage.removeItem('pin-user-v1'); } catch { /* ignore */ } setSaved(null); setUsePw(true); } }
    setBusy(false);
  }
  async function pinSave(pin) {
    if (!first) { setFirst(pin); setPinErr(''); return; }
    if (pin !== first) { setFirst(null); setPinErr(tr('pin.mismatch')); return; }
    setBusy(true);
    try { await api('login', { method: 'POST', body: { action: 'pin_set', device_id: deviceId(), pin } }); try { localStorage.setItem('pin-user-v1', JSON.stringify({ username: offer.username.toLowerCase(), name: offer.d.name })); } catch { /* ignore */ } await rememberPin(pin); markActive(); onLogin(offer.d); }
    catch (x) { setPinErr(x.message); setBusy(false); }
  }
  const brand = <div className="brand"><Icon name="pump" size={64} /><h2>Petrol Pump</h2></div>;

  if (pinRequired === null) return <main><div className="card login">{brand}<p className="muted center">Loading…</p></div></main>;
  if (offer) return (
    <main><div className="card login">{brand}
      <PinPad title={first ? tr('pin.again') : tr('pin.set')} sub={first ? undefined : tr('pin.setSub')} error={pinErr} busy={busy} onDone={pinSave} />
    </div></main>
  );
  if (creds && saved && !usePw) return (
    <main><div className="card login">{brand}
      <PinPad title={tr('pin.hello', { name: saved.name })} sub={tr('pin.enter')} error={pinErr} busy={busy} onDone={pinLogin} />
      <button type="button" className="ghost" onClick={() => { setUsePw(true); setPinErr(''); }}>{tr('pin.usePassword')}</button>
    </div></main>
  );
  if (creds) return (
    <main><form className="card login" onSubmit={(e) => { e.preventDefault(); go({ username: user.trim(), password: pass, pump: code || undefined }); }}>
      <div className="brand">{pump && pump.look && (leftLogo(pump.look) || pump.look.logo_right) ? <div className="loginlogos">{leftLogo(pump.look) && <img src={leftLogo(pump.look)} alt="" />}{pump.look.logo_right && <img src={pump.look.logo_right} alt="" />}</div> : <Icon name="pump" size={64} />}<h2>{pump?.name || 'Petrol Pump'}</h2></div><p className="muted" style={{ textAlign: 'center', margin: 0 }}>{pump?.city ? pump.city + ' · ' : ''}Sign in</p>
      <input autoFocus autoCapitalize="none" autoComplete="username" placeholder="Username" value={user} onChange={(e) => setUser(e.target.value)} />
      <input type="password" autoComplete="current-password" placeholder="Password" value={pass} onChange={(e) => setPass(e.target.value)} />
      {err && <p className="err">{err}</p>}
      <button className="primary big" disabled={!user || !pass || busy}>{busy ? 'Checking…' : 'Sign in'}</button>
    </form></main>
  );
  if (!pinRequired) return (
    <main><div className="card login">
      {brand}<p className="muted" style={{ textAlign: 'center', margin: 0 }}>Who is using this phone?</p>
      {ROLES.map(([r, label, sub, icon]) => (
        <button key={r} className="rolecard" disabled={busy} onClick={() => go({ role: r })}>
          <span className="ic"><Icon name={icon} size={24} /></span><span><b>{label}</b><small>{sub}</small></span></button>))}
      {err && <p className="err">{err}</p>}
    </div></main>
  );
  return (
    <main><form className="card login" onSubmit={(e) => { e.preventDefault(); go({ pin }); }}>
      {brand}<p className="muted" style={{ textAlign: 'center', margin: 0 }}>Enter your PIN</p>
      <input className="pin" type="password" inputMode="numeric" autoComplete="off" autoFocus value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="••••" />
      {err && <p className="err">{err}</p>}
      <button className="primary big" disabled={!pin || busy}>{busy ? 'Checking…' : 'Sign in'}</button>
    </form></main>
  );
}
