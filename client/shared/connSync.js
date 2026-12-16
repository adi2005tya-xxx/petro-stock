// The pump <-> Rojmel link: the parts both apps must agree on (pure functions, no database, no network).
import crypto from 'crypto';

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';           // no 0/O and no 1/I
export const CODE_LEN = 8;
export const CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_SKEW_S = 300;
export const BODY_LIMIT = 256 * 1024;
export const EVENTS_PER_MIN = 60;
export const SIG_FAIL_SUSPEND = 10;
export const ROTATE_WINDOW_MS = 24 * 3600 * 1000;
export const GIVE_UP_MS = 3 * 24 * 3600 * 1000;
// retry waits: 1m, 5m, 15m, 1h, 6h, then every 6h
export const BACKOFF_S = [60, 300, 900, 3600, 21600];
export const backoffSeconds = (attempts) => BACKOFF_S[Math.min(Math.max(attempts, 1), BACKOFF_S.length) - 1];

// what each side may SEND (the receiver checks this against the connection's permissions)
export const PUMP_MAY_SEND = ['ping', 'shift.tallied', 'shift.reversed'];
export const ROJMEL_MAY_SEND = ['ping', 'payment.received'];
export const CONTROL_EVENTS = ['connection.rotate', 'connection.revoke'];      // signed like any other event, always allowed on an active connection
export const NOT_BUILT_YET = ['shift.tallied', 'shift.reversed', 'payment.received'];
export const mayReceive = (side) => (side === 'pump' ? ROJMEL_MAY_SEND : PUMP_MAY_SEND);       // permissions stored on a connection = what the REMOTE may send here

export const sha256hex = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const newSecret = () => crypto.randomBytes(32).toString('base64url');
export const newToken = () => crypto.randomBytes(24).toString('base64url');
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function newCode() { let out = ''; while (out.length < CODE_LEN) for (const b of crypto.randomBytes(16)) if (out.length < CODE_LEN) out += CODE_ALPHABET[b % CODE_ALPHABET.length]; return out; }     // 256 is a multiple of 32: no bias
// "abcd-1234" typed by a person -> ABCD1234 (or null if it cannot be a code)
export function cleanCode(s) { const c = String(s || '').toUpperCase().replace(/[\s-]/g, ''); return new RegExp('^[' + CODE_ALPHABET + ']{' + CODE_LEN + '}$').test(c) ? c : null; }

// HMAC-SHA256 over `${timestamp}.${event_id}.${rawBody}`, hex. The raw body is the exact bytes that travel.
export function signature(secret, timestamp, eventId, rawBody) {
  const raw = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody ?? ''), 'utf8');
  return crypto.createHmac('sha256', String(secret)).update(Buffer.concat([Buffer.from(`${timestamp}.${eventId}.`, 'utf8'), raw])).digest('hex');
}
export function sameSignature(a, b) {
  const x = Buffer.from(String(a || ''), 'hex'), y = Buffer.from(String(b || ''), 'hex');
  return x.length === 32 && y.length === 32 && crypto.timingSafeEqual(x, y);
}

// remote URLs are https only, never a private or local address, no credentials, no query
export function cleanRemoteUrl(u) {
  let x; try { x = new URL(String(u || '').trim()); } catch { return null; }
  if (x.protocol !== 'https:' || x.username || x.password || x.search || x.hash) return null;
  const h = x.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local') || /^\[/.test(h)) return null;
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return null;
  return (x.origin + x.pathname).replace(/\/+$/, '');
}
