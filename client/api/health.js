import { query, init, errMsg } from './_lib/db.js';

// Open /api/health in a browser to check the database connection. Shows host/port only, never the password.
export default async function handler(req, res) {
  let target = null;
  try { const u = new URL(process.env.DATABASE_URL); target = `${u.hostname}:${u.port || '5432'}`; } catch { /* missing or malformed */ }
  const out = { database_url_set: !!process.env.DATABASE_URL, target, gemini_key_set: !!process.env.GEMINI_API_KEY,
    pin_mode: ['PIN_SALES', 'PIN_STOCK', 'PIN_LEDGER'].some((k) => process.env[k]) };
  if (!out.database_url_set) return res.status(500).json({ ...out, ok: false, error: 'DATABASE_URL is not set' });
  if (target && /\.supabase\.co:/.test(target)) out.warning = 'This host is not the Supabase pooler. Vercel needs the Transaction pooler string: host like aws-0-<region>.pooler.supabase.com, port 6543, user postgres.<project-ref>.';
  try { await init(); const r = await query('SELECT count(*)::int AS customers FROM customers'); res.json({ ...out, ok: true, customers: r.rows[0].customers }); }
  catch (e) { res.status(500).json({ ...out, ok: false, error: errMsg(e) }); }
}
