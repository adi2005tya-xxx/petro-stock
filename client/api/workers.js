import { query, init, errMsg } from './_lib/db.js';
import { authed } from './_lib/auth.js';

const ROLES = ['salesperson', 'manager', 'other'];

export default async function handler(req, res) {
  const user = authed(req, res); if (!user) return;
  try {
    await init();
    if (req.method === 'GET') {
      const r = await query('SELECT id, name, role, phone, active FROM workers ORDER BY active DESC, lower(name)');
      return res.json({ workers: r.rows });
    }
    if (!['stock', 'ledger'].includes(user.role)) return res.status(403).json({ error: 'Your role cannot do this' });
    const b = req.body || {};
    if (req.method === 'POST') {
      const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
      const phone = String(b.phone || '').replace(/[^\d+]/g, '').slice(0, 15) || null;
      if (name.length < 2) return res.status(400).json({ error: 'Enter the worker name' });
      try {
        const r = await query('INSERT INTO workers (name, role, phone) VALUES ($1,$2,$3) RETURNING id, name, role, phone, active', [name, ROLES.includes(b.role) ? b.role : 'salesperson', phone]);
        return res.status(201).json({ worker: r.rows[0] });
      } catch (e) { if (e.code === '23505') return res.status(409).json({ error: 'A worker with this name already exists' }); throw e; }
    }
    if (req.method === 'PATCH') {
      const sets = [], vals = [Number(b.id)];
      if (typeof b.active === 'boolean') { vals.push(b.active); sets.push(`active=$${vals.length}`); }
      if (typeof b.name === 'string' && b.name.trim().length >= 2) { vals.push(b.name.trim().replace(/\s+/g, ' ').slice(0, 60)); sets.push(`name=$${vals.length}`); }
      if (typeof b.phone === 'string') { vals.push(b.phone.replace(/[^\d+]/g, '').slice(0, 15) || null); sets.push(`phone=$${vals.length}`); }
      if (b.role && ROLES.includes(b.role)) { vals.push(b.role); sets.push(`role=$${vals.length}`); }
      if (!sets.length) return res.status(400).json({ error: 'Nothing to change' });
      try {
        const r = await query(`UPDATE workers SET ${sets.join(', ')} WHERE id=$1 RETURNING id, name, role, phone, active`, vals);
        return r.rows[0] ? res.json({ worker: r.rows[0] }) : res.status(404).json({ error: 'Worker not found' });
      } catch (e) { if (e.code === '23505') return res.status(409).json({ error: 'A worker with this name already exists' }); throw e; }
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (e) { console.error(e); res.status(500).json({ error: errMsg(e) }); }
}
