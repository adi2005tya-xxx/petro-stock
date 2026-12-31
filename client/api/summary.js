import { query, init, errMsg } from './_lib/db.js';
import { authed } from './_lib/auth.js';

export default async function handler(req, res) {
  const user = authed(req, res, ['stock', 'ledger', 'owner']); if (!user) return;
  try {
    await init();
    const today = `(created_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date`;
    const r = await query(`
      SELECT
        COALESCE(SUM(amount) FILTER (WHERE kind='debt' AND NOT voided AND ${today}),0)::float8 AS debt_today,
        COALESCE(SUM(litres) FILTER (WHERE kind='debt' AND NOT voided AND ${today}),0)::float8 AS debt_litres_today,
        COALESCE(SUM(amount) FILTER (WHERE kind='payment' AND method='cash' AND NOT voided AND ${today}),0)::float8 AS cash_today,
        COALESCE(SUM(amount) FILTER (WHERE kind='payment' AND method='online' AND NOT voided AND ${today}),0)::float8 AS online_today,
        COALESCE(SUM(CASE WHEN voided THEN 0 WHEN kind='debt' THEN amount ELSE -amount END),0)::float8 AS outstanding
      FROM ledger`);
    res.json(r.rows[0]);
  } catch (e) { console.error(e); res.status(500).json({ error: errMsg(e) }); }
}
