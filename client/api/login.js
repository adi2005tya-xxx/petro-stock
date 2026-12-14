import { roleForPin, sign, PIN_ENV } from './_lib/auth.js';

const fails = new Map();                                   // ip -> {n, t}: slows down PIN guessing (per server instance)

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!Object.values(PIN_ENV).some((k) => process.env[k])) return res.status(500).json({ error: 'No PINs are set. Add PIN_SALES / PIN_STOCK / PIN_LEDGER in Vercel.' });
  const ip = String(req.headers['x-forwarded-for'] || 'x').split(',')[0].trim();
  const f = fails.get(ip);
  if (f && f.n >= 5 && Date.now() - f.t < 60_000) return res.status(429).json({ error: 'Too many wrong PINs. Wait a minute.' });
  const pin = String((req.body || {}).pin || '').trim();
  const role = pin ? roleForPin(pin) : null;
  if (!role) {
    fails.set(ip, { n: (f && Date.now() - f.t < 60_000 ? f.n : 0) + 1, t: Date.now() });
    await new Promise((r) => setTimeout(r, 500));
    return res.status(401).json({ error: 'Wrong PIN' });
  }
  fails.delete(ip);
  res.json({ token: sign(role), role });
}
