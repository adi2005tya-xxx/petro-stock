import { query, init, errMsg } from './_lib/db.js';
import { authed } from './_lib/auth.js';
import { DEFAULT_RATES } from '../shared/pump.js';

// Prices currently in force: the open shift's prices if one is open, else the last closed shift's, else the defaults.
export default async function handler(req, res) {
  const user = authed(req, res); if (!user) return;
  try {
    await init();
    const r = (await query(`SELECT rates FROM shifts ORDER BY (status='draft') DESC, shift_date DESC, shift_no DESC LIMIT 1`)).rows[0];
    res.json({ rates: r ? r.rates : DEFAULT_RATES });
  } catch (e) { console.error(e); res.status(500).json({ error: errMsg(e) }); }
}
