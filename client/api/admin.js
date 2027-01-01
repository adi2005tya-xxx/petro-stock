import crypto from 'crypto';
import { query, tx, init, errMsg } from './_lib/db.js';
import { authed, sign } from './_lib/auth.js';
import { mergeSettings } from '../shared/brand.js';
import { DEFAULT_STATE, ensureSeed } from './_lib/holidays.js';
import { machineAction, MACHINE_ACTIONS } from './_lib/machines.js';
import { forgetLayout } from './_lib/layout.js';
import { hashPw, genPassword, cleanUsername, slug, KINDS, FUEL_CHOICES, APP_ROLE } from './_lib/users.js';

// Admin portal API (platform admin only): pumps, their machines / meters / tanks (the naming), and the logins of owner, managers, workers.
// Sign-in is the ADMIN_PASSWORD variable set in Vercel.
const fails = new Map();
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const fail = (res, msg, code = 400) => res.status(code).json({ error: msg });
const txt = (v, max = 80) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const phoneOf = (v) => String(v ?? '').replace(/[^\d+]/g, '').slice(0, 15) || null;
const numOrNull = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : NaN; };

async function detail(pumpId) {
  const pump = (await query('SELECT * FROM pumps WHERE id=$1', [pumpId])).rows[0];
  if (!pump) return null;
  const tanks = (await query('SELECT id, name, fuel, capacity_litres::float8 AS capacity_litres FROM pump_tanks WHERE pump_id=$1 ORDER BY id', [pumpId])).rows;
  const machines = (await query('SELECT id, name, position, brand, layout_id FROM pump_machines WHERE pump_id=$1 ORDER BY position, id', [pumpId])).rows;
  const meters = (await query('SELECT id, machine_id, name, fuel, tank_id, position FROM pump_meters WHERE pump_id=$1 ORDER BY position, id', [pumpId])).rows;
  const products = (await query('SELECT id, name, base_type, unit, rate::float8 AS rate, tank_required, is_custom, active FROM pump_products WHERE pump_id=$1 ORDER BY id', [pumpId])).rows;
  const nozzles = (await query('SELECT id, machine_id, side, slot, code, name, product_id, tank_id, has_own_meter, master_slot, meter_tag, opening_reading::float8 AS opening_reading FROM pump_nozzles WHERE pump_id=$1 AND active ORDER BY side, slot', [pumpId])).rows;
  const users = (await query('SELECT id, role, name, username, active, last_login, (SELECT count(*)::int FROM device_pins d WHERE d.user_id = pump_users.id) AS pins FROM pump_users WHERE pump_id=$1 ORDER BY (role=\'owner\') DESC, (role=\'manager\') DESC, lower(name)', [pumpId])).rows;
  return { pump: { ...pump, settings: mergeSettings(pump.settings) }, tanks, machines: machines.map((m) => ({ ...m, meters: meters.filter((x) => x.machine_id === m.id), nozzles: nozzles.filter((x) => x.machine_id === m.id) })), products, users };
}

// What deleting one shift would remove (used for the preview and again, inside the transaction, for the audit line)
async function shiftFacts(q, date, no) {
  const s = (await q('SELECT id, status, tallied_at FROM shifts WHERE shift_date=$1 AND shift_no=$2', [date, no])).rows[0];
  if (!s) return null;
  const n = async (sql, p) => (await q(sql, p)).rows[0].n;
  return { id: s.id, date, no, status: s.status, tallied: !!s.tallied_at,
    readings: await n('SELECT count(*)::int AS n FROM shift_meters WHERE shift_id=$1', [s.id]),
    dips: await n('SELECT count(*)::int AS n FROM shift_dips WHERE shift_id=$1', [s.id]),
    receipts: await n('SELECT count(*)::int AS n FROM shift_receipts WHERE shift_id=$1', [s.id]),
    extras: await n('SELECT count(*)::int AS n FROM shift_extras WHERE shift_id=$1', [s.id]),
    collections: await n('SELECT count(*)::int AS n FROM collections WHERE shift_date=$1 AND shift_no=$2', [date, no]),
    collected: await n('SELECT COALESCE(SUM(total),0)::float8 AS n FROM collections WHERE shift_date=$1 AND shift_no=$2', [date, no]),
    entries: await n('SELECT count(*)::int AS n FROM ledger WHERE shift_id=$1', [s.id]),
    later: await n('SELECT count(*)::int AS n FROM shifts WHERE (shift_date, shift_no) > ($1::date, $2)', [date, no]) };
}
const shiftKey = (b) => { const date = String(b.date || ''), no = Number(b.no); return /^\d{4}-\d{2}-\d{2}$/.test(date) && [1, 2].includes(no) ? { date, no } : null; };

