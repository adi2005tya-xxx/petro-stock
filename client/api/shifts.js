import { query, init, errMsg } from './_lib/db.js';
import { authed } from './_lib/auth.js';
import { NOZZLES, TANKS, FUELS } from '../shared/pump.js';
import { loadShift, nextInfo, buildSummary, lockProblems, numOrNull } from './_lib/shift.js';

const fail = (res, msg, code = 400, extra = {}) => res.status(code).json({ error: msg, ...extra });
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Shift close: one record per shift (2 a day). Managers only.
export default async function handler(req, res) {
  const user = authed(req, res, ['stock', 'ledger']); if (!user) return;
  try {
    await init();

    if (req.method === 'GET') {
      if (req.query.id) { const d = await loadShift(Number(req.query.id)); return d ? res.json(d) : fail(res, 'Shift not found', 404); }
      const draft = (await query(`SELECT id FROM shifts WHERE status='draft' ORDER BY id DESC LIMIT 1`)).rows[0];
      const past = (await query(`SELECT id, to_char(shift_date,'YYYY-MM-DD') AS shift_date, shift_no, locked_at, locked_by, summary->'totals' AS totals, summary->'fuelTotals' AS fuel_totals
        FROM shifts WHERE status='locked' ORDER BY shift_date DESC, shift_no DESC LIMIT 120`)).rows;
      return res.json({ draft: draft ? await loadShift(draft.id) : null, next: await nextInfo(), past });
    }
    if (req.method !== 'POST') return fail(res, 'Method not allowed', 405);

    const b = req.body || {}, action = b.action, id = Number(b.id);
    const audit = (shiftId, act, reason, snapshot) => query('INSERT INTO shift_audit (shift_id, role, action, reason, snapshot) VALUES ($1,$2,$3,$4,$5::jsonb)', [shiftId, user.role, act, reason || null, snapshot ? JSON.stringify(snapshot) : null]);

    if (action === 'start') {
      const existing = (await query(`SELECT id FROM shifts WHERE status='draft' ORDER BY id DESC LIMIT 1`)).rows[0];
      if (existing) return res.json(await loadShift(existing.id));
      const info = await nextInfo();
      const date = b.date || info.date, no = Number(b.shift_no || info.no);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || ![1, 2].includes(no)) return fail(res, 'Invalid date or shift number');
      let sid;
      try { sid = (await query('INSERT INTO shifts (shift_date, shift_no, rates, opened_by) VALUES ($1,$2,$3::jsonb,$4) RETURNING id', [date, no, JSON.stringify(info.rates), user.role])).rows[0].id; }
      catch (e) { if (e.code === '23505') return fail(res, 'That shift already exists', 409); throw e; }
      for (const n of NOZZLES) {
        // default salesperson = whoever worked this nozzle in the same shift number last time
        const w = (await query(`SELECT m.worker_id FROM shift_meters m JOIN shifts x ON x.id = m.shift_id WHERE m.nozzle_id=$1 AND x.shift_no=$2 AND x.status='locked' AND m.worker_id IS NOT NULL ORDER BY x.shift_date DESC LIMIT 1`, [n.id, no])).rows[0];
        await query('INSERT INTO shift_meters (shift_id, nozzle_id, opening, opening_source, worker_id) VALUES ($1,$2,$3,$4,$5)', [sid, n.id, info.openings[n.id] ?? null, info.first ? 'assumed' : 'carried', w ? w.worker_id : null]);
      }
      for (const t of TANKS) await query('INSERT INTO shift_dips (shift_id, tank, opening_litres, opening_source) VALUES ($1,$2,$3,$4)', [sid, t.id, info.opening_litres[t.id] ?? null, info.first ? 'assumed' : 'carried']);
      await audit(sid, 'start');
      return res.status(201).json(await loadShift(sid));
    }

    if (!id) return fail(res, 'id is required');
    const sh = (await query('SELECT id, status, summary IS NOT NULL AS was_locked, to_char(shift_date,\'YYYY-MM-DD\') AS shift_date, shift_no FROM shifts WHERE id=$1', [id])).rows[0];
    if (!sh) return fail(res, 'Shift not found', 404);

    if (action === 'unlock') {
      if (sh.status !== 'locked') return fail(res, 'This shift is not closed', 409);
      const reason = String(b.reason || '').trim();
      if (reason.length < 3) return fail(res, 'Give a reason for editing a closed shift');
      const newer = (await query(`SELECT id FROM shifts WHERE (shift_date, shift_no) > ($1::date, $2) LIMIT 1`, [sh.shift_date, sh.shift_no])).rows[0];
      if (newer) return fail(res, 'Only the most recent shift can be edited (a later shift already exists)', 409);
      const old = (await query('SELECT summary FROM shifts WHERE id=$1', [id])).rows[0].summary;
      await query(`UPDATE shifts SET status='draft', locked_at=NULL, locked_by=NULL WHERE id=$1`, [id]);
      await audit(id, 'unlock', reason, old);
      return res.json(await loadShift(id));
    }

    if (action === 'notified') {                                      // WhatsApp statement sent to this customer (allowed on closed shifts)
      await query('UPDATE ledger SET notified_at=now() WHERE shift_id=$1 AND customer_id=$2 AND notified_at IS NULL', [id, Number(b.customer_id)]);
      return res.json(await loadShift(id));
    }
    if (sh.status !== 'draft') return fail(res, 'This shift is closed. Unlock it first to edit.', 409);

    switch (action) {
      case 'prices': {
        const rates = {};
        for (const f of FUELS) { const v = numOrNull(b.rates && b.rates[f]); if (!(v > 0 && v < 1000)) return fail(res, `Enter a valid ${f} price`); rates[f] = Math.round(v * 100) / 100; }
        const prev = (await query('SELECT rates FROM shifts WHERE id=$1', [id])).rows[0].rates;
        const prior = (await nextInfo()).rates;
        const changed = FUELS.some((f) => Number(prior[f]) !== rates[f]);
        await query('UPDATE shifts SET rates=$2::jsonb, price_changed=$3, prices_confirmed=true WHERE id=$1', [id, JSON.stringify(rates), changed]);
        await audit(id, 'prices', changed ? `changed from ${JSON.stringify(prev)}` : 'no change', rates);
        break;
      }
      case 'meter': {
        if (!NOZZLES.some((n) => n.id === Number(b.nozzle_id))) return fail(res, 'Unknown nozzle');
        const sets = [], vals = [id, Number(b.nozzle_id)];
        for (const k of ['opening', 'closing']) if (has(b, k)) { const v = numOrNull(b[k]); if (Number.isNaN(v) || (v !== null && v < 0)) return fail(res, `Invalid ${k} reading`); vals.push(v); sets.push(`${k}=$${vals.length}`); }
        if (has(b, 'opening')) { vals.push(b.opening_source === 'scan' ? 'scan' : 'typed'); sets.push(`opening_source=$${vals.length}`); }
        if (has(b, 'worker_id')) { vals.push(b.worker_id ? Number(b.worker_id) : null); sets.push(`worker_id=$${vals.length}`); }
        if (has(b, 'source')) { vals.push(b.source === 'scan' ? 'scan' : 'manual'); sets.push(`source=$${vals.length}`); }
        if (!sets.length) return fail(res, 'Nothing to save');
        try { await query(`UPDATE shift_meters SET ${sets.join(', ')} WHERE shift_id=$1 AND nozzle_id=$2`, vals); }
        catch (e) { if (e.code === '23503') return fail(res, 'Unknown salesperson'); throw e; }
        break;
      }
      case 'dip': {
        if (!TANKS.some((t) => t.id === b.tank)) return fail(res, 'Unknown tank');
        const sets = [], vals = [id, b.tank];
        for (const k of ['dip', 'litres', 'opening_litres']) if (has(b, k)) { const v = numOrNull(b[k]); if (Number.isNaN(v) || (v !== null && v < 0)) return fail(res, `Invalid ${k}`); vals.push(v); sets.push(`${k}=$${vals.length}`); }
        if (has(b, 'source')) { vals.push(b.source === 'chart' ? 'chart' : 'manual'); sets.push(`source=$${vals.length}`); }
        if (has(b, 'opening_litres')) sets.push("opening_source='typed'");
        if (!sets.length) return fail(res, 'Nothing to save');
        await query(`UPDATE shift_dips SET ${sets.join(', ')} WHERE shift_id=$1 AND tank=$2`, vals);
        break;
      }
      case 'add_receipt': {
        const litres = numOrNull(b.litres);
        if (!TANKS.some((t) => t.id === b.tank) || !(litres > 0 && litres < 100000)) return fail(res, 'Enter the tank and litres received');
        await query('INSERT INTO shift_receipts (shift_id, tank, litres, note) VALUES ($1,$2,$3,$4)', [id, b.tank, litres, String(b.note || '').slice(0, 100) || null]);
        break;
      }
      case 'del_receipt': await query('DELETE FROM shift_receipts WHERE id=$1 AND shift_id=$2', [Number(b.receipt_id), id]); break;
      case 'add_extra': {
        const amount = numOrNull(b.amount), item = String(b.item || '').trim().slice(0, 80);
        if (!item || !(amount > 0 && amount < 10_000_000)) return fail(res, 'Enter the item and amount');
        try { await query('INSERT INTO shift_extras (shift_id, item, amount, worker_id) VALUES ($1,$2,$3,$4)', [id, item, amount, b.worker_id ? Number(b.worker_id) : null]); }
        catch (e) { if (e.code === '23503') return fail(res, 'Unknown salesperson'); throw e; }
        break;
      }
      case 'del_extra': await query('DELETE FROM shift_extras WHERE id=$1 AND shift_id=$2', [Number(b.extra_id), id]); break;
      case 'confirm': {
        if (b.all) await query(`UPDATE ledger SET shift_id=$1, confirmed_at=now(), confirmed_by=$2 WHERE confirmed_at IS NULL AND NOT voided`, [id, user.role]);
        else for (const eid of Array.isArray(b.ids) ? b.ids.slice(0, 500) : [])
          await query(`UPDATE ledger SET shift_id=$1, confirmed_at=now(), confirmed_by=$2 WHERE id=$3 AND confirmed_at IS NULL AND NOT voided`, [id, user.role, Number(eid)]);
        break;
      }
      case 'unconfirm': await query('UPDATE ledger SET shift_id=NULL, confirmed_at=NULL, confirmed_by=NULL WHERE id=$1 AND shift_id=$2', [Number(b.entry_id), id]); break;
      case 'lock': {
        const data = await loadShift(id);
        const problems = lockProblems(data);
        if (problems.length) return fail(res, problems[0] + (problems.length > 1 ? ` (and ${problems.length - 1} more)` : ''), 400, { problems });
        const summary = buildSummary(data);
        await query(`UPDATE shifts SET status='locked', summary=$2::jsonb, locked_by=$3, locked_at=now() WHERE id=$1`, [id, JSON.stringify(summary), user.role]);
        await audit(id, 'lock', sh.was_locked ? 're-locked after edit' : null, summary);
        break;
      }
      case 'discard': {
        if (sh.was_locked) return fail(res, 'This shift was already closed once. Fix it and lock it again.', 409);
        await query('UPDATE ledger SET shift_id=NULL, confirmed_at=NULL, confirmed_by=NULL WHERE shift_id=$1', [id]);
        await query('DELETE FROM shifts WHERE id=$1', [id]);
        return res.json({ ok: true });
      }
      default: return fail(res, 'Unknown action');
    }
    return res.json(await loadShift(id));
  } catch (e) { console.error(e); res.status(500).json({ error: errMsg(e) }); }
}
