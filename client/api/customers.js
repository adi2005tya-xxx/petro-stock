import { query, init, errMsg } from './_lib/db.js';
import { authed } from './_lib/auth.js';

export default async function handler(req, res) {
  const user = authed(req, res); if (!user) return;
  try {
    await init();
    if (req.method === 'GET') {
      // most-used customers first (last 30 days), so the quick-pick buttons are the right ones
      const r = await query(`
        SELECT c.id, c.name, c.phone,
          COALESCE(SUM(CASE WHEN l.voided THEN 0 WHEN l.kind='debt' THEN l.amount ELSE -l.amount END),0)::float8 AS balance,
          COUNT(l.id) FILTER (WHERE NOT l.voided AND l.created_at > now() - interval '30 days')::int AS recent,
          MAX(l.created_at) AS last_at
        FROM customers c LEFT JOIN ledger l ON l.customer_id = c.id
        GROUP BY c.id ORDER BY recent DESC, last_at DESC NULLS LAST, lower(c.name)`);
      return res.json({ customers: r.rows });
    }
    if (req.method === 'POST') {
      const name = String((req.body || {}).name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
      const phone = String((req.body || {}).phone || '').replace(/[^\d+]/g, '').slice(0, 15) || null;
      if (name.length < 2) return res.status(400).json({ error: 'Enter the customer name' });
      try {
        const r = await query('INSERT INTO customers (name, phone) VALUES ($1,$2) RETURNING id, name, phone', [name, phone]);
        return res.status(201).json({ customer: { ...r.rows[0], balance: 0, recent: 0 } });
      } catch (e) {
        if (e.code === '23505') return res.status(409).json({ error: 'A customer with this name already exists' });
        throw e;
      }
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (e) { console.error(e); res.status(500).json({ error: errMsg(e) }); }
}
