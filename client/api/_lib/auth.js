import crypto from 'crypto';

// Each device signs in with a PIN. The PIN decides the role. Set these in Vercel > Environment Variables:
//   PIN_SALES   sales person: add debt, add ONLINE payments
//   PIN_STOCK   manager A: add debt (+ stock updates, later)
//   PIN_LEDGER  manager B: debt management: record payments, void entries
export const PIN_ENV = { sales: 'PIN_SALES', stock: 'PIN_STOCK', ledger: 'PIN_LEDGER', owner: 'PIN_OWNER' };   // owner: sees the dashboard and tallies cash
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const secret = () => process.env.SESSION_SECRET ||
  sha(String(process.env.DATABASE_URL) + Object.values(PIN_ENV).map((k) => process.env[k] || '').join('|') + '|' + (process.env.ADMIN_PASSWORD || '')).toString('hex');
const b64 = (b) => Buffer.from(b).toString('base64url');
const mac = (data) => crypto.createHmac('sha256', secret()).update(data).digest('base64url');

export function sign(role, extra = {}, ttlMs = 30 * 24 * 3600 * 1000) {
  const p = b64(JSON.stringify({ ...extra, role, exp: Date.now() + ttlMs }));
  return p + '.' + mac(p);
}

export function verify(token) {
  const [p, m] = String(token || '').split('.');
  if (!p || !m) return null;
  const good = mac(p);
  if (m.length !== good.length || !crypto.timingSafeEqual(Buffer.from(m), Buffer.from(good))) return null;
  try { const d = JSON.parse(Buffer.from(p, 'base64url').toString()); return d.exp > Date.now() && (PIN_ENV[d.role] || d.role === 'admin') ? d : null; } catch { return null; }
}

export function roleForPin(pin) {
  for (const [role, envName] of Object.entries(PIN_ENV)) {
    const want = process.env[envName];
    if (want && crypto.timingSafeEqual(sha(pin), sha(want))) return role;
  }
  return null;
}

// Returns the signed-in user, or sends 401/403 and returns null.
export function authed(req, res, roles) {
  const user = verify((req.headers.authorization || '').replace('Bearer ', ''));
  if (!user) { res.status(401).json({ error: 'Please sign in' }); return null; }
  if (user.role === 'admin' && !(roles || []).includes('admin')) { res.status(403).json({ error: 'The admin sign-in cannot open pump data' }); return null; }
  if (roles && !roles.includes(user.role)) { res.status(403).json({ error: 'Your role cannot do this' }); return null; }
  return user;
}
