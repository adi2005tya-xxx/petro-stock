import { useEffect, useState } from 'react';
import { getAuth } from './api.js';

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
