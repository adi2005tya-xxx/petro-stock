import { query, init, errMsg, balanceOf } from './_lib/db.js';
import { authed } from './_lib/auth.js';

const COLS = `id, customer_id, kind, fuel, litres::float8 AS litres, rate::float8 AS rate, amount::float8 AS amount,
  method, vehicle, note, by_role, voided, void_reason, created_at`;

// who may add what
function canCreate(role, kind, method) {
  if (role === 'ledger') return true;                       // manager B: everything
  if (role === 'stock') return kind === 'debt';             // manager A: debt
  if (role === 'sales') return kind === 'debt' || (kind === 'payment' && method === 'online');   // sales: debt + online payments only
  return false;
}
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

export default async function handler(req, res) {
  const user = authed(req, res); if (!user) return;
  try {
    await init();

    if (req.method === 'GET') {                              // one customer's history
      if (user.role === 'sales') return res.status(403).json({ error: 'Your role cannot do this' });
      const cid = Number(req.query.customer);
      if (!cid) return res.status(400).json({ error: 'customer is required' });
      const r = await query(`SELECT ${COLS} FROM ledger WHERE customer_id=$1 ORDER BY created_at DESC, id DESC LIMIT 200`, [cid]);
      return res.json({ entries: r.rows, balance: await balanceOf(cid) });
    }

    if (req.method === 'POST') {                             // add a debt or a payment
      const b = req.body || {};
      const cid = Number(b.customer_id), kind = b.kind, amount = num(b.amount);
      if (!cid) return res.status(400).json({ error: 'Choose a customer' });
      if (kind !== 'debt' && kind !== 'payment') return res.status(400).json({ error: 'Invalid entry type' });
      if (!(amount > 0 && amount <= 1_000_000)) return res.status(400).json({ error: 'Enter a valid amount' });
      const method = kind === 'payment' ? (b.method === 'cash' ? 'cash' : 'online') : null;
      if (!canCreate(user.role, kind, method)) return res.status(403).json({ error: 'Your role cannot add this' });
      const litres = kind === 'debt' ? num(b.litres) : null, rate = kind === 'debt' ? num(b.rate) : null;
      const fuel = kind === 'debt' && ['Petrol', 'Diesel'].includes(b.fuel) ? b.fuel : null;
      const clientId = typeof b.client_id === 'string' && b.client_id.length <= 64 ? b.client_id : null;
      let entry, duplicate = false;
      try {
        const ins = await query(
          `INSERT INTO ledger (customer_id, kind, fuel, litres, rate, amount, method, vehicle, note, by_role, client_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           ON CONFLICT (client_id) DO NOTHING RETURNING ${COLS}`,
          [cid, kind, fuel, litres, rate, amount, method, String(b.vehicle || '').slice(0, 20) || null, String(b.note || '').slice(0, 200) || null, user.role, clientId]);
        entry = ins.rows[0];
      } catch (e) {
        if (e.code === '23503') return res.status(400).json({ error: 'Unknown customer' });
        throw e;
      }
      if (!entry) {                                          // same request sent twice (e.g. retry after bad signal): return the original
        entry = (await query(`SELECT ${COLS} FROM ledger WHERE client_id=$1`, [clientId])).rows[0];
        duplicate = true;
      }
      return res.status(duplicate ? 200 : 201).json({ entry, balance: await balanceOf(cid), duplicate });
    }

    if (req.method === 'PATCH') {                            // undo (creator, 90 s) or void (manager B)
      const { id, reason, undo } = req.body || {};
      const row = (await query(`SELECT id, customer_id, by_role, voided, (created_at > now() - interval '90 seconds') AS fresh FROM ledger WHERE id=$1`, [Number(id)])).rows[0];
      if (!row) return res.status(404).json({ error: 'Entry not found' });
      let why;
      if (undo) {
        if (row.by_role !== user.role || !row.fresh) return res.status(403).json({ error: 'Undo time is over. Ask the ledger manager to void it.' });
        why = 'Undone by ' + user.role;
      } else {
        if (user.role !== 'ledger') return res.status(403).json({ error: 'Only the ledger manager can void entries' });
        why = String(reason || '').trim();
        if (why.length < 3) return res.status(400).json({ error: 'Give a reason' });
      }
      if (!row.voided) await query('UPDATE ledger SET voided=true, void_reason=$2, voided_at=now() WHERE id=$1', [row.id, why.slice(0, 200)]);
      return res.json({ ok: true, balance: await balanceOf(row.customer_id) });
    }

    res.status(405).json({ error: 'Method not allowed' });
  } catch (e) { console.error(e); res.status(500).json({ error: errMsg(e) }); }
}
