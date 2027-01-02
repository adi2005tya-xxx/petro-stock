import { query, init, errMsg, balanceOf } from './_lib/db.js';
import { authed } from './_lib/auth.js';

const COLS = `id, customer_id, kind, fuel, litres::float8 AS litres, rate::float8 AS rate, amount::float8 AS amount,
  method, vehicle, note, by_role, by_name, voided, void_reason, created_at, (photo IS NOT NULL) AS has_photo, (photo2 IS NOT NULL) AS has_photo2, (notified_at IS NOT NULL) AS notified`;
const validPhoto = (p) => typeof p === 'string' && p.length <= 400000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p);

// who may add what
function canCreate(role, kind, method) {
  if (role === 'owner') return true;                        // only the owner takes money from the creditors (payments)
  if (role === 'ledger' || role === 'stock' || role === 'sales') return kind === 'debt';   // everyone else can only add credit sales
  return false;
}
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

export default async function handler(req, res) {
  const user = authed(req, res); if (!user) return;
  try {
    await init();

    if (req.method === 'GET') {                              // one customer's history
      if (req.query.mine) {                                  // the entries this person added in the last two shifts (and not yet in a shift)
        const r = await query(`SELECT l.id, l.customer_id, c.name, l.kind, l.fuel, (sh.status = 'locked') AS closed, l.litres::float8 AS litres, l.amount::float8 AS amount, l.note, l.created_at, (l.confirmed_at IS NOT NULL) AS confirmed
          FROM ledger l JOIN customers c ON c.id = l.customer_id LEFT JOIN shifts sh ON sh.id = l.shift_id
          WHERE NOT l.voided AND (($3::boolean) OR (l.by_uid IS NOT NULL AND l.by_uid = $1) OR (l.by_uid IS NULL AND l.by_name = $2))
            AND (l.shift_id IN (SELECT id FROM shifts ORDER BY shift_date DESC, shift_no DESC LIMIT 2) OR (l.shift_id IS NULL AND l.created_at > now() - interval '48 hours'))
          ORDER BY l.created_at DESC, l.id DESC LIMIT 100`, [user.uid || null, user.name ? String(user.name).slice(0, 60) : null, user.role !== 'sales']);        // the manager and the owner see everybody's recent entries, a salesperson only their own
        return res.json({ entries: r.rows });
      }
      if (user.role === 'sales') return res.status(403).json({ error: 'Your role cannot do this' });
      if (req.query.photo) {                                 // the picture taken with one entry
        const r = (await query(req.query.n === '2' ? 'SELECT photo2 AS photo FROM ledger WHERE id=$1' : 'SELECT photo FROM ledger WHERE id=$1', [Number(req.query.photo)])).rows[0];
        return r && r.photo ? res.json({ photo: r.photo }) : res.status(404).json({ error: 'No photo' });
      }
      const cid = Number(req.query.customer);
      if (!cid) return res.status(400).json({ error: 'customer is required' });
      const r = await query(`SELECT ${COLS} FROM ledger WHERE customer_id=$1 ORDER BY created_at DESC, id DESC LIMIT 200`, [cid]);
      return res.json({ entries: r.rows, balance: await balanceOf(cid) });
    }

    if (req.method === 'POST') {                             // add a debt or a payment
      const b = req.body || {};
      const cid = Number(b.customer_id), kind = b.kind, amount = num(b.amount);
      if (!cid) return res.status(400).json({ error: 'Choose a customer' });
      if (kind === 'debt' && (await query('SELECT 1 FROM customers WHERE id=$1 AND hidden', [cid])).rows.length) return res.status(400).json({ error: 'This account is not for credit' });
      if (kind !== 'debt' && kind !== 'payment') return res.status(400).json({ error: 'Invalid entry type' });
      if (!(amount > 0 && amount <= 1_000_000)) return res.status(400).json({ error: 'Enter a valid amount' });
      const method = kind === 'payment' ? (b.method === 'cash' ? 'cash' : 'online') : null;
      if (!canCreate(user.role, kind, method)) return res.status(403).json({ error: 'Your role cannot add this' });
      const litres = kind === 'debt' ? num(b.litres) : null, rate = kind === 'debt' ? num(b.rate) : null;
      const fuel = kind === 'debt' && ['Petrol', 'Diesel'].includes(b.fuel) ? b.fuel : null;
      const enteredIn = kind === 'debt' && ['amount', 'litres'].includes(b.entered_in) ? b.entered_in : null;      // rupees or litres: remembered per customer
      if ((b.photo && !validPhoto(b.photo)) || (b.photo2 && !validPhoto(b.photo2))) return res.status(400).json({ error: 'Invalid photo' });
      const clientId = typeof b.client_id === 'string' && b.client_id.length <= 64 ? b.client_id : null;
      let entry, duplicate = false;
      try {
        const ins = await query(
          `INSERT INTO ledger (customer_id, kind, fuel, litres, rate, amount, method, vehicle, note, by_role, client_id, by_name, by_uid, entered_in, photo, photo2)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
           ON CONFLICT (client_id) DO NOTHING RETURNING ${COLS}`,
          [cid, kind, fuel, litres, rate, amount, method, String(b.vehicle || '').slice(0, 20) || null, String(b.note || '').slice(0, 200) || null, user.role, clientId, user.name ? String(user.name).slice(0, 60) : null, user.uid || null, enteredIn, b.photo || null, b.photo2 || null]);   // who gave it (the signed-in person)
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

    if (req.method === 'PATCH' && (req.body || {}).edit) {   // managers: correct a credit / payment entry (before its shift is closed). The old values are kept.
      if (!['stock', 'ledger', 'owner'].includes(user.role)) return res.status(403).json({ error: 'Your role cannot do this' });
      const b = req.body, e = b.edit;
      const row = (await query(`SELECT l.id, l.customer_id, l.kind, l.fuel, l.litres::float8 AS litres, l.rate::float8 AS rate, l.amount::float8 AS amount, l.method, l.note, l.voided,
          (l.shift_id IS NOT NULL AND s.status = 'locked') AS closed
        FROM ledger l LEFT JOIN shifts s ON s.id = l.shift_id WHERE l.id=$1`, [Number(b.id)])).rows[0];
      if (!row) return res.status(404).json({ error: 'Entry not found' });
      if (row.kind === 'payment' && user.role !== 'owner') return res.status(403).json({ error: 'Only the owner can change a payment' });
      if (row.voided) return res.status(409).json({ error: 'This entry was deleted' });
      if (row.closed) return res.status(409).json({ error: 'This entry is in a closed shift. Unlock the shift first.' });
      const amount = num(e.amount);
      if (!(amount > 0 && amount <= 1_000_000)) return res.status(400).json({ error: 'Enter a valid amount' });
      const next = { amount, note: String(e.note ?? row.note ?? '').slice(0, 200) || null, fuel: row.fuel, litres: row.litres, rate: row.rate, method: row.method };
      if (row.kind === 'debt') {
        if (e.fuel !== undefined) { if (!['Petrol', 'Diesel'].includes(e.fuel)) return res.status(400).json({ error: 'Choose Petrol or Diesel' }); next.fuel = e.fuel; }
        if (e.litres !== undefined) { const l = num(e.litres); if (l !== null && !(l >= 0)) return res.status(400).json({ error: 'Invalid litres' }); next.litres = l; }
        if (e.rate !== undefined) next.rate = num(e.rate);
      } else if (e.method !== undefined) next.method = e.method === 'cash' ? 'cash' : 'online';
      await query('UPDATE ledger SET amount=$2, note=$3, fuel=$4, litres=$5, rate=$6, method=$7, edited_at=now() WHERE id=$1', [row.id, next.amount, next.note, next.fuel, next.litres, next.rate, next.method]);
      await query('INSERT INTO ledger_edits (ledger_id, role, before, after) VALUES ($1,$2,$3::jsonb,$4::jsonb)', [row.id, user.role, JSON.stringify({ amount: row.amount, fuel: row.fuel, litres: row.litres, note: row.note, method: row.method }), JSON.stringify(next)]);
      return res.json({ ok: true, balance: await balanceOf(row.customer_id) });
    }

    if (req.method === 'PATCH' && (req.body || {}).notified === true) {     // the WhatsApp message for this entry was sent: the icon goes faint
      if (!['owner', 'ledger'].includes(user.role)) return res.status(403).json({ error: 'Only the owner or the ledger manager can send statements' });
      const r = await query('UPDATE ledger SET notified_at=COALESCE(notified_at, now()) WHERE id=$1 RETURNING id', [Number((req.body || {}).id)]);
      return r.rows[0] ? res.json({ ok: true }) : res.status(404).json({ error: 'Entry not found' });
    }
    if (req.method === 'PATCH' && (req.body || {}).restore === true) {       // Undo after a delete: the entry and the balance come back
      const row = (await query(`SELECT id, customer_id, kind, voided, void_reason, (voided_at > now() - interval '10 minutes') AS recent FROM ledger WHERE id=$1`, [Number((req.body || {}).id)])).rows[0];
      if (!row) return res.status(404).json({ error: 'Entry not found' });
      if (!(user.role === 'owner' || (user.role === 'ledger' && row.kind === 'debt'))) return res.status(403).json({ error: 'Your role cannot restore this entry' });
      if (!row.voided) return res.json({ ok: true, balance: await balanceOf(row.customer_id) });
      if (!row.recent) return res.status(409).json({ error: 'Too late to undo this delete' });
      await query('UPDATE ledger SET voided=false, void_reason=NULL, voided_at=NULL WHERE id=$1', [row.id]);
      await query('INSERT INTO ledger_edits (ledger_id, role, before, after) VALUES ($1,$2,$3::jsonb,$4::jsonb)', [row.id, user.role, JSON.stringify({ voided: true, void_reason: row.void_reason }), JSON.stringify({ voided: false, restored: true })]);
      return res.json({ ok: true, balance: await balanceOf(row.customer_id) });
    }
    if (req.method === 'PATCH') {                            // undo (creator, 90 s) or void (manager B)
      const { id, reason, undo } = req.body || {};
      const row = (await query(`SELECT l.id, l.customer_id, l.kind, l.by_role, l.voided, (l.created_at > now() - interval '90 seconds') AS fresh, (s.status = 'locked') AS closed FROM ledger l LEFT JOIN shifts s ON s.id = l.shift_id WHERE l.id=$1`, [Number(id)])).rows[0];
      if (!row) return res.status(404).json({ error: 'Entry not found' });
      let why;
      if (undo) {
        if (row.by_role !== user.role || !row.fresh) return res.status(403).json({ error: 'Undo time is over. Ask the ledger manager to delete it.' });
        why = 'Undone by ' + user.role;
      } else {
        const may = user.role === 'owner' || (['ledger', 'stock'].includes(user.role) && row.kind === 'debt');      // payments are voided only by the owner
        if (!may) return res.status(403).json({ error: row.kind === 'payment' ? 'Only the owner can delete a payment' : 'Only the ledger manager or the owner can delete entries' });
        if (row.closed && user.role !== 'owner') return res.status(409).json({ error: 'This entry is in a closed shift. Ask the owner.' });
        why = String(reason || '').trim() || ('Deleted by ' + user.role);                                        // a remark is welcome but not needed
      }
      if (!row.voided) await query('UPDATE ledger SET voided=true, void_reason=$2, voided_at=now() WHERE id=$1', [row.id, why.slice(0, 200)]);
      return res.json({ ok: true, balance: await balanceOf(row.customer_id) });
    }

    res.status(405).json({ error: 'Method not allowed' });
  } catch (e) { console.error(e); res.status(500).json({ error: errMsg(e) }); }
}
