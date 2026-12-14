import { query, init, errMsg } from './_lib/db.js';
import { authed } from './_lib/auth.js';
import { TANKS } from '../shared/pump.js';

// Dip chart per tank: rows of (dip, litres). The app looks a dip up and fills the gaps between rows.
export default async function handler(req, res) {
  const user = authed(req, res, ['stock', 'ledger']); if (!user) return;
  try {
    await init();
    if (req.method === 'GET') {
      const r = await query('SELECT tank, dip::float8 AS dip, litres::float8 AS litres FROM dip_charts ORDER BY tank, dip');
      const charts = {}; for (const t of TANKS) charts[t.id] = [];
      for (const row of r.rows) (charts[row.tank] ||= []).push([row.dip, row.litres]);
      return res.json({ charts });
    }
    if (req.method === 'POST') {
      const { tank, text } = req.body || {};
      if (!TANKS.some((t) => t.id === tank)) return res.status(400).json({ error: 'Unknown tank' });
      const rows = new Map();
      for (const line of String(text || '').split(/\r?\n/)) {
        const nums = line.replace(/,/g, ' ').trim().split(/[\s;\t]+/).filter(Boolean);
        if (!nums.length) continue;
        const [d, l] = nums.map(Number);
        if (nums.length < 2 || !Number.isFinite(d) || !Number.isFinite(l) || d < 0 || l < 0) { if (/^[a-z]/i.test(line.trim())) continue; return res.status(400).json({ error: `Cannot read this line: "${line.trim().slice(0, 40)}"` }); }
        rows.set(d, l);
      }
      if (rows.size < 2) return res.status(400).json({ error: 'Paste at least 2 rows: dip and litres on each line' });
      if (rows.size > 3000) return res.status(400).json({ error: 'Too many rows (max 3000)' });
      const sorted = [...rows.entries()].sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < sorted.length; i++) if (sorted[i][1] < sorted[i - 1][1]) return res.status(400).json({ error: `Litres go DOWN at dip ${sorted[i][0]}. Check the chart.` });
      await query('DELETE FROM dip_charts WHERE tank=$1', [tank]);
      for (let i = 0; i < sorted.length; i += 200) {
        const part = sorted.slice(i, i + 200), vals = [tank];
        const ph = part.map(([d, l]) => { vals.push(d, l); return `($1,$${vals.length - 1},$${vals.length})`; });
        await query(`INSERT INTO dip_charts (tank, dip, litres) VALUES ${ph.join(',')}`, vals);
      }
      return res.json({ ok: true, rows: sorted.length });
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (e) { console.error(e); res.status(500).json({ error: errMsg(e) }); }
}
