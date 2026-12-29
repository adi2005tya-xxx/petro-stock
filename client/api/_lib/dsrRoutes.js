import { query } from './db.js';
import { buildDsr } from './dsr.js';

// Daily Sales Report endpoints. Owner only, checked here on the server; the saved column layout belongs to this owner and this pump.
export default async function dsrRoutes(req, res, user) {
  if (user.role !== 'owner') return res.status(403).json({ error: 'Only the owner can open the Daily Sales Report' });
  const owner = String(user.uid || 'owner'), pump = Number(user.pump) || 0;
  try {
    if (req.method === 'GET' && req.query.dsr_layout) {
      const r = await query('SELECT product, layout FROM dsr_layouts WHERE pump_id=$1 AND owner_key=$2', [pump, owner]);
      return res.json({ layouts: Object.fromEntries(r.rows.map((x) => [x.product, x.layout])) });
    }
    if (req.method === 'POST') {
      const b = req.body || {}; const product = String(b.product || '').slice(0, 30);
      if (!product) return res.status(400).json({ error: 'Choose the product' });
      if (b.layout === null) { await query('DELETE FROM dsr_layouts WHERE pump_id=$1 AND owner_key=$2 AND product=$3', [pump, owner, product]); return res.json({ ok: true }); }
      const L = b.layout || {};
      const clean = { order: (Array.isArray(L.order) ? L.order : []).map(String).slice(0, 80), hidden: (Array.isArray(L.hidden) ? L.hidden : []).map(String).slice(0, 80),
        widths: Object.fromEntries(Object.entries(L.widths || {}).slice(0, 80).map(([k, v]) => [String(k), Math.max(40, Math.min(400, Number(v) || 0))])) };
      await query('INSERT INTO dsr_layouts (pump_id, owner_key, product, layout) VALUES ($1,$2,$3,$4::jsonb) ON CONFLICT (pump_id, owner_key, product) DO UPDATE SET layout=EXCLUDED.layout, updated_at=now()', [pump, owner, product, JSON.stringify(clean)]);
      return res.json({ ok: true });
    }
    const m = /^(\d{4})-(\d{2})$/.exec(String(req.query.dsr));
    if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return res.status(400).json({ error: 'Choose a month' });
    return res.json(await buildDsr(Number(m[1]), Number(m[2])));
  } catch (e) { console.error(e); return res.status(500).json({ error: e.message || 'Could not build the report' }); }
}
