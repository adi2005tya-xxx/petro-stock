import { useEffect, useState } from 'react';
import { LOCALES } from './locales.js';

let lang = (() => { try { return localStorage.getItem('rojmel-lang') || 'en'; } catch { return 'en'; } })();
const listeners = new Set();
export const getLang = () => lang;
export function setLang(l) { if (!LOCALES[l]) return; lang = l; try { localStorage.setItem('rojmel-lang', l); } catch { /* ignore */ } try { document.documentElement.lang = l; } catch { /* ignore */ } listeners.forEach((f) => f(l)); }
// t('key', { name: 'x' }): the current language, else English, else the key itself
export function t(key, vars) {
  let s = LOCALES[lang]?.[key] ?? LOCALES.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll('{' + k + '}', v);
  return s;
}
export function useLang() { const [l, set] = useState(lang); useEffect(() => { listeners.add(set); return () => listeners.delete(set); }, []); return l; }
export const typeLabel = (type) => t('t_' + type);
