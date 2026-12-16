import { getSession } from './rapi.js';
import LinkCard from '../linkui/LinkCard.jsx';

// Owner only: connect this Rojmel book to the petrol pump app (server to server; this screen only talks to Rojmel's own server)
const UI = { card: 'rj-card', pri: 'pri', danger: 'danger', muted: 'rj-muted', err: 'rj-err', link: 'rj-link', row: 'rj-actions', btn: 'rj-btn' };
async function call(path, body) {
  const s = getSession(); const get = path === 'status' || path === 'log';
  const res = await fetch('/rojmel/api/connections' + (path === 'status' ? '' : '/' + path), {
    method: get ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(s?.token ? { Authorization: 'Bearer ' + s.token } : {}), ...(s?.user ? { 'X-Rojmel-User': String(s.user) } : {}), ...(s?.biz ? { 'X-Rojmel-Business': String(s.biz) } : {}) },
    body: get ? undefined : JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed (' + res.status + ')');
  return data;
}
export default function ConnectPump() { return <LinkCard side="rojmel" call={call} ui={UI} title="Connect petrol pump app" />; }
