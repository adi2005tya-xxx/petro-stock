import { query, init, errMsg } from './_lib/db.js';
import { useLayout } from './_lib/layout.js';
import { authed } from './_lib/auth.js';
import { DEFAULT_RATES } from '../shared/pump.js';
import { nextInfo, testingDefaults, crewCounts } from './_lib/shift.js';
import { NOZZLES } from '../shared/pump.js';
import { mergeSettings, mergeStaffMessage, STAFF_MAX } from '../shared/brand.js';

// Prices in force (the open shift's, else the last closed shift's, else the defaults) and the current shift (open one, else the next one).
export default async function handler(req, res) {
  const user = authed(req, res); if (!user) return;
  try {
    await init(); const lay = await useLayout(user);
    // Testing defaults: the usual litres taken out of every metered nozzle each morning (the first shift of the day)
    const testingView = async () => {
      const td = await testingDefaults();
      const nometer = user.pump ? (await query('SELECT n.id, n.name, n.code, m.name AS machine_name, m.position FROM pump_nozzles n JOIN pump_machines m ON m.id = n.machine_id WHERE n.pump_id=$1 AND n.active AND NOT n.has_own_meter ORDER BY m.position, n.side, n.slot', [user.pump])).rows : [];
      return { default_litres: td.default_litres, nozzles: NOZZLES.map((n) => ({ id: n.id, label: n.label, code: n.code || null, fuel: n.fuel, machine: n.machine, machine_name: n.machine_name || null, side: n.side || null, slot: n.slot ?? null, litres: td.nozzles[n.id] })), nometer };
    };
    if (req.method === 'GET' && req.query?.testing) return res.json(await testingView());
    if (req.method === 'GET' && req.query?.crew) return res.json(await crewCounts());
    if (req.method === 'POST' && (req.body || {}).action === 'crew_defaults') {              // how many workers a Day and a Night shift normally has (new shifts only)
      if (user.role !== 'owner') return res.status(403).json({ error: 'Only the owner can change this' });
      const ok = (v) => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 20;
      if (!ok(req.body.day) || !ok(req.body.night)) return res.status(400).json({ error: 'Enter a number from 1 to 20' });
      await query('INSERT INTO crew_settings (id, day_count, night_count) VALUES (1,$1,$2) ON CONFLICT (id) DO UPDATE SET day_count=EXCLUDED.day_count, night_count=EXCLUDED.night_count', [Number(req.body.day), Number(req.body.night)]);
      return res.json(await crewCounts());
    }
    if (req.method === 'POST' && (req.body || {}).action === 'testing_defaults') {
      if (user.role !== 'owner') return res.status(403).json({ error: 'Only the owner can change the testing defaults' });
      const b = req.body, ok = (v) => Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 1000;
      if (!ok(b.default_litres)) return res.status(400).json({ error: 'Enter the default litres (0 to 1000)' });
      for (const v of Object.values(b.litres || {})) if (!ok(v)) return res.status(400).json({ error: 'Enter litres between 0 and 1000' });
      await query('INSERT INTO testing_settings (pump_id, default_litres) VALUES ($1,$2) ON CONFLICT (pump_id) DO UPDATE SET default_litres=EXCLUDED.default_litres', [user.pump || 0, Number(b.default_litres)]);
      for (const [k, v] of Object.entries(b.litres || {})) if (NOZZLES.some((n) => n.id === Number(k))) await query('INSERT INTO test_defaults (nozzle_id, litres, set_by, updated_at) VALUES ($1,$2,$3,now()) ON CONFLICT (nozzle_id) DO UPDATE SET litres=$2, set_by=$3, updated_at=now()', [Number(k), Number(v), user.name || user.role]);
      return res.json(await testingView());
    }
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
