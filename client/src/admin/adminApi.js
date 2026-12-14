const KEY = 'admin-auth-v1';
export const getAdmin = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export const setAdmin = (a) => { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* ignore */ } };
export const clearAdmin = () => { try { localStorage.removeItem(KEY); } catch { /* ignore */ } };

async function call(url, opts) {
  const a = getAdmin();
  const res = await fetch(url, { ...opts, headers: { 'Content-Type': 'application/json', ...(a ? { Authorization: 'Bearer ' + a.token } : {}) } });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && a) { clearAdmin(); location.reload(); }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed (' + res.status + ')'), { status: res.status });
  return data;
}
export const adminGet = (qs = '') => call('/api/admin' + qs);
export const adminPost = (body) => call('/api/admin', { method: 'POST', body: JSON.stringify(body) });

// A random password for the form (the server makes one too when the field is left empty)
const AL = 'abcdefghjkmnpqrstuvwxyz23456789';
export const randomPassword = (n = 8) => Array.from(crypto.getRandomValues(new Uint32Array(n)), (x) => AL[x % AL.length]).join('');
export const slugOf = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20);
export const FUELS = ['Petrol', 'Diesel', 'Premium'];

// Status line at the bottom (like a spreadsheet's status bar)
export const say = (m, bad = false) => window.dispatchEvent(new CustomEvent('xl-status', { detail: { m, bad } }));
// Save something and report the result in the status bar; returns the server's answer, or null when it failed
export async function adminAct(body) {
  try { const r = await adminPost(body); say('Saved ✓'); return r; }
  catch (e) { say(e.message, true); return null; }
}
