import { query } from './db.js';

// Cash count: a standalone record of cash counted by the manager or the owner (a note counter). It is NOT connected to any shift calculation.
export const DENOMS = [500, 200, 100, 50, 20, 10];
const r2 = (n) => Math.round(n * 100) / 100;
const bad = (status, message) => Object.assign(new Error(message), { status });

// The total is always worked out here from the notes; the figure the phone shows is never trusted.
export function countTotal(input) {
  const d = input && typeof input === 'object' ? input : {};
  const out = {}; let total = 0;
  for (const v of DENOMS) {
    const n = Number(d[v] ?? 0);
    if (!Number.isInteger(n) || n < 0 || n > 99999) throw bad(400, `Enter a whole number of ₹${v} notes`);
    if (n) { out[v] = n; total += n * v; }
  }
  const coins = Number(d.coins ?? 0);
  if (!(coins >= 0 && coins < 1e7)) throw bad(400, 'Enter the coins as an amount');
  if (coins) { out.coins = r2(coins); total += r2(coins); }
  total = r2(total);
  if (!(total > 0)) throw bad(400, 'Count some cash first');
  if (total >= 1e8) throw bad(400, 'That total is too large');
  return { denominations: out, total };
}

const istDay = (col = 'created_at') => `to_char(${col} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`;
const COLS = `id, ${istDay()} AS day, created_at, given_by_worker_id, given_by_customer_id, given_by_name, counted_by_user_id, counted_by_name, denominations, total::float8 AS total, note, cancelled_at, cancelled_by, cancel_reason, entry_id, entry_text`;
const mine = (user, r) => (user.uid && r.counted_by_user_id ? Number(user.uid) === Number(r.counted_by_user_id) : String(r.counted_by_name || '') === String(user.name || ''));
const today = async () => (await query(`SELECT ${istDay('now()')} AS d`)).rows[0].d;
const present = async (user, r) => ({ ...r, can_cancel: !r.cancelled_at && (user.role === 'owner' || (mine(user, r) && r.day === (await today()))) });

// who can be picked: the people on the running shift first, then every active worker
export async function ccMeta(currentNames, user) {
  const workers = (await query('SELECT id, name FROM workers WHERE active ORDER BY lower(name)')).rows;
  const customers = user && user.role === 'owner' ? (await query('SELECT id, name FROM customers ORDER BY lower(name) LIMIT 500')).rows : undefined;       // only the owner can record cash from a creditor
  return { on_duty: currentNames || [], workers, ...(customers ? { customers } : {}) };
}

export async function ccEntry(user, b) {
  if (user.role !== 'owner') throw bad(403, 'Only the owner can do this');
  const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(Number.isInteger).slice(0, 200);
  const text = String(b.text || '').slice(0, 120);
  if (!ids.length || !text) throw bad(400, 'Nothing to link');
  await query('UPDATE cash_counts SET entry_id=$1, entry_text=$2 WHERE id = ANY($3::int[])', [Number(b.entry_id) || null, text, ids]);
  return { ok: true };
}

