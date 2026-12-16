// Rojmel's own session and API calls (separate from the pump app's sign-in)
const KEY = 'rojmel-session-v2';
export const getSession = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export const setSession = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } };
export const clearSession = () => { try { localStorage.removeItem(KEY); } catch { /* ignore */ } };

export class NetError extends Error { constructor() { super('offline'); this.offline = true; } }

// served from the health function (Vercel function limit): /api/health?rojmel=1&view=...
export async function rj(view, params = {}, body) {
  const s = getSession();
  const qs = new URLSearchParams({ rojmel: '1', ...(body ? {} : { view }), ...params }).toString();
  let res;
  try {
    res = await fetch('/api/health?' + qs, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...(s?.token ? { Authorization: 'Bearer ' + s.token } : {}), ...(s?.user ? { 'X-Rojmel-User': String(s.user) } : {}), ...(s?.biz ? { 'X-Rojmel-Business': String(s.biz) } : {}) },
      body: body ? JSON.stringify({ action: view, ...body }) : undefined,
    });
  } catch { throw new NetError(); }                       // no network: the caller keeps the entry and tries again later
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'Request failed (' + res.status + ')'); e.status = res.status; e.code = data.code; throw e; }
  return data;
}
