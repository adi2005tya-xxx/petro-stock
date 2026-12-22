import { query, init, errMsg } from './_lib/db.js';
import { useLayout } from './_lib/layout.js';
import { authed } from './_lib/auth.js';
import { DEFAULT_RATES } from '../shared/pump.js';
import { nextInfo } from './_lib/shift.js';
import { mergeSettings } from '../shared/brand.js';

// Prices in force (the open shift's, else the last closed shift's, else the defaults) and the current shift (open one, else the next one).
export default async function handler(req, res) {
  const user = authed(req, res); if (!user) return;
  try {
    await init(); const lay = await useLayout(user);
    if (req.query?.settings) {          // the pump's look and switches (logos make this large, so it is its own call)
      const p = user.pump ? (await query('SELECT settings FROM pumps WHERE id=$1', [user.pump])).rows[0] : null;
      return res.json({ settings: mergeSettings(p?.settings), layout: lay || null });
    }
    const r = (await query(`SELECT rates FROM shifts ORDER BY (status='draft') DESC, shift_date DESC, shift_no DESC LIMIT 1`)).rows[0];
    const d = (await query(`SELECT to_char(shift_date,'YYYY-MM-DD') AS date, shift_no AS no FROM shifts WHERE status='draft' ORDER BY id DESC LIMIT 1`)).rows[0];
    const info = d ? null : await nextInfo();
    res.json({ rates: r ? r.rates : DEFAULT_RATES, shift: d ? { date: d.date, no: d.no, open: true } : { date: info.date, no: info.no, open: false } });
  } catch (e) { console.error(e); res.status(500).json({ error: errMsg(e) }); }
}
