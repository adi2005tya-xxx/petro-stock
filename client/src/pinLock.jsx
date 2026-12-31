import { useEffect, useState } from 'react';
import { api, clearAuth, setAuth, getAuth } from './api.js';
import PinPad from './touch/PinPad.jsx';
import { tr } from './i18n.js';
import OwnerLock from './lock/OwnerLock.jsx';

// The PIN is asked every time someone signs in, and again whenever the app has been left alone for a while (out of the app, or open but untouched):
// 30 minutes for the owner, 15 for the managers and workers.
export const idleMsFor = (role) => (role === 'owner' ? 30 : 15) * 60 * 1000;
export const IDLE_MS = idleMsFor('owner');
const AK = 'pin-active-v1', HK = 'pin-local-v1';
export const markActive = () => { try { localStorage.setItem(AK, String(Date.now())); } catch { /* ignore */ } };
export const isIdle = () => { try { const a = getAuth(); return Date.now() - Number(localStorage.getItem(AK) || 0) > idleMsFor(a && a.role); } catch { return true; } };
export const deviceId = () => { try { let d = localStorage.getItem('device-id-v1'); if (!d) { d = (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(16).slice(2)) + '-0000000000'; localStorage.setItem('device-id-v1', d); } return d; } catch { return 'x'; } };
export const savedPinUser = () => { try { return JSON.parse(localStorage.getItem('pin-user-v1')); } catch { return null; } };
const sha = async (t) => { try { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join(''); } catch { return null; } };
export const rememberPin = async (pin) => { const h = await sha(deviceId() + ':' + pin); try { if (h) localStorage.setItem(HK, h); } catch { /* ignore */ } };
const localOk = async (pin) => { try { const h = await sha(deviceId() + ':' + pin); return !!h && h === localStorage.getItem(HK); } catch { return false; } };

// Is the signed-in person locked right now? Watches the clock and whether the app is being used.
export function useLock(auth) {
  const needs = !!auth && !!auth.kind && !auth.viaAdmin;                         // people who signed in with a name and password
  const [locked, setLocked] = useState(() => needs && isIdle());
  useEffect(() => {
    if (!needs) { setLocked(false); return undefined; }
    let last = 0;
    const check = () => { if (isIdle()) setLocked(true); };
    const touch = () => { const t = Date.now(); if (t - last < 4000) return; last = t; if (!isIdle()) markActive(); };       // use keeps the PIN valid (only while not locked)
    const vis = () => { if (document.visibilityState === 'visible') check(); };
    const evs = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    evs.forEach((e) => window.addEventListener(e, touch, { passive: true, capture: true }));
    document.addEventListener('visibilitychange', vis); window.addEventListener('focus', check);
    const iv = setInterval(check, 15000); check();
    return () => { evs.forEach((e) => window.removeEventListener(e, touch, { capture: true })); document.removeEventListener('visibilitychange', vis); window.removeEventListener('focus', check); clearInterval(iv); };
  }, [needs, auth && auth.name]);
  return [needs && locked, (v) => { if (!v) markActive(); setLocked(v); }];
}

const useWide = () => { const q = '(min-width: 960px)'; const [w, setW] = useState(() => window.matchMedia(q).matches); useEffect(() => { const m = window.matchMedia(q), f = () => setW(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []); return w; };
export function PinLock({ auth, onUnlock, onSignOut }) {
  const saved = savedPinUser();
  const ok = saved && saved.username && saved.name === auth.name;
  useEffect(() => { if (!ok) onSignOut(); }, [ok]);          // no PIN on this phone for this person yet: sign in again with the password, then set one
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const wide = useWide();
  const owner = auth.role === 'owner';
  const [info, setInfo] = useState(null); const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {                                   // what the lock screen shows before the PIN (the server sends only that, and only to this signed-in device)
    if (!ok || !owner || !wide) return undefined;
    let stop = false;
    const load = async () => {
      try { const r = await fetch('/api/login?lockinfo=1&username=' + encodeURIComponent(saved.username) + '&device_id=' + encodeURIComponent(deviceId()), { cache: 'no-store' }); if (!r.ok) throw new Error('x'); const d = await r.json(); if (!stop) { setInfo(d); setOffline(false); } }
      catch { if (!stop) { setInfo(null); setOffline(true); } }
    };
    load(); const t = setInterval(load, 60000); const on = () => load(), off = () => { setOffline(true); setInfo(null); };
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { stop = true; clearInterval(t); window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [ok, owner, wide]);                              // eslint-disable-line react-hooks/exhaustive-deps
  async function check(pin, target) {
    setBusy(true); setErr('');
    try { const d = await api('login', { method: 'POST', body: { pin_login: true, device_id: deviceId(), username: saved.username, pin } }); setAuth(d); await rememberPin(pin); onUnlock(d, target); return; }
    catch (x) { if (x.data && x.data.usePassword) { onSignOut(); return; } if (x.status) { setErr(x.message); setBusy(false); return; } }
    if (await localOk(pin)) { onUnlock(undefined, target); return; }                                   // no internet: the copy kept on this phone
    setErr(tr('pin.offline'));
    setBusy(false);
  }
  if (!ok) return null;
  if (owner && wide) return <OwnerLock auth={auth} info={info} offline={offline} err={err} busy={busy} onPin={check} onUsePassword={onSignOut} onSwitch={() => { try { localStorage.removeItem('pin-user-v1'); } catch { /* ignore */ } onSignOut(); }} />;
  return (
    <div className="pinlock" role="dialog" aria-modal="true" data-testid="pin-lock">
      <div className="card login"><div className="brand"><h2>{auth.pump && auth.pump.name ? auth.pump.name : 'Petrol Pump'}</h2></div>
        <PinPad title={tr('pin.hello', { name: auth.name })} sub={tr('pin.enter')} error={err} busy={busy} onDone={check} />
        <button type="button" className="ghost" onClick={onSignOut}>{tr('pin.usePassword')}</button></div>
    </div>
  );
}
export const signOutNow = () => { clearAuth(); };
