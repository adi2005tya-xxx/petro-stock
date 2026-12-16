import { fmtINR, toPaise, fromPaise } from '../../shared/rojmelEngine.js';
export const inr = (s, o) => fmtINR(s == null ? '0' : String(s), o);
export const paise = toPaise;
export const rupees = fromPaise;
export const iso = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => iso(new Date(new Date(s + 'T00:00:00Z').getTime() + n * 86400e3));
const LOC = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' };
export const niceDate = (s, lang = 'en') => new Date(s + 'T00:00:00').toLocaleDateString(LOC[lang] || 'en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
export const timeOf = (iso8) => new Date(iso8).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
export const dateTimeOf = (iso8) => new Date(iso8).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); }));
// the posting engine needs the accounts keyed by id plus the system accounts
export function engineCtx(accounts) {
  const by = Object.fromEntries(accounts.map((a) => [a.id, a])); const key = (k) => accounts.find((a) => a.key === k)?.id;
  return { accounts: by, cashId: key('cash'), salesId: key('sales'), purchasesId: key('purchases'), capitalId: key('capital'), drawingsId: key('drawings'), cashShortId: key('cash_short'), cashExcessId: key('cash_excess'), defaultBankId: accounts.find((a) => a.kind === 'bank' && a.active)?.id || null };
}
