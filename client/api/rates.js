import { query, init, errMsg } from './_lib/db.js';
import { useLayout } from './_lib/layout.js';
import { authed } from './_lib/auth.js';
import { DEFAULT_RATES } from '../shared/pump.js';
import { nextInfo } from './_lib/shift.js';
import { mergeSettings, mergeStaffMessage, STAFF_MAX } from '../shared/brand.js';

// Prices in force (the open shift's, else the last closed shift's, else the defaults) and the current shift (open one, else the next one).
export default async function handler(req, res) {
  const user = authed(req, res); if (!user) return;
  try {
    await init(); const lay = await useLayout(user);
    if (req.method === 'POST') {          // the owner sets the staff message shown at the bottom of the salesperson screen
      const b = req.body || {};
      if (b.action !== 'staff_message') return res.status(400).json({ error: 'Unknown action' });
      if (user.role !== 'owner') return res.status(403).json({ error: 'Only the owner can change the staff message' });
      if (!user.pump) return res.status(400).json({ error: 'Set up this pump in the admin portal first' });
      const t = (b.staff_message && b.staff_message.text) || {};
      for (const k of ['en', 'mr', 'hi']) if (typeof t[k] === 'string' && [...t[k].trim()].length > STAFF_MAX) return res.status(400).json({ error: 'The message is longer than ' + STAFF_MAX + ' characters' });
      const sm = mergeStaffMessage(b.staff_message);
      await query("UPDATE pumps SET settings = jsonb_set(COALESCE(settings,'{}'::jsonb), '{staff_message}', $2::jsonb) WHERE id=$1", [user.pump, JSON.stringify(sm)]);
      return res.json({ staff_message: sm });
    }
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