async function uniqueCode(base) {
  let code = slug(base) || 'pump', n = 1;
  while ((await query('SELECT 1 FROM pumps WHERE code=$1', [code])).rows.length) code = (slug(base) || 'pump') + '-' + ++n;
  return code;
}

async function createUser(pumpId, kind, name, username, password) {
  const uname = cleanUsername(username);
  if (uname.length < 3) throw Object.assign(new Error('Username needs at least 3 letters or digits'), { status: 400 });
  const pw = password ? String(password) : genPassword(kind);
  if (pw.length < 4) throw Object.assign(new Error('Password needs at least 4 characters'), { status: 400 });
  try {
    const r = await query('INSERT INTO pump_users (pump_id, role, name, username, pass_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id, role, name, username, active', [pumpId, kind, name, uname, hashPw(pw)]);
    return { user: r.rows[0], password: pw };
  } catch (e) { if (e.code === '23505') throw Object.assign(new Error('That username is already taken'), { status: 409 }); throw e; }
}

export default async function handler(req, res) {
  try {
    await init();
    const b = req.body || {};

    if (req.method === 'POST' && b.action === 'login') {                 // sign in with the admin password
      const want = process.env.ADMIN_PASSWORD;
      if (!want) return res.json({ token: sign('admin', {}, 12 * 3600 * 1000), open: true });   // no password set: portal is open
      if (!b.password) return fail(res, 'Enter the admin password', 401);   // not counted as a wrong guess
      const ip = String(req.headers['x-forwarded-for'] || 'x').split(',')[0].trim(), f = fails.get(ip);
      if (f && f.n >= 5 && Date.now() - f.t < 60_000) return fail(res, 'Too many wrong attempts. Wait a minute.', 429);
      if (!b.password || !crypto.timingSafeEqual(sha(b.password), sha(want))) {
        fails.set(ip, { n: (f && Date.now() - f.t < 60_000 ? f.n : 0) + 1, t: Date.now() }); await new Promise((r) => setTimeout(r, 500));
        return fail(res, 'Wrong password', 401);
      }
      fails.delete(ip);
      return res.json({ token: sign('admin', {}, 12 * 3600 * 1000) });
    }

    const user = authed(req, res, ['admin']); if (!user) return;

    if (req.method === 'POST' && b.action === 'save_settings') {
      const id = Number(b.id); const p = (await query('SELECT id FROM pumps WHERE id=$1', [id])).rows[0]; if (!p) return fail(res, 'Pump not found', 404);
      await query('UPDATE pumps SET settings=$1::jsonb WHERE id=$2', [JSON.stringify(mergeSettings(b.settings)), id]);
      return res.json(await detail(id));
    }

    if (req.method === 'GET' && (req.query.holidays || req.query.hol_state)) {             // the state holiday lists, for the admin
      const states = [...new Set([DEFAULT_STATE, ...(await query('SELECT settings FROM pumps')).rows.map((p) => mergeSettings(p.settings).state || DEFAULT_STATE)])].sort();
      if (req.query.hol_state) {
        const st = String(req.query.hol_state), yr = Number(req.query.hol_year);
        await ensureSeed(st, yr);
        return res.json({ state: st, year: yr, listed: (await query('SELECT 1 FROM holiday_years WHERE state=$1 AND year=$2', [st, yr])).rows.length > 0, rows: (await query("SELECT id, to_char(hdate,'YYYY-MM-DD') AS date, name, name_hi, name_mr, banks_closed AS bank, festival, may_change FROM holidays WHERE pump_id IS NULL AND state=$1 AND EXTRACT(YEAR FROM hdate)=$2 ORDER BY hdate, id", [st, yr])).rows });
      }
      const now = new Date(Date.now() + 5.5 * 3600e3), y = now.getUTCFullYear(), december = now.getUTCMonth() === 11;
      const lists = [];
      for (const st of states) for (const yy of [y, y + 1]) { await ensureSeed(st, yy); lists.push({ state: st, year: yy, listed: (await query('SELECT 1 FROM holiday_years WHERE state=$1 AND year=$2', [st, yy])).rows.length > 0 }); }
      return res.json({ states, lists, remind: lists.filter((l) => !l.listed && (l.year === y || (l.year === y + 1 && december))) });       // the admin is reminded in December to add next year's list
    }
    if (req.method === 'GET') {
      if (req.query.shifts) return res.json({ shifts: (await query(`SELECT to_char(shift_date,'YYYY-MM-DD') AS date, shift_no AS no, status, tallied_at IS NOT NULL AS tallied FROM shifts ORDER BY shift_date DESC, shift_no DESC LIMIT 60`)).rows });
      if (req.query.pump) { const d = await detail(Number(req.query.pump)); return d ? res.json(d) : fail(res, 'Pump not found', 404); }
      const r = await query(`SELECT p.id, p.code, p.name, p.owner_name, p.phone, p.address, p.city, p.active, p.created_at, (SELECT count(*) FROM pump_machines m WHERE m.pump_id=p.id)::int AS machines, (SELECT count(*) FROM pump_meters m WHERE m.pump_id=p.id)::int AS meters,
        (SELECT count(*) FROM pump_users u WHERE u.pump_id=p.id AND u.active)::int AS people FROM pumps p ORDER BY p.created_at DESC, p.id DESC`);
      return res.json({ pumps: r.rows });
    }
    if (req.method !== 'POST') return fail(res, 'Method not allowed', 405);

    if (MACHINE_ACTIONS.has(b.action)) {                                  // products, saving and copying a machine with its nozzles
      forgetLayout(); const r = await machineAction(b);
      if (r && r.code) return res.status(r.code).json(r.body);
      const pid = r.pump;
      return res.json({ ...(await detail(pid)), ...(r && r.body ? { created: r.body } : {}) });
    }

    if (['hol_save', 'hol_delete', 'hol_copy'].includes(b.action)) {
      const st = String(b.state || DEFAULT_STATE).trim().slice(0, 40);
      if (b.action === 'hol_delete') { await query('DELETE FROM holidays WHERE id=$1 AND pump_id IS NULL', [Number(b.id)]); return res.json({ ok: true }); }
      if (b.action === 'hol_copy') {
        const from = Number(b.from), to = Number(b.to); if (!(from > 2000 && to > from && to < 2100)) return fail(res, 'Choose the years');
        if ((await query('SELECT 1 FROM holiday_years WHERE state=$1 AND year=$2', [st, to])).rows.length) return fail(res, 'That year already has a list', 409);
        await ensureSeed(st, from);
        for (const r of (await query("SELECT to_char(hdate,'MM-DD') AS md, name, name_hi, name_mr, banks_closed, festival FROM holidays WHERE pump_id IS NULL AND state=$1 AND EXTRACT(YEAR FROM hdate)=$2 ORDER BY hdate", [st, from])).rows)
          await query('INSERT INTO holidays (pump_id, state, hdate, name, name_hi, name_mr, banks_closed, festival, may_change) VALUES (NULL,$1,$2,$3,$4,$5,$6,$7,true)', [st, `${to}-${r.md}`, r.name, r.name_hi, r.name_mr, r.banks_closed, r.festival]);       // copied days are marked "may change": the dates of the new year are checked by the admin
        await query('INSERT INTO holiday_years (state, year) VALUES ($1,$2) ON CONFLICT DO NOTHING', [st, to]);
        return res.json({ ok: true });
      }
      const date = String(b.date || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return fail(res, 'Choose the date');
      const en = String(b.name_en || '').trim().slice(0, 80); if (en.length < 2) return fail(res, 'Write the English name');
      const v = [st, date, en, String(b.name_hi || '').trim().slice(0, 80) || null, String(b.name_mr || '').trim().slice(0, 80) || null, b.bank === true, b.festival === true, b.may_change === true];
      if (b.id) await query('UPDATE holidays SET state=$1, hdate=$2, name=$3, name_hi=$4, name_mr=$5, banks_closed=$6, festival=$7, may_change=$8 WHERE id=$9 AND pump_id IS NULL', [...v, Number(b.id)]);
      else await query('INSERT INTO holidays (pump_id, state, hdate, name, name_hi, name_mr, banks_closed, festival, may_change) VALUES (NULL,$1,$2,$3,$4,$5,$6,$7,$8)', v);
      await query('INSERT INTO holiday_years (state, year) VALUES ($1,$2) ON CONFLICT DO NOTHING', [st, Number(date.slice(0, 4))]);
      return res.json({ ok: true });
    }
    switch (b.action) {
      case 'shift_preview': {
        const k = shiftKey(b); if (!k) return fail(res, 'Pick a date and shift');
        const f = await tx((q) => shiftFacts(q, k.date, k.no)); return f ? res.json({ facts: f }) : fail(res, 'That shift does not exist', 404);
      }
      case 'move_shift': {                                     // a shift started under the wrong date or number: give it the right one (readings, dips and everything on it stay with it)
        const ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')), okNo = (n) => [1, 2, 3, 4].includes(Number(n));
        if (!ok(b.date) || !okNo(b.no) || !ok(b.to_date) || !okNo(b.to_no)) return fail(res, 'Pick the shift and where it should go');
        const out = await tx(async (q) => {
          const cur = (await q('SELECT id FROM shifts WHERE shift_date=$1::date AND shift_no=$2', [b.date, Number(b.no)])).rows[0]; if (!cur) return { error: 'That shift does not exist', code: 404 };
          if ((await q('SELECT 1 FROM shifts WHERE shift_date=$1::date AND shift_no=$2', [b.to_date, Number(b.to_no)])).rows.length) return { error: 'There is already a shift on that date and number', code: 409 };
          await q('UPDATE shifts SET shift_date=$2::date, shift_no=$3 WHERE id=$1', [cur.id, b.to_date, Number(b.to_no)]);
          await q('UPDATE collections SET shift_date=$3::date, shift_no=$4 WHERE shift_date=$1::date AND shift_no=$2', [b.date, Number(b.no), b.to_date, Number(b.to_no)]);
          await q(`INSERT INTO shift_audit (shift_id, role, action, reason, snapshot) VALUES ($1,'admin','moved_by_admin',$2,$3::jsonb)`, [cur.id, txt(b.reason, 200) || null, JSON.stringify({ from: { date: b.date, no: Number(b.no) }, to: { date: b.to_date, no: Number(b.to_no) } })]);
          return { ok: true };
        });
        return out.error ? fail(res, out.error, out.code) : res.json({ ok: true });
      }
      case 'delete_shift': {                                   // removes a whole shift (closed or not) with everything that hangs on it; the ledger entries it confirmed become unconfirmed again
        const k = shiftKey(b); if (!k) return fail(res, 'Pick a date and shift');
        if (String(b.confirm || '').trim() !== `${k.date} #${k.no}`) return fail(res, `Type ${k.date} #${k.no} to confirm`);
        const out = await tx(async (q) => {
          const f = await shiftFacts(q, k.date, k.no); if (!f) return null;
          await q('UPDATE ledger SET shift_id=NULL, confirmed_at=NULL, confirmed_by=NULL WHERE shift_id=$1', [f.id]);
          await q('DELETE FROM collections WHERE shift_date=$1 AND shift_no=$2', [k.date, k.no]);
          await q('DELETE FROM shifts WHERE id=$1', [f.id]);                               // meters, dips, receipts, extras and the tally go with it
          await q(`INSERT INTO shift_audit (shift_id, role, action, reason, snapshot) VALUES ($1,'admin','deleted_by_admin',$2,$3::jsonb)`, [f.id, txt(b.reason, 200) || null, JSON.stringify(f)]);
          return f;
        });
        return out ? res.json({ ok: true, deleted: out }) : fail(res, 'That shift does not exist', 404);
      }
      case 'clear_all_shifts': {                               // clears every past shift (a fresh start); customers, their ledger and the setup stay
        if (String(b.confirm || '').trim() !== 'CLEAR ALL SHIFTS') return fail(res, 'Type CLEAR ALL SHIFTS to confirm');
        const n = await tx(async (q) => {
          const c = (await q('SELECT count(*)::int AS n FROM shifts')).rows[0].n;
          await q('UPDATE ledger SET shift_id=NULL, confirmed_at=NULL, confirmed_by=NULL WHERE shift_id IS NOT NULL');
          await q('DELETE FROM collections');
          await q('DELETE FROM shifts');
          return c;
        });
        return res.json({ ok: true, cleared: n });
      }
      case 'create_pump': {
        const name = txt(b.name, 80); if (name.length < 2) return fail(res, 'Enter the pump name');
        const machines = Array.isArray(b.machines) ? b.machines : [];
        if (!machines.length || machines.length > 20) return fail(res, 'A pump needs 1 to 20 machines');
        for (const m of machines) {
          if (txt(m.name).length < 1) return fail(res, 'Every machine needs a name');
          if (!Array.isArray(m.meters) || !m.meters.length) return fail(res, `Machine "${txt(m.name)}" needs at least one meter`);
          for (const t of m.meters) { if (txt(t.name).length < 1) return fail(res, 'Every meter needs a name'); if (!FUEL_CHOICES.includes(t.fuel)) return fail(res, 'Choose a fuel for every meter'); }
        }
        const owner = b.owner || {}; if (txt(owner.name).length < 2) return fail(res, "Enter the owner's name");
        const code = await uniqueCode(b.code || name);
        const ownerUname = cleanUsername(owner.username || `${code}.owner`);
        if ((await query('SELECT 1 FROM pump_users WHERE username=$1', [ownerUname])).rows.length) return fail(res, 'That owner username is already taken', 409);
        const pump = (await query('INSERT INTO pumps (code, name, owner_name, phone, address, city) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [code, name, txt(owner.name, 60), phoneOf(b.phone), txt(b.address, 160) || null, txt(b.city, 60) || null])).rows[0];
        const tankOf = {};
        for (const fuel of [...new Set(machines.flatMap((m) => m.meters.map((t) => t.fuel)))])
          tankOf[fuel] = (await query('INSERT INTO pump_tanks (pump_id, name, fuel) VALUES ($1,$2,$3) RETURNING id', [pump.id, `${fuel} tank`, fuel])).rows[0].id;
        let mi = 0;
        for (const m of machines) {
          const mid = (await query('INSERT INTO pump_machines (pump_id, name, position) VALUES ($1,$2,$3) RETURNING id', [pump.id, txt(m.name, 40), mi++])).rows[0].id;
          let ti = 0; for (const t of m.meters) await query('INSERT INTO pump_meters (pump_id, machine_id, name, fuel, tank_id, position) VALUES ($1,$2,$3,$4,$5,$6)', [pump.id, mid, txt(t.name, 40), t.fuel, tankOf[t.fuel], ti++]);
        }
        const o = await createUser(pump.id, 'owner', txt(owner.name, 60), ownerUname, owner.password);
        return res.status(201).json({ ...(await detail(pump.id)), credentials: { username: o.user.username, password: o.password, name: o.user.name, role: 'owner' } });
      }
      case 'update_pump': {
        const sets = [], vals = [Number(b.id)];
        for (const [k, f] of [['name', (v) => txt(v, 80)], ['owner_name', (v) => txt(v, 60)], ['address', (v) => txt(v, 160) || null], ['city', (v) => txt(v, 60) || null], ['phone', phoneOf]])
          if (Object.prototype.hasOwnProperty.call(b, k)) { vals.push(f(b[k])); sets.push(`${k}=$${vals.length}`); }
        if (typeof b.active === 'boolean') { vals.push(b.active); sets.push(`active=$${vals.length}`); }
        if (!sets.length) return fail(res, 'Nothing to change');
        if (Object.prototype.hasOwnProperty.call(b, 'name') && txt(b.name).length < 2) return fail(res, 'Enter the pump name');
        await query(`UPDATE pumps SET ${sets.join(', ')} WHERE id=$1`, vals);
        return res.json(await detail(Number(b.id)));
      }

      // ----- machines / meters / tanks: the naming -----
      case 'add_machine': {
        const name = txt(b.name, 40); if (!name) return fail(res, 'Enter the machine name');
        const pos = (await query('SELECT COALESCE(MAX(position),-1)+1 AS p FROM pump_machines WHERE pump_id=$1', [Number(b.pump_id)])).rows[0].p;
        let mid; try { mid = (await query('INSERT INTO pump_machines (pump_id, name, position) VALUES ($1,$2,$3) RETURNING id', [Number(b.pump_id), name, pos])).rows[0].id; } catch (e) { if (e.code === '23503') return fail(res, 'Pump not found', 404); throw e; }
        for (const [i, t] of (Array.isArray(b.meters) ? b.meters : []).entries()) if (FUEL_CHOICES.includes(t.fuel) && txt(t.name)) {
          const tank = (await query('SELECT id FROM pump_tanks WHERE pump_id=$1 AND fuel=$2 ORDER BY id LIMIT 1', [Number(b.pump_id), t.fuel])).rows[0];
          await query('INSERT INTO pump_meters (pump_id, machine_id, name, fuel, tank_id, position) VALUES ($1,$2,$3,$4,$5,$6)', [Number(b.pump_id), mid, txt(t.name, 40), t.fuel, tank ? tank.id : null, i]);
        }
        return res.json(await detail(Number(b.pump_id)));
      }
      case 'update_nozzle': {                                  // edit a meter of a machine: its name and its opening reading
        const cur = (await query('SELECT id, pump_id, machine_id, name FROM pump_nozzles WHERE id=$1', [Number(b.id)])).rows[0]; if (!cur) return fail(res, 'Meter not found', 404);
        const has = (k) => Object.prototype.hasOwnProperty.call(b, k), sets = [], vals = [cur.id];
        if (has('name')) { const n = txt(b.name, 40); if (!n) return fail(res, 'Enter the meter name'); vals.push(n); sets.push(`name=$${vals.length}`); }
        if (has('opening_reading')) { const v = b.opening_reading === '' || b.opening_reading == null ? null : Number(b.opening_reading); if (v !== null && (!Number.isFinite(v) || v < 0)) return fail(res, 'Enter the reading as a number'); vals.push(v); sets.push(`opening_reading=$${vals.length}`); }
        if (!sets.length) return fail(res, 'Nothing to change');
        await query(`UPDATE pump_nozzles SET ${sets.join(', ')} WHERE id=$1`, vals);
        if (has('name')) await query('UPDATE pump_meters SET name=$3 WHERE machine_id=$1 AND name=$2', [cur.machine_id, cur.name, txt(b.name, 40)]);       // the plain meter list keeps the same name
        return res.json(await detail(cur.pump_id));
      }
      case 'set_nozzle_tag': {
        const tag = String(b.tag || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || null;
        const r = await query('UPDATE pump_nozzles SET meter_tag=$2 WHERE id=$1 RETURNING pump_id', [Number(b.id), tag]);
        return r.rows[0] ? res.json(await detail(r.rows[0].pump_id)) : fail(res, 'Meter not found', 404);
      }
      case 'rename_machine': {
        const name = txt(b.name, 40); if (!name) return fail(res, 'Enter the machine name');
        const r = await query('UPDATE pump_machines SET name=$2 WHERE id=$1 RETURNING pump_id', [Number(b.id), name]);
        return r.rows[0] ? res.json(await detail(r.rows[0].pump_id)) : fail(res, 'Machine not found', 404);
      }
      case 'delete_machine': {
        const r = await query('DELETE FROM pump_machines WHERE id=$1 RETURNING pump_id', [Number(b.id)]);
        return r.rows[0] ? res.json(await detail(r.rows[0].pump_id)) : fail(res, 'Machine not found', 404);
      }
      case 'add_meter': {
        const m = (await query('SELECT id, pump_id FROM pump_machines WHERE id=$1', [Number(b.machine_id)])).rows[0]; if (!m) return fail(res, 'Machine not found', 404);
        const name = txt(b.name, 40); if (!name) return fail(res, 'Enter the meter name'); if (!FUEL_CHOICES.includes(b.fuel)) return fail(res, 'Choose a fuel');
        const tank = b.tank_id ? Number(b.tank_id) : (await query('SELECT id FROM pump_tanks WHERE pump_id=$1 AND fuel=$2 ORDER BY id LIMIT 1', [m.pump_id, b.fuel])).rows[0]?.id ?? null;
        const pos = (await query('SELECT COALESCE(MAX(position),-1)+1 AS p FROM pump_meters WHERE machine_id=$1', [m.id])).rows[0].p;
        await query('INSERT INTO pump_meters (pump_id, machine_id, name, fuel, tank_id, position) VALUES ($1,$2,$3,$4,$5,$6)', [m.pump_id, m.id, name, b.fuel, tank, pos]);
        return res.json(await detail(m.pump_id));
      }
      case 'update_meter': {
        const cur = (await query('SELECT id, pump_id FROM pump_meters WHERE id=$1', [Number(b.id)])).rows[0]; if (!cur) return fail(res, 'Meter not found', 404);
        const sets = [], vals = [cur.id];
        if (Object.prototype.hasOwnProperty.call(b, 'name')) { const n = txt(b.name, 40); if (!n) return fail(res, 'Enter the meter name'); vals.push(n); sets.push(`name=$${vals.length}`); }
        if (Object.prototype.hasOwnProperty.call(b, 'fuel')) { if (!FUEL_CHOICES.includes(b.fuel)) return fail(res, 'Choose a fuel'); vals.push(b.fuel); sets.push(`fuel=$${vals.length}`); }
        if (Object.prototype.hasOwnProperty.call(b, 'tank_id')) { vals.push(b.tank_id ? Number(b.tank_id) : null); sets.push(`tank_id=$${vals.length}`); }
        if (!sets.length) return fail(res, 'Nothing to change');
        await query(`UPDATE pump_meters SET ${sets.join(', ')} WHERE id=$1`, vals);
        return res.json(await detail(cur.pump_id));
      }
      case 'delete_meter': {
        const r = await query('DELETE FROM pump_meters WHERE id=$1 RETURNING pump_id', [Number(b.id)]);
        return r.rows[0] ? res.json(await detail(r.rows[0].pump_id)) : fail(res, 'Meter not found', 404);
      }
      case 'add_tank': {
        const name = txt(b.name, 40); if (!name) return fail(res, 'Enter the tank name'); if (!FUEL_CHOICES.includes(b.fuel)) return fail(res, 'Choose a fuel');
        const cap = numOrNull(b.capacity_litres); if (Number.isNaN(cap)) return fail(res, 'Invalid capacity');
        try { await query('INSERT INTO pump_tanks (pump_id, name, fuel, capacity_litres) VALUES ($1,$2,$3,$4)', [Number(b.pump_id), name, b.fuel, cap]); } catch (e) { if (e.code === '23503') return fail(res, 'Pump not found', 404); throw e; }
        return res.json(await detail(Number(b.pump_id)));
      }
      case 'update_tank': {
        const cur = (await query('SELECT id, pump_id FROM pump_tanks WHERE id=$1', [Number(b.id)])).rows[0]; if (!cur) return fail(res, 'Tank not found', 404);
        const sets = [], vals = [cur.id];
        if (Object.prototype.hasOwnProperty.call(b, 'name')) { const n = txt(b.name, 40); if (!n) return fail(res, 'Enter the tank name'); vals.push(n); sets.push(`name=$${vals.length}`); }
        if (Object.prototype.hasOwnProperty.call(b, 'fuel')) { if (!FUEL_CHOICES.includes(b.fuel)) return fail(res, 'Choose a fuel'); vals.push(b.fuel); sets.push(`fuel=$${vals.length}`); }
        if (Object.prototype.hasOwnProperty.call(b, 'capacity_litres')) { const c = numOrNull(b.capacity_litres); if (Number.isNaN(c)) return fail(res, 'Invalid capacity'); vals.push(c); sets.push(`capacity_litres=$${vals.length}`); }
        if (!sets.length) return fail(res, 'Nothing to change');
        await query(`UPDATE pump_tanks SET ${sets.join(', ')} WHERE id=$1`, vals);
        return res.json(await detail(cur.pump_id));
      }
      case 'delete_tank': {
        const r = await query('DELETE FROM pump_tanks WHERE id=$1 RETURNING pump_id', [Number(b.id)]);
        return r.rows[0] ? res.json(await detail(r.rows[0].pump_id)) : fail(res, 'Tank not found', 404);
      }

      // ----- people: owner, managers, workers -----
      case 'add_user': {
        if (!KINDS.includes(b.role)) return fail(res, 'Choose owner, manager or worker');
        const name = txt(b.name, 60); if (name.length < 2) return fail(res, 'Enter the name');
        const pump = (await query('SELECT id, code FROM pumps WHERE id=$1', [Number(b.pump_id)])).rows[0]; if (!pump) return fail(res, 'Pump not found', 404);
        const made = await createUser(pump.id, b.role, name, b.username || `${pump.code}.${slug(name.split(' ')[0])}`, b.password);
        return res.status(201).json({ ...(await detail(pump.id)), credentials: { username: made.user.username, password: made.password, name: made.user.name, role: b.role } });
      }
      case 'reset_pin': {
        const cur = (await query('SELECT id, pump_id FROM pump_users WHERE id=$1', [Number(b.id)])).rows[0]; if (!cur) return fail(res, 'Person not found', 404);
        await query('DELETE FROM device_pins WHERE user_id=$1', [cur.id]);
        await query('UPDATE pump_users SET pin_blocked=false WHERE id=$1', [cur.id]);
        return res.json(await detail(cur.pump_id));
      }
      case 'open_portal': {                                    // the admin steps into a pump's owner / manager / worker screen without a password or PIN
        const u = (await query('SELECT u.id, u.role, u.name, u.pump_id, p.code AS pump_code, p.name AS pump_name FROM pump_users u JOIN pumps p ON p.id = u.pump_id WHERE u.id=$1 AND u.active', [Number(b.id)])).rows[0];
        if (!u) return fail(res, 'That person is switched off or not found', 404);
        const role = APP_ROLE[u.role];
        return res.json({ session: { token: sign(role, { uid: u.id, pump: u.pump_id, kind: u.role, name: u.name }), role, kind: u.role, name: u.name, viaAdmin: true, pump: { id: u.pump_id, code: u.pump_code, name: u.pump_name } }, path: '/' + u.pump_code });
      }
      case 'update_user': {
        const cur = (await query('SELECT id, pump_id, role, username FROM pump_users WHERE id=$1', [Number(b.id)])).rows[0]; if (!cur) return fail(res, 'Person not found', 404);
        const sets = [], vals = [cur.id]; let credentials = null;
        if (Object.prototype.hasOwnProperty.call(b, 'name')) { const n = txt(b.name, 60); if (n.length < 2) return fail(res, 'Enter the name'); vals.push(n); sets.push(`name=$${vals.length}`); }
        if (typeof b.active === 'boolean') { vals.push(b.active); sets.push(`active=$${vals.length}`); }
        if (b.reset || b.password) {
          const pw = b.password ? String(b.password) : genPassword(cur.role); if (pw.length < 4) return fail(res, 'Password needs at least 4 characters');
          vals.push(hashPw(pw)); sets.push(`pass_hash=$${vals.length}`); credentials = { username: cur.username, password: pw, role: cur.role };
        }
        if (!sets.length) return fail(res, 'Nothing to change');
        await query(`UPDATE pump_users SET ${sets.join(', ')} WHERE id=$1`, vals);
        return res.json({ ...(await detail(cur.pump_id)), ...(credentials ? { credentials: { ...credentials, name: txt(b.name) || undefined } } : {}) });
      }
      default: return fail(res, 'Unknown action');
    }
  } catch (e) { if (!e.status) console.error(e); res.status(e.status || 500).json({ error: errMsg(e) }); }
}
