import { useEffect, useState } from 'react';
import { api, getAuth } from './api.js';
import { mergeSettings, themeVars } from '../shared/brand.js';
import { applyLayout } from '../shared/pump.js';

// The pump's look (colours, logos, header, footer) and switches, set in the admin portal.
const KEY = 'pump-settings-v1';
let current = (() => { try { return mergeSettings(JSON.parse(localStorage.getItem(KEY))); } catch { return mergeSettings(null); } })();
const listeners = new Set();

export function applySettings(s) {
  current = mergeSettings(s);
  const root = document.documentElement;
  // only the header colours come from the pump's company; every other colour comes from the light/dark theme (tokens.css)
  for (const [k, v] of Object.entries(themeVars(current))) if (k === '--bar-1' || k === '--bar-2') root.style.setProperty(k, v);
  listeners.forEach((f) => f(current));
}
applySettings(current);

// The pump's machines, nozzles, tanks and shifts a day (from its setup). Kept on the phone so the first screen already has them.
const LKEY = 'pump-layout-v1';
try { applyLayout(JSON.parse(localStorage.getItem(LKEY))); } catch { applyLayout(null); }
export function setLayout(l) {
  const was = JSON.stringify(JSON.parse(JSON.stringify(l || null)));
  try { if (localStorage.getItem(LKEY) === was) return; localStorage.setItem(LKEY, was); } catch { /* ignore */ }
  applyLayout(l); applySettings(current);                      // tell the screens, they read the new layout on their next render
}

export function useSettings() {
  const [s, setS] = useState(current);
  useEffect(() => { listeners.add(setS); setS(current); return () => listeners.delete(setS); }, []);
  return s;
}
// Fetch the signed-in pump's settings (call once the user is signed in)
export function useLoadSettings(enabled, everyMs = 0) {
  useEffect(() => {
    if (!enabled) return undefined;
    const load = () => api('rates?settings=1').then((d) => { try { localStorage.setItem(KEY, JSON.stringify(d.settings)); } catch { /* ignore */ } applySettings(d.settings); setLayout(d.layout); }).catch(() => {});
    load();
    const t = everyMs ? setInterval(load, everyMs) : null;                          // staff phones pick up a changed staff message within a minute
    const vis = () => { if (everyMs && document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', vis);
    return () => { if (t) clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [enabled, everyMs]);
}
export const pumpName = () => getAuth()?.pump?.name || '';