export async function ccAdd(user, b) {
  const { denominations, total } = countTotal(b.denominations);
  const clientId = typeof b.client_id === 'string' && b.client_id.length >= 8 && b.client_id.length <= 64 ? b.client_id : null;
  let wid = null, name = String(b.given_by_name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (user.role === 'sales') {                                              // a worker counts their own cash: their own name, nobody else's
    name = String(user.name || '').trim().slice(0, 40);
    const w = (await query('SELECT id FROM workers WHERE lower(name) = lower($1) LIMIT 1', [name])).rows[0]; wid = w ? w.id : null;
  } else if (b.given_by_worker_id) {
    const w = (await query('SELECT id, name FROM workers WHERE id=$1', [Number(b.given_by_worker_id)])).rows[0];
    if (!w) throw bad(400, 'Unknown worker');
    wid = w.id; name = w.name;
  }
  let cid = null;
  if (b.given_by_customer_id) {
    if (user.role !== 'owner') throw bad(403, 'Only the owner can record cash from a creditor');
    const c = (await query('SELECT id, name FROM customers WHERE id=$1', [Number(b.given_by_customer_id)])).rows[0]; if (!c) throw bad(400, 'Unknown creditor');
    cid = c.id; name = String(c.name).slice(0, 40);
  }
  if (name.length < 2) throw bad(400, 'Say who gave the cash');
  const note = String(b.note || '').trim().slice(0, 100) || null;
  const ins = await query(
    `INSERT INTO cash_counts (pump_id, client_id, given_by_worker_id, given_by_customer_id, given_by_name, counted_by_user_id, counted_by_name, denominations, total, note, owner_only)
     VALUES ($1,$2,$3,$10,$4,$5,$6,$7::jsonb,$8,$9,$11) ON CONFLICT (client_id) DO NOTHING RETURNING ${COLS}`,
    [user.pump || null, clientId, wid, name, user.uid || null, user.name ? String(user.name).slice(0, 60) : null, JSON.stringify(denominations), total, note, cid, user.role === 'owner']);
  let row = ins.rows[0], duplicate = false;
  if (!row) { duplicate = true; row = (await query(`SELECT ${COLS} FROM cash_counts WHERE client_id=$1`, [clientId])).rows[0]; }       // the same count sent twice (a retry after a bad signal): the first one stands
  return { record: await present(user, row), duplicate };
}

export async function ccCancel(user, b) {
  const reason = String(b.reason || '').trim().slice(0, 200);
  if (reason.length < 3) throw bad(400, 'Give a reason for cancelling');
  const r = (await query(`SELECT ${COLS} FROM cash_counts WHERE id=$1`, [Number(b.id)])).rows[0];
  if (!r) throw bad(404, 'Record not found');
  if (r.cancelled_at) throw bad(409, 'Already cancelled');
  if (!(user.role === 'owner' || (mine(user, r) && r.day === (await today())))) throw bad(403, 'Only the person who saved it (the same day) or the owner can cancel this');
  const u = (await query(`UPDATE cash_counts SET cancelled_at=now(), cancelled_by=$2, cancel_reason=$3 WHERE id=$1 RETURNING ${COLS}`, [r.id, user.name || user.role, reason])).rows[0];
  return { record: await present(user, u) };
}

// the owner sees everything (filter by dates and name); a manager sees only their own counts of today, so a wrong one can be cancelled
export async function ccList(user, q) {
  const where = [], vals = [];
  if (user.pump) { vals.push(user.pump); where.push(`(pump_id = $${vals.length} OR pump_id IS NULL)`); }
  if (user.role === 'owner') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.from || '')) { vals.push(q.from); where.push(`${istDay()} >= $${vals.length}`); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.to || '')) { vals.push(q.to); where.push(`${istDay()} <= $${vals.length}`); }
    const by = String(q.by || '').trim().slice(0, 40);
    if (by) { vals.push('%' + by.toLowerCase() + '%'); where.push(`lower(counted_by_name) LIKE $${vals.length}`); }
    const nm = String(q.name || '').trim().slice(0, 40);
    if (nm) { vals.push('%' + nm.toLowerCase() + '%'); where.push(`lower(given_by_name) LIKE $${vals.length}`); }
  } else {
    where.push('NOT owner_only');                                      // a manager never sees a count the owner added
    vals.push(await today()); where.push(`${istDay()} = $${vals.length}`);
    if (user.uid) { vals.push(Number(user.uid)); where.push(`counted_by_user_id = $${vals.length}`); } else { vals.push(String(user.name || '')); where.push(`counted_by_name = $${vals.length}`); }
  }
  const rows = (await query(`SELECT ${COLS} FROM cash_counts ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC, id DESC LIMIT 500`, vals)).rows;
  return { records: await Promise.all(rows.map((r) => present(user, r))) };
}
