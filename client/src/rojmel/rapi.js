// Rojmel's own session and API calls: separate from the pump app's sign-in
const KEY = 'rojmel-auth-v1';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export const getAuth = read;
export const setAuth = (a) => { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* ignore */ } };
export const clearAuth = () => { try { localStorage.removeItem(KEY); } catch { /* ignore */ } };

// served from the health function (Vercel function limit): /api/health?rojmel=1&view=...
export async function rj(view, params = {}, body) {
  const a = read();
  const qs = new URLSearchParams({ rojmel: '1', ...(body ? {} : { view }), ...params }).toString();
  const res = await fetch('/api/health?' + qs, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(a ? { Authorization: 'Bearer ' + a.token } : {}) },
    body: body ? JSON.stringify({ action: view, ...body }) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && view !== 'login' && view !== 'register') { clearAuth(); location.reload(); }
  if (!res.ok) throw new Error(data.error || 'Request failed (' + res.status + ')');
  return data;
}

export const money = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export const plain = (n) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export const iso = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => iso(new Date(new Date(s + 'T00:00:00Z').getTime() + n * 86400e3));
export const nice = (s) => new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
export const short = (s) => new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
export const KIND = { in: 'Received', out: 'Paid', given: 'Credit given', taken: 'Credit taken' };
