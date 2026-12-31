import { noteNames } from './translit.js';
import { lang } from './i18n.js';
const AUTH = 'auth-v1', PQ = 'pending-ledger-v1';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

export const getAuth = () => read(AUTH, null);
export const setAuth = (a) => write(AUTH, a);
export const clearAuth = () => { try { localStorage.removeItem(AUTH); localStorage.removeItem('pump-settings-v1'); } catch {} };

// While the app is locked nothing is requested from the server except the sign-in itself: the lock screen never loads private data.
let GATE = false; export const setLockGate = (v) => { GATE = !!v; };
export async function api(path, { method = 'GET', body } = {}) {
  if (GATE && path !== 'login' && !path.startsWith('login?')) { const e = new Error('Locked'); e.status = 423; throw e; }
  const a = getAuth();
  const res = await fetch('/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(a ? { Authorization: 'Bearer ' + a.token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== 'login') { clearAuth(); location.reload(); }
  if (!res.ok) { const e = new Error(data.error || 'Request failed (' + res.status + ')'); e.status = res.status; e.data = data; throw e; }
  if (lang() !== 'en') noteNames(data);       // names are shown in Devanagari in मराठी / हिंदी
  return data;       // a network failure throws a TypeError with no .status = offline
}

// Entries saved while offline are kept here and sent later (client_id makes re-sending safe).
export const pendingCount = () => read(PQ, []).length;
export const queueEntry = (e) => write(PQ, [...read(PQ, []), e]);
export async function flushPending() {
  const left = []; let sent = 0, dropped = 0;
  for (const e of read(PQ, [])) {
    try { await api('ledger', { method: 'POST', body: e }); sent++; }
    catch (err) { if (err.status && err.status < 500) dropped++; else left.push(e); }
  }
  write(PQ, left);
  return { sent, dropped, left: left.length };
}

// Cash counts made with no signal are kept here and sent later (the client id makes a resend harmless)
const CQ = 'pending-cashcount-v1';
export const cashPending = () => read(CQ, []).length;
export const queueCash = (e) => write(CQ, [...read(CQ, []), e]);
export async function flushCash() {
  const left = []; let sent = 0, dropped = 0;
  for (const e of read(CQ, [])) {
    try { await api('shifts', { method: 'POST', body: { action: 'cashcount_add', ...e } }); sent++; }
    catch (err) { if (err.status && err.status < 500) dropped++; else left.push(e); }
  }
  write(CQ, left);
  return { sent, dropped, left: left.length };
}

// Short form for narrow places: 9,87,654 -> ₹9.88 lakh, 1,25,00,000 -> ₹1.25 crore
export const inrShort = (n) => { n = Number(n); const f = (v) => String(Math.round(v * 100) / 100);
  return n >= 1e7 ? '₹' + f(n / 1e7) + ' crore' : n >= 1e5 ? '₹' + f(n / 1e5) + ' lakh' : inr(n); };
export const inr = (n) => '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
