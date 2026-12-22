import { query, init, errMsg } from './_lib/db.js';
import { useLayout } from './_lib/layout.js';
import { authed } from './_lib/auth.js';
import { TANKS } from '../shared/pump.js';

// Dip chart per tank: rows of (dip, litres). The app looks a dip up and fills the gaps between rows.
export default async function handler(req, res) {
  const user = authed(req, res, ['stock', 'ledger', 'owner']); if (!user) return;
  try {
    await init(); await useLayout(user);
    if (req.method === 'GET') {
      const r = await query('SELECT tank, dip::float8 AS dip, litres::float8 AS litres, diff::float8 AS diff FROM dip_charts ORDER BY tank, dip');
      const charts = {}; for (const t of TANKS) charts[t.id] = [];
      for (const row of r.rows) (charts[row.tank] ||= []).push([row.dip, row.litres, row.diff]);
      return res.json({ charts });
    }
    if (req.method === 'POST') {
      if (user.role !== 'owner') return res.status(403).json({ error: 'Only the owner can change the dip chart' });      // managers can read it for the dip step but not change it
      const { tank, text } = req.body || {};
      if (!TANKS.some((t) => t.id === tank)) return res.status(400).json({ error: 'Unknown tank' });
      const rows = new Map();                                          // dip -> [litres, diff|null]
      for (const line of String(text || '').split(/\r?\n/)) {
        const nums = line.replace(/,/g, ' ').trim().split(/[\s;\t]+/).filter(Boolean).map(Number);
        if (!nums.length || nums.some((n) => Number.isNaN(n))) { if (!line.trim() || /[a-z]/i.test(line)) continue; return res.status(400).json({ error: `Cannot read this line: "${line.trim().slice(0, 40)}"` }); }
        // "dip volume diff" (several blocks side by side are fine), or just "dip volume"
        const step = nums.length % 3 === 0 ? 3 : nums.length % 2 === 0 ? 2 : 0;
        if (!step) return res.status(400).json({ error: `Each line needs dip, volume and (optionally) diff: "${line.trim().slice(0, 40)}"` });
        for (let i = 0; i < nums.length; i += step) {
          const [d, l, df] = [nums[i], nums[i + 1], step === 3 ? nums[i + 2] : null];
          if (!(d >= 0 && l >= 0) || (df !== null && df < 0)) return res.status(400).json({ error: `Cannot read this line: "${line.trim().slice(0, 40)}"` });
          rows.set(d, [l, df]);
        }
      }
      if (rows.size < 2) return res.status(400).json({ error: 'Paste at least 2 rows: dip, volume (and diff) on each line' });
      if (rows.size > 3000) return res.status(400).json({ error: 'Too many rows (max 3000)' });
      const sorted = [...rows.entries()].sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < sorted.length; i++) if (sorted[i][1][0] < sorted[i - 1][1][0]) return res.status(400).json({ error: `Volume goes DOWN at dip ${sorted[i][0]}. Check the chart.` });
      await query('DELETE FROM dip_charts WHERE tank=$1', [tank]);
      for (let i = 0; i < sorted.length; i += 150) {
        const part = sorted.slice(i, i + 150), vals = [tank];
        const ph = part.map(([d, [l, df]]) => { vals.push(d, l, df); return `($1,$${vals.length - 2},$${vals.length - 1},$${vals.length})`; });
        await query(`INSERT INTO dip_charts (tank, dip, litres, diff) VALUES ${ph.join(',')}`, vals);
      }
      return res.json({ ok: true, rows: sorted.length });
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (e) { console.error(e); res.status(500).json({ error: errMsg(e) }); }
}
