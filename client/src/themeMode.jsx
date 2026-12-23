import { useEffect, useState } from 'react';
import { getAuth } from './api.js';
import { tr } from './i18n.js';

// Light is the default. The user's own choice is remembered per user; on a first launch the phone's setting decides.
const who = () => { const a = getAuth(); return 'theme-' + (a?.pump?.code || 'x') + '-' + (a?.name || a?.role || 'guest'); };
const read = () => { try { return localStorage.getItem(who()); } catch { return null; } };
const systemDark = () => { try { return window.matchMedia('(prefers-color-scheme: dark)').matches; } catch { return false; } };
export const currentTheme = () => read() || (systemDark() ? 'dark' : 'light');
export function applyTheme(t) { try { document.documentElement.dataset.theme = t; } catch { /* ignore */ } }
export function useTheme(userKey) {
  const [t, setT] = useState(currentTheme);
  useEffect(() => { setT(currentTheme()); }, [userKey]);          // another person signs in: their own choice
  useEffect(() => { applyTheme(t); }, [t]);
  const toggle = () => { const n = t === 'dark' ? 'light' : 'dark'; try { localStorage.setItem(who(), n); } catch { /* ignore */ } setT(n); };
  return [t, toggle];
}

// A light / dark switch that can sit on any screen (it reads and writes the same stored choice as useTheme)
export function setTheme(t) { try { localStorage.setItem(who(), t); } catch { /* ignore */ } applyTheme(t); }
export function ThemeSwitch() {
  const [t, setT] = useState(() => document.documentElement.dataset.theme || currentTheme());
  const pick = (n) => { setT(n); setTheme(n); };
  return (
    <div className="seg themeswitch" role="group" aria-label="Theme">
      <button type="button" data-testid="theme-light" className={t === 'light' ? 'on' : ''} aria-pressed={t === 'light'} onClick={() => pick('light')}>☀ Light</button>
      <button type="button" data-testid="theme-dark" className={t === 'dark' ? 'on' : ''} aria-pressed={t === 'dark'} onClick={() => pick('dark')}>☾ Dark</button>
    </div>
  );
}

// "Comfortable size": about 12% larger text and controls. On by default for owners, chosen per person.
const ckey = () => 'comfort-' + (getAuth()?.pump?.code || 'x') + '-' + (getAuth()?.name || getAuth()?.role || 'guest');
export const comfortOn = () => { try { const v = localStorage.getItem(ckey()); return v === null ? getAuth()?.role === 'owner' : v === '1'; } catch { return false; } };
export const applyComfort = (on) => { try { document.documentElement.dataset.comfort = on ? '1' : '0'; } catch { /* ignore */ } };
export function useComfort(userKey) { useEffect(() => { applyComfort(comfortOn()); }, [userKey]); }
export function ComfortSwitch() {
  const [on, setOn] = useState(comfortOn);
  const [pad, setPad] = useState(() => { try { return localStorage.getItem('keypad-off') !== '1'; } catch { return true; } });
  const flip = () => { const n = !on; setOn(n); try { localStorage.setItem(ckey(), n ? '1' : '0'); } catch { /* ignore */ } applyComfort(n); };
  const flipPad = () => { const n = !pad; setPad(n); try { localStorage.setItem('keypad-off', n ? '0' : '1'); } catch { /* ignore */ } };
  return (
    <div className="comfortbox">
      <label className="switchrow"><span><b>{tr('touch.comfort')}</b><small>{tr('touch.comfortHint')}</small></span><input type="checkbox" role="switch" checked={on} onChange={flip} /></label>
      <label className="switchrow"><span><b>{tr('touch.padSetting')}</b><small>{tr('touch.padHint')}</small></span><input type="checkbox" role="switch" checked={pad} onChange={flipPad} /></label>
    </div>
  );
}
