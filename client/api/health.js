import { query, init, errMsg, dbConfig } from './_lib/db.js';

// Open /api/health in a browser to check the database connection. Shows host/port only, never the password.
// This one function also serves Rojmel and the pump <-> Rojmel link (the Vercel project is at its function limit). The link signs the RAW body,
// so Vercel's automatic body parsing is off here and the body is read and parsed below.
export const config = { api: { bodyParser: false } };
const BODY_MAX = 4 * 1024 * 1024, SYNC_MAX = 256 * 1024;
async function prepareBody(req, res) {
  if (req.rawBody !== undefined || req.method === 'GET' || req.method === 'HEAD' || typeof req.on !== 'function' || req.body !== undefined) return true;
  const limit = req.query && req.query.sync !== undefined ? SYNC_MAX : BODY_MAX; const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) { res.status(413).json({ error: 'Body too large' }); return false; } chunks.push(c); }
  req.rawBody = Buffer.concat(chunks);
  if (req.rawBody.length && /json/.test(String(req.headers['content-type'] || ''))) { try { req.body = JSON.parse(req.rawBody.toString('utf8')); } catch { /* the handler decides what an unreadable body means */ } }
  return true;
}

export default async function handler(req, res) {
  if (!(await prepareBody(req, res))) return;
  const q = req.query || {};
  if (q.sync !== undefined || q.conn !== undefined || q.cron !== undefined) return (await import('./_lib/sync/router.js')).default(req, res);
  // /api/health?rojmel=1 serves the separate Rojmel cash book
  if (q.rojmel !== undefined) {
    await (await import('./_lib/rojmel.js')).default(req, res);
    if (!globalThis.__queryOverride) { try { await (await import('./_lib/sync/router.js')).tickAll(); } catch { /* retries are best effort */ } }   // after the answer is sent
    return;
  }
  const cfg = dbConfig();
  const target = cfg ? `${cfg.host}:${cfg.port}` : null;
  const user = cfg ? cfg.user : null;
  const out = { database_url_set: !!process.env.DATABASE_URL, url_parsed: !!cfg, target, user, gemini_key_set: !!process.env.GEMINI_API_KEY,
    pin_mode: ['PIN_SALES', 'PIN_STOCK', 'PIN_LEDGER'].some((k) => process.env[k]) };
  if (!out.database_url_set) return res.status(500).json({ ...out, ok: false, error: 'DATABASE_URL is not set' });
  if (target && /\.supabase\.co:/.test(target)) out.warning = 'This host is not the Supabase pooler. Vercel needs the Transaction pooler string: host like aws-0-<region>.pooler.supabase.com, port 6543, user postgres.<project-ref>.';
  try { await init(); const r = await query('SELECT count(*)::int AS customers FROM customers'); res.json({ ...out, ok: true, customers: r.rows[0].customers }); }
  catch (e) { res.status(500).json({ ...out, ok: false, error: errMsg(e) }); }
}
