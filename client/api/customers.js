import { query, init, errMsg, syncCreditExclusions } from './_lib/db.js';
import { authed } from './_lib/auth.js';

// small JPEG thumbnail sent as a data URL (the app shrinks it to ~128px first)
const validPhoto = (p) => typeof p === 'string' && p.length <= 60000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p);

export default async function handler(req, res) {
  const user = authed(req, res); if (!user) return;
  try {
    await init();
    // WhatsApp message templates the owner designs: several per kind, one of them in use (none = the built-in message)
    const TPL = 'SELECT id, kind, name, body, active FROM msg_templates ORDER BY kind, id';
    // the names of accounts that are not for credit (like "MS Testing"): the owner keeps this list
    if (req.method === 'GET' && req.query && req.query.exclusions) return res.json({ names: (await query('SELECT name FROM credit_exclusions ORDER BY lower(name)')).rows.map((r) => r.name) });
    if (req.method === 'POST' && ['exclusion_add', 'exclusion_remove'].includes((req.body || {}).action)) {
      if (user.role !== 'owner') return res.status(403).json({ error: 'Only the owner can change this list' });
      const nm = String(req.body.name || '').trim().replace(/\s+/g, ' ').slice(0, 60); if (nm.length < 2) return res.status(400).json({ error: 'Write the account name' });
      if (req.body.action === 'exclusion_add') await query('INSERT INTO credit_exclusions (name_lower, name) VALUES ($1,$2) ON CONFLICT (name_lower) DO UPDATE SET name=EXCLUDED.name', [nm.toLowerCase(), nm]);
      else await query('DELETE FROM credit_exclusions WHERE name_lower=$1', [nm.toLowerCase()]);
      await syncCreditExclusions();
      return res.json({ names: (await query('SELECT name FROM credit_exclusions ORDER BY lower(name)')).rows.map((r) => r.name) });
    }
    if (req.method === 'GET' && req.query && req.query.templates) return res.json({ templates: (await query(TPL)).rows });
    if (req.method === 'POST' && (req.body || {}).action && String(req.body.action).startsWith('template_')) {
      if (user.role !== 'owner') return res.status(403).json({ error: 'Only the owner can design message templates' });
      const b = req.body, kind = b.kind === 'payment' ? 'payment' : 'statement';
      if (b.action === 'template_save') {
        const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 60), body = String(b.body || '').replace(/\r\n/g, '\n').trim().slice(0, 3000);
        if (name.length < 2) return res.status(400).json({ error: 'Give the template a name' });
        if (body.length < 5) return res.status(400).json({ error: 'The message is empty' });
        if (b.id) { const r = await query('UPDATE msg_templates SET name=$2, body=$3, updated_by=$4, updated_at=now() WHERE id=$1 RETURNING id', [Number(b.id), name, body, user.name || 'owner']); if (!r.rows[0]) return res.status(404).json({ error: 'Template not found' }); }
        else await query('INSERT INTO msg_templates (kind, name, body, updated_by) VALUES ($1,$2,$3,$4)', [kind, name, body, user.name || 'owner']);
      } else if (b.action === 'template_use') {              // id = use this one; no id = go back to the built-in message of this kind
        await query('UPDATE msg_templates SET active=false WHERE kind=$1', [kind]);
        if (b.id) { const r = await query('UPDATE msg_templates SET active=true WHERE id=$1 AND kind=$2 RETURNING id', [Number(b.id), kind]); if (!r.rows[0]) return res.status(404).json({ error: 'Template not found' }); }
      } else if (b.action === 'template_delete') await query('DELETE FROM msg_templates WHERE id=$1', [Number(b.id)]);
      else return res.status(400).json({ error: 'Unknown action' });
      return res.json({ templates: (await query(TPL)).rows });
    }
    if (req.method === 'GET') {
      // most-used customers first (last 30 days), so the quick-pick buttons are the right ones
      const r = await query(`
        SELECT c.id, c.name, c.phone, c.photo, c.hidden AS no_credit, ${user.role === 'owner' ? 'c.pinned_owner' : 'c.pinned_manager'} AS pinned,
          COALESCE(SUM(CASE WHEN l.voided THEN 0 WHEN l.kind='debt' THEN l.amount ELSE -l.amount END),0)::float8 AS balance,
          COUNT(l.id) FILTER (WHERE NOT l.voided AND l.created_at > now() - interval '30 days')::int AS recent,
          MAX(l.created_at) AS last_at,
          (SELECT COALESCE(json_agg(json_build_object('fuel', x.fuel, 'in', x.entered_in)), '[]'::json) FROM (SELECT fuel, entered_in FROM ledger WHERE customer_id = c.id AND kind = 'debt' AND NOT voided ORDER BY created_at DESC, id DESC LIMIT 5) x) AS last5
        FROM customers c LEFT JOIN ledger l ON l.customer_id = c.id
        GROUP BY c.id ORDER BY last_at DESC NULLS LAST, lower(c.name)`);
      return res.json({ customers: r.rows });
    }
    if (req.method === 'POST') {
      if (user.role !== 'owner' && user.role !== 'ledger') return res.status(403).json({ error: 'Only the manager or the owner can add a customer' });
      const name = String((req.body || {}).name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
      const phone = String((req.body || {}).phone || '').replace(/[^\d+]/g, '').slice(0, 15) || null;
      const photoIn = (req.body || {}).photo;
      if (photoIn && !validPhoto(photoIn)) return res.status(400).json({ error: 'Invalid photo' });
      if (name.length < 2) return res.status(400).json({ error: 'Enter the customer name' });
      try {
        const r = await query('INSERT INTO customers (name, phone, photo, hidden) VALUES ($1,$2,$3, lower(btrim($1)) IN (SELECT name_lower FROM credit_exclusions)) RETURNING id, name, phone, photo, hidden AS no_credit', [name, phone, photoIn || null]);
        return res.status(201).json({ customer: { ...r.rows[0], balance: 0, recent: 0 } });
      } catch (e) {
        if (e.code === '23505') return res.status(409).json({ error: 'A customer with this name already exists' });
        throw e;
      }
    }
    if (req.method === 'PATCH' && typeof (req.body || {}).pinned === 'boolean') {        // pin a customer: the owner is reminded of pinned customers whenever the credit section opens
      if (!['owner', 'ledger'].includes(user.role)) return res.status(403).json({ error: 'Only the owner or the ledger manager can pin' });
      const col = user.role === 'owner' ? 'pinned_owner' : 'pinned_manager';                 // the owner's pins and the managers' pins are separate
      const r = await query(`UPDATE customers SET ${col}=$2 WHERE id=$1 RETURNING id`, [Number((req.body || {}).id), (req.body || {}).pinned]);
      return r.rows[0] ? res.json({ ok: true }) : res.status(404).json({ error: 'Customer not found' });
    }
    if (req.method === 'PATCH') {                              // set or replace a customer's photo
      if (user.role === 'sales') return res.status(403).json({ error: 'Only the manager or owner can change a photo' });
      const { id, photo } = req.body || {};
      if (!validPhoto(photo)) return res.status(400).json({ error: 'Invalid photo' });
      const r = await query('UPDATE customers SET photo=$2 WHERE id=$1 RETURNING id', [Number(id), photo]);
      if (!r.rows[0]) return res.status(404).json({ error: 'Customer not found' });
      return res.json({ ok: true });
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (e) { console.error(e); res.status(500).json({ error: errMsg(e) }); }
}
