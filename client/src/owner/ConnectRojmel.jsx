import { api } from '../api.js';
import LinkCard from '../linkui/LinkCard.jsx';

// Owner only: connect this pump app to the Rojmel app (server to server; this screen only talks to the pump's own server)
const UI = { card: 'card', pri: 'primary', danger: '', muted: 'muted', err: 'err', link: 'btnlink', row: 'dayact', btn: '' };
const call = (path, body) => (path === 'status' || path === 'log' ? api('connections' + (path === 'status' ? '' : '/log')) : api('connections/' + path, { method: 'POST', body: body || {} }));

export default function ConnectRojmel() {
  return <LinkCard side="pump" call={call} ui={UI} title="Connect rojmel app" />;
}
