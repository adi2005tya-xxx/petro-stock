import { roleForPin, sign, PIN_ENV } from './_lib/auth.js';

const fails = new Map();                                   // ip -> {n, t}: slows down PIN guessing (per server instance)
const pinMode = () => Object.values(PIN_ENV).some((k) => process.env[k]);

// OPEN MODE: while no PIN_* variables are set in Vercel, anyone can pick a role (for building/testing).
// PIN MODE: as soon as any PIN_* variable is set, a correct PIN is required.
export default async function handler(req, res) {
  if (req.method === 'GET') return res.json({ pinRequired: pinMode() });
  if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST only' });
  const body = req.body || {};

  if (!pinMode()) {
    if (!PIN_ENV[body.role]) return res.status(400).json({ error: 'Choose a role' });
    return res.json({ token: sign(body.role), role: body.role });
  }

  const ip = String(req.headers['x-forwarded-for'] || 'x').split(',')[0].trim();
  const f = fails.get(ip);
  if (f && f.n >= 5 && Date.now() - f.t < 60_000) return res.status(429).json({ error: 'Too many wrong PINs. Wait a minute.' });
  const pin = String(body.pin || '').trim();
  const role = pin ? roleForPin(pin) : null;
  if (!role) {
    fails.set(ip, { n: (f && Date.now() - f.t < 60_000 ? f.n : 0) + 1, t: Date.now() });
    await new Promise((r) => setTimeout(r, 500));
    return res.status(401).json({ error: 'Wrong PIN' });
  }
  fails.delete(ip);
  res.json({ token: sign(role), role });
}
