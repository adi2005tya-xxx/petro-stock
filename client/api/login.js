import { roleForPin, sign, PIN_ENV } from './_lib/auth.js';
import { query, init } from './_lib/db.js';
import { checkPw, APP_ROLE } from './_lib/users.js';
import { mergeSettings } from '../shared/brand.js';

const fails = new Map();                                   // ip -> {n, t}: slows down PIN guessing (per server instance)
const pinMode = () => Object.values(PIN_ENV).some((k) => process.env[k]);

// OPEN MODE: while no PIN_* variables are set in Vercel, anyone can pick a role (for building/testing).
// PIN MODE: as soon as any PIN_* variable is set, a correct PIN is required.
const hasUsers = async () => { try { await init(); return (await query('SELECT 1 FROM pump_users WHERE active LIMIT 1')).rows.length > 0; } catch { return false; } };

// Sign-in modes, in order: (1) people created in the admin portal sign in with username + password;
// (2) otherwise PINs from Vercel variables; (3) otherwise open mode (pick a role) while building.
export default async function handler(req, res) {
  if (req.method === 'GET') {
    const base = { pinRequired: pinMode(), credentials: await hasUsers() };
    const code = String(req.query?.pump || '').trim().toLowerCase();
    if (!code) return res.json(base);
    // the pump's own link (/<code>): show which pump this is and its machines
    await init();
    const p = (await query('SELECT id, code, name, city, settings FROM pumps WHERE code=$1 AND active', [code])).rows[0];
    if (!p) return res.status(404).json({ error: 'No petrol pump with this link' });
    const ms = (await query('SELECT id, name FROM pump_machines WHERE pump_id=$1 ORDER BY position, id', [p.id])).rows;
    const mt = (await query('SELECT machine_id, name, fuel FROM pump_meters WHERE pump_id=$1 ORDER BY position, id', [p.id])).rows;
    const { report, ...look } = mergeSettings(p.settings);        // the sign-in page already wears the pump's colours and logos
    return res.json({ ...base, credentials: true, pump: { code: p.code, name: p.name, city: p.city, look, machines: ms.map((m) => ({ name: m.name, meters: mt.filter((t) => t.machine_id === m.id).map((t) => ({ name: t.name, fuel: t.fuel })) })) } });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST only' });
  const body = req.body || {};

  if (body.username !== undefined) {
    const ip = String(req.headers['x-forwarded-for'] || 'x').split(',')[0].trim();
    const f = fails.get(ip);
    if (f && f.n >= 5 && Date.now() - f.t < 60_000) return res.status(429).json({ error: 'Too many wrong attempts. Wait a minute.' });
    await init();
    const u = (await query(`SELECT u.id, u.role, u.name, u.username, u.pass_hash, u.pump_id, p.code AS pump_code, p.name AS pump_name, p.active AS pump_active
      FROM pump_users u JOIN pumps p ON p.id = u.pump_id WHERE u.username = $1 AND u.active`, [String(body.username).trim().toLowerCase()])).rows[0];
    const wrongPump = u && body.pump && String(body.pump).toLowerCase() !== u.pump_code;   // signing in on another pump's link
    if (!u || wrongPump || !u.pump_active || !checkPw(body.password || '', u.pass_hash)) {
      fails.set(ip, { n: (f && Date.now() - f.t < 60_000 ? f.n : 0) + 1, t: Date.now() });
      await new Promise((r) => setTimeout(r, 500));
      return res.status(401).json({ error: 'Wrong username or password' });
    }
    fails.delete(ip);
    await query('UPDATE pump_users SET last_login=now() WHERE id=$1', [u.id]);
    const role = APP_ROLE[u.role];
    return res.json({ token: sign(role, { uid: u.id, pump: u.pump_id, kind: u.role, name: u.name }), role, kind: u.role, name: u.name, pump: { id: u.pump_id, code: u.pump_code, name: u.pump_name } });
  }

  if (await hasUsers()) return res.status(401).json({ error: 'Sign in with your username and password' });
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
