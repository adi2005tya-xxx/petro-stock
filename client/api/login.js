import { roleForPin, sign, PIN_ENV, authed } from './_lib/auth.js';
import { query, init } from './_lib/db.js';
import { checkPw, hashPw, APP_ROLE } from './_lib/users.js';
import { mergeSettings } from '../shared/brand.js';
import { lockInfo } from './_lib/lockinfo.js';

const fails = new Map();                                   // ip -> {n, t}: slows down PIN guessing (per server instance)
const pinMode = () => Object.values(PIN_ENV).some((k) => process.env[k]);

// OPEN MODE: while no PIN_* variables are set in Vercel, anyone can pick a role (for building/testing).
// PIN MODE: as soon as any PIN_* variable is set, a correct PIN is required.
const hasUsers = async () => { try { await init(); return (await query('SELECT 1 FROM pump_users WHERE active LIMIT 1')).rows.length > 0; } catch { return false; } };

// Sign-in modes, in order: (1) people created in the admin portal sign in with username + password;
// (2) otherwise PINs from Vercel variables; (3) otherwise open mode (pick a role) while building.
export default async function handler(req, res) {
  if (req.method === 'GET') {
    if (req.query?.lockinfo) {                                  // what the lock screen shows before the PIN: only to a device where this person already signed in
      await init(); const dev = String(req.query.device_id || '');
      const d = /^[A-Za-z0-9-]{16,64}$/.test(dev) ? await lockInfo(req.query.username, dev) : null;
      if (res.setHeader) res.setHeader('Cache-Control', 'no-store');
      return d ? res.json(d) : res.status(401).json({ error: 'Sign in with your password', usePassword: true });
    }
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
  const DEV = /^[A-Za-z0-9-]{16,64}$/, PIN4 = /^\d{4}$/;
  const session = (u) => { const role = APP_ROLE[u.role]; return { token: sign(role, { uid: u.id, pump: u.pump_id, kind: u.role, name: u.name }), role, kind: u.role, name: u.name, pump: { id: u.pump_id, code: u.pump_code, name: u.pump_name } }; };

  // a 4-digit PIN for this phone, set by a person who has just signed in with their password; later they sign in with the PIN alone
  if (body.action === 'pin_set' || body.action === 'pin_clear') {
    const me = authed(req, res); if (!me) return;
    if (!me.uid) return res.status(400).json({ error: 'A PIN needs a personal login' });
    if (!DEV.test(String(body.device_id || ''))) return res.status(400).json({ error: 'Unknown device' });
    await init();
    if (body.action === 'pin_clear') { await query('DELETE FROM device_pins WHERE user_id=$1 AND device_id=$2', [me.uid, body.device_id]); return res.json({ ok: true }); }
    if (!PIN4.test(String(body.pin || ''))) return res.status(400).json({ error: 'The PIN is 4 digits' });
    await query('INSERT INTO device_pins (user_id, device_id, pin_hash, fails) VALUES ($1,$2,$3,0) ON CONFLICT (user_id, device_id) DO UPDATE SET pin_hash=EXCLUDED.pin_hash, fails=0, created_at=now()', [me.uid, body.device_id, hashPw(String(body.pin))]);
    return res.json({ ok: true });
  }
  if (body.pin_login) {
    const ip = String(req.headers['x-forwarded-for'] || 'x').split(',')[0].trim(), f = fails.get(ip);
    if (f && f.n >= 8 && Date.now() - f.t < 60_000) return res.status(429).json({ error: 'Too many wrong attempts. Wait a minute.' });
    await init();
    const u = DEV.test(String(body.device_id || '')) ? (await query(`SELECT u.id, u.role, u.name, u.pump_id, p.code AS pump_code, p.name AS pump_name, p.active AS pump_active, d.pin_hash, d.fails, d.locked_until, u.pin_blocked
      FROM pump_users u JOIN pumps p ON p.id = u.pump_id JOIN device_pins d ON d.user_id = u.id AND d.device_id = $2 WHERE u.username = $1 AND u.active`, [String(body.username || '').trim().toLowerCase(), body.device_id])).rows[0] : null;
    if (!u || !u.pump_active) return res.status(401).json({ error: 'Sign in with your password', usePassword: true });
    if (u.pin_blocked && u.role !== 'owner') return res.status(403).json({ error: 'Your PIN is blocked. Ask the owner to reset it.', blocked: true });
    if (u.locked_until && new Date(u.locked_until).getTime() > Date.now()) { const wait = Math.ceil((new Date(u.locked_until).getTime() - Date.now()) / 1000); return res.status(429).json({ error: 'Wrong PIN 5 times. Wait ' + wait + ' seconds.', wait }); }
    if (!PIN4.test(String(body.pin || '')) || !checkPw(String(body.pin), u.pin_hash)) {
      fails.set(ip, { n: (f && Date.now() - f.t < 60_000 ? f.n : 0) + 1, t: Date.now() });
      const n = u.fails + 1;
      if (n >= 10) {                                                     // 10 wrong: the owner needs the password; a staff member needs the owner to reset the PIN
        await query('DELETE FROM device_pins WHERE user_id=$1 AND device_id=$2', [u.id, body.device_id]);
        if (u.role !== 'owner') { await query('UPDATE pump_users SET pin_blocked=true WHERE id=$1', [u.id]); return res.status(403).json({ error: 'Too many wrong PINs. Ask the owner to reset your PIN.', blocked: true }); }
        return res.status(401).json({ error: 'Too many wrong PINs. Sign in with your password.', usePassword: true });
      }
      if (n === 5) { await query("UPDATE device_pins SET fails=$3, locked_until=now() + interval '60 seconds' WHERE user_id=$1 AND device_id=$2", [u.id, body.device_id, n]); await new Promise((r) => setTimeout(r, 400)); return res.status(429).json({ error: 'Wrong PIN 5 times. Wait 60 seconds.', wait: 60 }); }
      await query('UPDATE device_pins SET fails=$3 WHERE user_id=$1 AND device_id=$2', [u.id, body.device_id, n]);
      await new Promise((r) => setTimeout(r, 400));
      return res.status(401).json({ error: 'Wrong PIN. ' + (n < 5 ? 5 - n : 10 - n) + ' tries left.', left: n < 5 ? 5 - n : 10 - n });
    }
    await query('UPDATE device_pins SET fails=0, locked_until=NULL WHERE user_id=$1 AND device_id=$2', [u.id, body.device_id]);
    await query('UPDATE pump_users SET last_login=now() WHERE id=$1', [u.id]);
    return res.json(session(u));
  }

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
    if ((await query('SELECT pin_blocked FROM pump_users WHERE id=$1', [u.id])).rows[0].pin_blocked && u.role !== 'owner') return res.status(403).json({ error: 'Your PIN is blocked. Ask the owner to reset it.', blocked: true });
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
