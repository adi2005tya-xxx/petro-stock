import { query, init, errMsg } from './_lib/db.js';
import { authed } from './_lib/auth.js';

// Day-end statements: each customer's transactions for today (India time) and whether the manager has sent them on WhatsApp.
const TODAY = `(l.created_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date`;

export default async function handler(req, res) {
  const user = authed(req, res, ['stock', 'ledger']); if (!user) return;
  try {
    await init();
    if (req.method === 'GET') {
      const rows = (await query(`
        SELECT l.id, l.customer_id, l.kind, l.fuel, l.litres::float8 AS litres, l.amount::float8 AS amount, l.method, l.note,
               l.created_at, l.notified_at, c.name, c.phone, c.photo
        FROM ledger l JOIN customers c ON c.id = l.customer_id
        WHERE NOT l.voided AND NOT c.hidden AND ${TODAY}
        ORDER BY lower(c.name), l.created_at`)).rows;
      const bal = (await query(`
        SELECT l.customer_id, COALESCE(SUM(CASE WHEN l.kind='debt' THEN l.amount ELSE -l.amount END),0)::float8 AS balance
        FROM ledger l WHERE NOT l.voided AND l.customer_id IN (SELECT l2.customer_id FROM ledger l2 WHERE NOT l2.voided AND ${TODAY.replace(/\bl\./g, 'l2.')})
        GROUP BY l.customer_id`)).rows;
      const balance = Object.fromEntries(bal.map((b) => [b.customer_id, b.balance]));
      const byCust = new Map();
      for (const r of rows) {
        if (!byCust.has(r.customer_id)) byCust.set(r.customer_id, { customer_id: r.customer_id, name: r.name, phone: r.phone, photo: r.photo,
          balance: balance[r.customer_id] ?? 0, debt: 0, paid: 0, entries: [], pending: 0 });
        const c = byCust.get(r.customer_id);
        c.entries.push({ id: r.id, kind: r.kind, fuel: r.fuel, litres: r.litres, amount: r.amount, method: r.method, note: r.note, created_at: r.created_at });
        if (r.kind === 'debt') c.debt += r.amount; else c.paid += r.amount;
        if (!r.notified_at) c.pending++;
      }
      return res.json({ customers: [...byCust.values()] });
    }
    if (req.method === 'POST') {                              // manager confirms the message was sent
      const { customer_id, all } = req.body || {};
      if (!all && !Number(customer_id)) return res.status(400).json({ error: 'customer_id or all is required' });
      const r = all
        ? await query(`UPDATE ledger l SET notified_at = now() WHERE l.notified_at IS NULL AND NOT l.voided AND ${TODAY} RETURNING l.id`)
        : await query(`UPDATE ledger l SET notified_at = now() WHERE l.customer_id = $1 AND l.notified_at IS NULL AND NOT l.voided AND ${TODAY} RETURNING l.id`, [Number(customer_id)]);
      return res.json({ marked: r.rows.length });
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (e) { console.error(e); res.status(500).json({ error: errMsg(e) }); }
}
