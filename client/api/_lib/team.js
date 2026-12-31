import { query } from './db.js';
import { hashPw, genPassword, cleanUsername, slug } from './users.js';

// The owner's team: add and manage the managers and salespeople (logins) of THIS pump. Returns true when it answered the request.
// Every check is done here on the server: only the owner, only their own pump, never the owner login itself.
export async function teamRoutes(req, res, user) {
  const isTeamPost = req.method === 'POST' && ['team_add', 'team_update'].includes((req.body || {}).action);
  if (!isTeamPost && !(req.method === 'GET' && req.query && req.query.team)) return false;
  if (user.role !== 'owner') { res.status(403).json({ error: 'Only the owner can manage the team' }); return true; }
  if (!user.pump) { res.status(400).json({ error: 'Team logins need the pump to be set up in the admin portal first' }); return true; }
  const pump = Number(user.pump);

  if (req.method === 'GET') {
    const r = await query(`SELECT id, role, name, username, active, last_login, (SELECT count(*)::int FROM device_pins d WHERE d.user_id = pump_users.id) AS pins, (SELECT max(created_at) FROM device_pins d WHERE d.user_id = pump_users.id) AS pin_set_at FROM pump_users WHERE pump_id=$1 ORDER BY (role='owner') DESC, (role='manager') DESC, lower(name)`, [pump]);
    res.json({ people: r.rows }); return true;
  }
  const b = req.body || {};
  if (b.action === 'team_add') {
    const kind = b.kind === 'manager' ? 'manager' : b.kind === 'worker' ? 'worker' : null;
    if (!kind) { res.status(400).json({ error: 'Choose manager or salesperson' }); return true; }
    const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    if (name.length < 2) { res.status(400).json({ error: 'Enter the name' }); return true; }
    const code = (await query('SELECT code FROM pumps WHERE id=$1', [pump])).rows[0]?.code || 'pump';
    const uname = cleanUsername(b.username || `${code}.${slug(name.split(' ')[0])}`);
    if (uname.length < 3) { res.status(400).json({ error: 'Username needs at least 3 letters or digits' }); return true; }
    const pw = b.password ? String(b.password) : genPassword(kind);
    if (pw.length < 4) { res.status(400).json({ error: 'Password needs at least 4 characters' }); return true; }
    try {
      const r = await query('INSERT INTO pump_users (pump_id, role, name, username, pass_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id, role, name, username, active', [pump, kind, name, uname, hashPw(pw)]);
      if (kind === 'worker') await query(`INSERT INTO workers (name, role) VALUES ($1,'salesperson') ON CONFLICT DO NOTHING`, [name]);       // so they can be chosen on the meters and show in attendance
      res.status(201).json({ person: r.rows[0], credentials: { username: uname, password: pw, name, role: kind } });                           // the password is shown only this once
    } catch (e) {
      if (e.code === '23505') { res.status(409).json({ error: 'That username is already taken' }); return true; }
      throw e;
    }
    return true;
  }
  const cur = (await query('SELECT id, role, username FROM pump_users WHERE id=$1 AND pump_id=$2', [Number(b.id), pump])).rows[0];
  if (!cur) { res.status(404).json({ error: 'Person not found' }); return true; }
  if (b.reset_pin) {                                           // forget this person's PIN on every phone: they set a new one when they next sign in with the password
    await query('DELETE FROM device_pins WHERE user_id=$1', [cur.id]);
    await query('UPDATE pump_users SET pin_blocked=false WHERE id=$1', [cur.id]);
    res.json({ ok: true }); return true;
  }
  if (cur.role === 'owner') { res.status(403).json({ error: 'The owner login is changed in the admin portal' }); return true; }
  const sets = [], vals = [cur.id]; let credentials = null;
  if (typeof b.active === 'boolean') { vals.push(b.active); sets.push(`active=$${vals.length}`); }
  if (b.reset) { const pw = genPassword(cur.role); vals.push(hashPw(pw)); sets.push(`pass_hash=$${vals.length}`); credentials = { username: cur.username, password: pw, role: cur.role }; }
  if (!sets.length) { res.status(400).json({ error: 'Nothing to change' }); return true; }
  await query(`UPDATE pump_users SET ${sets.join(', ')} WHERE id=$1`, vals);
  res.json({ ok: true, ...(credentials ? { credentials } : {}) });
  return true;
}
