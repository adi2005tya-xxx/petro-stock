import { query, init, errMsg } from './_lib/db.js';
import { useLayout } from './_lib/layout.js';
import { authed } from './_lib/auth.js';
import { NOZZLES, TANKS, FUELS, LAYOUT } from '../shared/pump.js';
import { ccMeta, ccAdd, ccCancel, ccList, ccEntry } from './_lib/cashcount.js';
import { testingDefaults, loadShift, loadTally, nextInfo, buildSummary, lockProblems, numOrNull, crewCounts, crewDefaultFor, saveAttendance, applyCrewRule, crewAssign, collectionsFor, currentShift, shiftAfter, DENOMS } from './_lib/shift.js';

const fail = (res, msg, code = 400, extra = {}) => res.status(code).json({ error: msg, ...extra });
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Shift close: one record per shift (2 a day). Managers close shifts; the owner counts the cash (tally) and sees the dashboard.
// Everything the owner's home screen shows
async function dashboard() {
  const rows = (q, p) => query(q, p).then((r) => r.rows);
  const lastP = rows(`SELECT id, to_char(shift_date,'YYYY-MM-DD') AS shift_date, shift_no, locked_at, tallied_at, summary FROM shifts WHERE status='locked' ORDER BY shift_date DESC, shift_no DESC LIMIT 1`);
  const BAL = `SUM(CASE WHEN l.voided THEN 0 WHEN l.kind='debt' THEN l.amount ELSE -l.amount END)`;
  const debtorsP = rows(`SELECT c.id, c.name, ${BAL}::float8 AS balance FROM customers c JOIN ledger l ON l.customer_id=c.id WHERE NOT c.hidden GROUP BY c.id, c.name HAVING ${BAL} > 0 ORDER BY balance DESC LIMIT 8`);
  const owedP = rows(`SELECT COALESCE(SUM(b),0)::float8 AS total, count(*)::int AS people FROM (SELECT ${BAL} AS b FROM customers c JOIN ledger l ON l.customer_id=c.id WHERE NOT c.hidden GROUP BY c.id HAVING ${BAL} > 0) x`);
  const parts = {
    to_tally: rows(`SELECT id, to_char(shift_date,'YYYY-MM-DD') AS shift_date, shift_no, summary->'totals' AS totals FROM shifts WHERE status='locked' AND tallied_at IS NULL ORDER BY shift_date DESC, shift_no DESC LIMIT 30`),
    trend: rows(`SELECT to_char(shift_date,'YYYY-MM-DD') AS date, shift_no, (summary->'totals'->>'sales')::float8 AS sales FROM shifts WHERE status='locked' ORDER BY shift_date DESC, shift_no DESC LIMIT 14`),
    shortages: rows(`SELECT t.worker_name AS name, count(*)::int AS shifts, SUM(t.handed - t.needed)::float8 AS diff FROM shift_tally t JOIN shifts s ON s.id=t.shift_id WHERE s.tallied_at IS NOT NULL AND s.shift_date >= current_date - 30 GROUP BY t.worker_name ORDER BY diff`),
    tallied: rows(`SELECT s.id, to_char(s.shift_date,'YYYY-MM-DD') AS shift_date, s.shift_no, SUM(t.needed)::float8 AS needed, SUM(t.handed)::float8 AS handed FROM shifts s JOIN shift_tally t ON t.shift_id=s.id WHERE s.tallied_at IS NOT NULL GROUP BY s.id ORDER BY s.shift_date DESC, s.shift_no DESC LIMIT 10`),
  };
  // all the independent queries run together (the connection pool allows a few at once)
  const [last, debtors, owed, to_tally, trend, shortages, tallied] = await Promise.all([lastP, debtorsP, owedP, parts.to_tally, parts.trend, parts.shortages, parts.tallied]);
  const l = last[0] || null;
  return { to_tally, trend: trend.reverse(), debtors, owed: owed[0], shortages, tallied,
    latest: l && { id: l.id, date: l.shift_date, no: l.shift_no, tallied: !!l.tallied_at, totals: l.summary.totals, fuelTotals: l.summary.fuelTotals, stock: l.summary.stock, workers: l.summary.workers, payments: l.summary.payments, debt: l.summary.debt } };
}

export default async function handler(req, res) {
  const user = authed(req, res, ['stock', 'ledger', 'owner', 'sales']); if (!user) return;
  if (user.role === 'sales') {                                         // a worker reaches the cash count and nothing else here
    const act = (req.body || {}).action, ok = (req.method === 'GET' && req.query && req.query.cashcount === 'list') || (req.method === 'POST' && ['cashcount_add', 'cashcount_cancel', 'cashcount_entry'].includes(act));
    if (!ok) return res.status(403).json({ error: 'Your role cannot do this' });
  }
  try {
    await init(); await useLayout(user);
    if ((req.query && req.query.reminders !== undefined) || String((req.body || {}).action || '').startsWith('rem_')) return (await import('./_lib/reminders.js')).default(req, res, user);       // owner reminders (to-do)

    if (req.query && (req.query.dsr || req.query.dsr_layout || (req.body && req.body.action === 'dsr_layout'))) return (await import('./_lib/dsrRoutes.js')).default(req, res, user);       // owner only (checked there)

    if (req.method === 'GET') {
      if (req.query.dashboard) return res.json(await dashboard());
      if (req.query.cashcount) {                // the cash count section (manager and owner; salespeople never reach this function)
        if (req.query.cashcount === 'meta') return res.json(await ccMeta((await currentShift()).names, user));
        return res.json(await ccList(user, req.query));
      }
      if (req.query.changes) {                  // the owner's change history: every report edit and meter reset with its reason
        if (user.role !== 'owner') return fail(res, 'Only the owner can see the change history', 403);
        const rows = (await query(`SELECT a.action, a.reason, a.role, a.at, to_char(s.shift_date,'YYYY-MM-DD') AS date, s.shift_no AS no FROM shift_audit a JOIN shifts s ON s.id=a.shift_id WHERE a.action IN ('unlock','meter_reset') ORDER BY a.id DESC LIMIT 100`)).rows;
        return res.json({ changes: rows });
      }
      if (req.query.meterlog) {                 // the owner's list of past meter readings (the photo itself is fetched one at a time with ?photo=)
        if (user.role !== 'owner') return fail(res, 'Only the owner can see past meter readings', 403);
        const rows = (await query(`SELECT m.shift_id, m.nozzle_id, m.opening::float8 AS opening, m.closing::float8 AS closing, m.source, (m.photo IS NOT NULL) AS has_photo, m.reset_reason, w.name AS worker, to_char(s.shift_date,'YYYY-MM-DD') AS date, s.shift_no AS no
          FROM shift_meters m JOIN shifts s ON s.id=m.shift_id LEFT JOIN workers w ON w.id=m.worker_id WHERE m.closing IS NOT NULL ORDER BY s.shift_date DESC, s.shift_no DESC, m.nozzle_id LIMIT 120`)).rows;
        const nm = Object.fromEntries(NOZZLES.map((n) => [n.id, n.label || n.name || ('Meter ' + n.id)]));
        return res.json({ readings: rows.map((r) => ({ ...r, meter: nm[r.nozzle_id] })) });
      }
      if (req.query.photo) {                    // the photo kept with one meter reading
        const r = (await query('SELECT photo FROM shift_meters WHERE shift_id=$1 AND nozzle_id=$2', [Number(req.query.shift), Number(req.query.nozzle)])).rows[0];
        return r && r.photo ? res.json({ photo: r.photo }) : fail(res, 'No photo', 404);
      }
      if (req.query.range) {                    // every closed shift between two dates (for the owner's download): totals and the cash tally of each
        if (user.role !== 'owner') return fail(res, 'Only the owner can download a date range', 403);
        const from = String(req.query.from || ''), to = String(req.query.to || '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) return fail(res, 'Pick a start and an end date');
        const list = (await query(`SELECT id, to_char(shift_date,'YYYY-MM-DD') AS date, shift_no AS no, locked_at, locked_by, tallied_at, tallied_by, summary FROM shifts WHERE status='locked' AND shift_date BETWEEN $1 AND $2 ORDER BY shift_date, shift_no LIMIT 400`, [from, to])).rows;
        const out = [];
        for (const w of list) { const t = await loadTally(w.id, w.summary); out.push({ id: w.id, date: w.date, no: w.no, locked_at: w.locked_at, locked_by: w.locked_by, tallied_at: w.tallied_at, tallied_by: w.tallied_by, totals: w.summary && w.summary.totals, fuel_totals: w.summary && w.summary.fuelTotals, meters: (w.summary && w.summary.meters) || [], tally: t.rows.map((r) => ({ name: r.name, needed: r.needed, handed: r.handed })) }); }
        return res.json({ shifts: out });
      }
      if (req.query.history) {                  // every closed shift with its machines (opening, closing, difference, rate, total), newest first
        const lim = Math.min(Math.max(Number(req.query.limit) || 60, 1), 200), off = Math.max(Number(req.query.offset) || 0, 0);
        const rows = (await query(`SELECT id, to_char(shift_date,'YYYY-MM-DD') AS date, shift_no AS no, tallied_at, summary->'meters' AS meters, summary->'fuelTotals' AS fuel_totals, summary->'totals' AS totals
          FROM shifts WHERE status='locked' ORDER BY shift_date DESC, shift_no DESC LIMIT $1 OFFSET $2`, [lim, off])).rows;
        const total = (await query(`SELECT count(*)::int AS n FROM shifts WHERE status='locked'`)).rows[0].n;
        return res.json({ shifts: rows, total });
      }
      if (req.query.pending) {                  // the Tally page: shifts whose cash is still to be counted (closed ones, the running one, the next one) and the completed ones
        const cs = await currentShift();
        const people = (await query('SELECT name FROM workers WHERE active ORDER BY name')).rows.map((r) => r.name);
        const fuelOf = Object.fromEntries(NOZZLES.map((n) => [n.id, n.fuel]));
        // who is planned on which machine for a shift that has no readings yet: the crew chosen when the last shift was closed
        const lastLocked = (await query(`SELECT next_crew FROM shifts WHERE status='locked' ORDER BY shift_date DESC, shift_no DESC LIMIT 1`)).rows[0];
        const planned = [];
        for (const n of NOZZLES) {
          const wid = lastLocked && lastLocked.next_crew ? Number(lastLocked.next_crew[n.id]) : 0;
          const nm = wid ? ((await query('SELECT name FROM workers WHERE id=$1', [wid])).rows[0] || {}).name : null;
          planned.push({ nozzle_id: n.id, fuel: n.fuel, name: nm || null });
        }
        const doneN = Math.min(Math.max(parseInt(req.query.done, 10) || 10, 1), 200);
        const doneTotal = (await query(`SELECT count(*)::int AS n FROM shifts WHERE status='locked' AND tallied_at IS NOT NULL`)).rows[0].n;
        const closedInfo = (w) => ({ sales: w.summary && w.summary.totals ? w.summary.totals.sales : null, petrol_l: w.summary && w.summary.fuelTotals && w.summary.fuelTotals.Petrol ? w.summary.fuelTotals.Petrol.litres : null, diesel_l: w.summary && w.summary.fuelTotals && w.summary.fuelTotals.Diesel ? w.summary.fuelTotals.Diesel.litres : null, locked_at: w.locked_at, locked_by: w.locked_by, tallied_at: w.tallied_at, tallied_by: w.tallied_by, crew: ((w.summary && w.summary.meters) || []).map((m) => ({ nozzle_id: m.nozzle_id, fuel: m.fuel, name: m.worker || null })) });
        const out = [];
        // completed shifts (faded, below the pending ones)
        for (const w of (await query(`SELECT id, to_char(shift_date,'YYYY-MM-DD') AS date, shift_no AS no, summary, locked_at, locked_by, tallied_at, tallied_by FROM (SELECT * FROM shifts WHERE status='locked' AND tallied_at IS NOT NULL ORDER BY shift_date DESC, shift_no DESC LIMIT ${doneN}) x ORDER BY shift_date DESC, shift_no DESC`)).rows) {
          const t = await loadTally(w.id, w.summary);
          out.push({ key: `${w.date}#${w.no}`, date: w.date, no: w.no, status: 'tallied', id: w.id, ...closedInfo(w), workers: t.rows.map((r) => ({ name: r.name, needed: r.needed, extra: !!r.extra, collections: r.collections || [] })) });
        }
        const done = out.slice();
        out.length = 0;
        for (const w of (await query(`SELECT id, to_char(shift_date,'YYYY-MM-DD') AS date, shift_no AS no, summary, locked_at, locked_by, tallied_at, tallied_by FROM shifts WHERE status='locked' AND tallied_at IS NULL ORDER BY shift_date, shift_no LIMIT 8`)).rows) {
          const t = await loadTally(w.id, w.summary);
          out.push({ key: `${w.date}#${w.no}`, date: w.date, no: w.no, status: 'closed', id: w.id, ...closedInfo(w), workers: t.rows.map((r) => ({ name: r.name, needed: r.needed, extra: !!r.extra, collections: r.collections || [] })) });
        }
        let cur = { date: cs.date, no: cs.no };
        for (let i = 0; i < 2; i++) {
          const colls = await collectionsFor(cur.date, cur.no);
          let crew = planned;
          if (i === 0 && cs.draft_id) {
            const rows = (await query('SELECT m.nozzle_id, w.name FROM shift_meters m LEFT JOIN workers w ON w.id = m.worker_id WHERE m.shift_id=$1 ORDER BY m.nozzle_id', [cs.draft_id])).rows;
            if (rows.some((r) => r.name)) crew = rows.map((r) => ({ nozzle_id: r.nozzle_id, fuel: fuelOf[r.nozzle_id], name: r.name || null }));
          }
          const names = [...new Set([...crew.map((c) => c.name).filter(Boolean), ...colls.map((c) => c.worker_name)])];
          out.push({ key: `${cur.date}#${cur.no}`, date: cur.date, no: cur.no, status: i === 0 ? 'running' : 'upcoming', id: null, draft: i === 0 && !!cs.draft_id, crew, workers: names.map((n) => ({ name: n, needed: null, collections: colls.filter((c) => c.worker_name === n) })) });
          cur = shiftAfter(cur.date, cur.no);
        }
        for (const s of [...out, ...done]) { s.collected = Math.round(s.workers.reduce((a, w) => a + w.collections.reduce((x, c) => x + c.total, 0), 0) * 100) / 100; s.needed = s.status === 'closed' || s.status === 'tallied' ? Math.round(s.workers.reduce((a, w) => a + w.needed, 0) * 100) / 100 : null; }
        return res.json({ pending: out, done, done_total: doneTotal, shifts: [...done.slice().reverse(), ...out], people, denoms: DENOMS });
      }
      if (req.query.current) {                  // the shift that is running now, who is on it, and the cash collected so far
        const cs = await currentShift();
        const people = (await query('SELECT name FROM workers WHERE active ORDER BY name')).rows.map((r) => r.name);
        return res.json({ shift: cs, collections: await collectionsFor(cs.date, cs.no), people, denoms: DENOMS });
      }
      if (req.query.id) { const d = await loadShift(Number(req.query.id)); return d ? res.json(d) : fail(res, 'Shift not found', 404); }
      const draft = (await query(`SELECT id FROM shifts WHERE status='draft' ORDER BY id DESC LIMIT 1`)).rows[0];
      const past = (await query(`SELECT id, to_char(shift_date,'YYYY-MM-DD') AS shift_date, shift_no, locked_at, locked_by, tallied_at, summary->'totals' AS totals, summary->'fuelTotals' AS fuel_totals, summary->'debt' AS debt,
          (SELECT count(*)::int FROM ledger l WHERE l.shift_id = shifts.id AND NOT l.voided) AS wa_total,
          (SELECT count(*)::int FROM ledger l WHERE l.shift_id = shifts.id AND NOT l.voided AND l.notified_at IS NULL) AS wa_left
        FROM shifts WHERE status='locked' ORDER BY shift_date DESC, shift_no DESC LIMIT 120`)).rows;
      return res.json({ draft: draft ? await loadShift(draft.id) : null, next: await nextInfo(), past });
    }
    if (req.method !== 'POST') return fail(res, 'Method not allowed', 405);

    const b = req.body || {}, action = b.action, id = Number(b.id);
    if (action === 'cashcount_add') { try { return res.json(await ccAdd(user, b)); } catch (e) { if (e.status) return fail(res, e.message, e.status); throw e; } }
    if (action === 'cashcount_entry') { try { return res.json(await ccEntry(user, b)); } catch (e) { if (e.status) return fail(res, e.message, e.status); throw e; } }
    if (action === 'cashcount_cancel') { try { return res.json(await ccCancel(user, b)); } catch (e) { if (e.status) return fail(res, e.message, e.status); throw e; } }
    const isTally = String(action || '').startsWith('tally_');
    if (isTally && user.role !== 'owner') return fail(res, 'Only the owner can count the cash', 403);
    const audit = (shiftId, act, reason, snapshot) => query('INSERT INTO shift_audit (shift_id, role, action, reason, snapshot) VALUES ($1,$2,$3,$4,$5::jsonb)', [shiftId, user.role, act, reason || null, snapshot ? JSON.stringify(snapshot) : null]);

    if (action === 'tally_collect_add') {                              // the owner collects cash from someone (can happen several times in a shift)
      const date = String(b.date || ''), no = Number(b.no), who = String(b.worker_name || '').trim().slice(0, 60);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(Number.isInteger(no) && no >= 1 && no <= LAYOUT.shifts)) return fail(res, 'Unknown shift');
      if (!who) return fail(res, 'Choose who paid');
      const notes = {}; let total = 0;
      for (const d of DENOMS) { const n = Math.floor(Number((b.notes || {})[d] || 0)); if (!(n >= 0 && n <= 9999)) return fail(res, 'Invalid note count'); if (n) { notes[d] = n; total += n * d; } }
      const other = Number(b.other || 0); if (!(other >= 0 && other < 1e8)) return fail(res, 'Invalid amount');
      total = Math.round((total + other) * 100) / 100;
      if (!(total > 0)) return fail(res, 'Enter the notes counted or an amount');
      let when = null;                                                  // when the cash was really taken (a late entry, e.g. after a holiday, can say so)
      if (b.collected_at) { const t = new Date(b.collected_at); if (Number.isNaN(t.getTime()) || t.getTime() > Date.now() + 3600e3 || t.getTime() < Date.now() - 90 * 86400e3) return fail(res, 'Check the date the cash was collected'); when = t.toISOString(); }
      const sh0 = (await query('SELECT tallied_at FROM shifts WHERE shift_date=$1 AND shift_no=$2', [date, no])).rows[0];
      if (sh0 && sh0.tallied_at) return fail(res, 'This shift is already tallied. Reopen it to add cash.', 409);
      const seq = (await query('SELECT COALESCE(MAX(seq),0)+1 AS n FROM collections WHERE shift_date=$1 AND shift_no=$2 AND worker_name=$3', [date, no, who])).rows[0].n;
      await query('INSERT INTO collections (shift_date, shift_no, worker_name, seq, notes, other, total, note, by_name, collected_at) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,COALESCE($10::timestamptz, now()))',
        [date, no, who, seq, JSON.stringify(notes), Math.round(other * 100) / 100, total, String(b.note || '').slice(0, 200) || null, user.name || 'Owner', when]);
      return res.status(201).json({ ok: true, collections: await collectionsFor(date, no) });
    }
    if (action === 'tally_collect_del') {                              // the owner removes a collection entered by mistake (until the shift is tallied)
      const row = (await query(`SELECT c.id, to_char(c.shift_date,'YYYY-MM-DD') AS d, c.shift_no AS n, s.tallied_at FROM collections c LEFT JOIN shifts s ON s.shift_date=c.shift_date AND s.shift_no=c.shift_no WHERE c.id=$1`, [Number(b.collection_id)])).rows[0];
      if (!row) return fail(res, 'Collection not found', 404);
      if (row.tallied_at) return fail(res, 'This shift is already tallied. Reopen it to change the cash.', 409);
      await query('DELETE FROM collections WHERE id=$1', [row.id]);
      return res.json({ ok: true, collections: await collectionsFor(row.d, row.n) });
    }
    if (action === 'start') {
      const existing = (await query(`SELECT id FROM shifts WHERE status='draft' ORDER BY id DESC LIMIT 1`)).rows[0];
      if (existing) return res.json(await loadShift(existing.id));
      const info = await nextInfo();
      const date = b.date || info.date, no = Number(b.shift_no || info.no);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(Number.isInteger(no) && no >= 1 && no <= LAYOUT.shifts)) return fail(res, 'Invalid date or shift number');
      let sid;
      try { sid = (await query('INSERT INTO shifts (shift_date, shift_no, rates, opened_by, crew_default) VALUES ($1,$2,$3::jsonb,$4,$5) RETURNING id', [date, no, JSON.stringify(info.rates), user.role, crewDefaultFor(no, await crewCounts())])).rows[0].id; }
      catch (e) { if (e.code === '23505') return fail(res, 'That shift already exists', 409); throw e; }
      const prevCrew = ((await query(`SELECT next_crew FROM shifts WHERE status='locked' ORDER BY shift_date DESC, shift_no DESC LIMIT 1`)).rows[0] || {}).next_crew;
      const td = await testingDefaults();
      for (const n of NOZZLES) {
        // no salesperson per nozzle any more: the shift has a crew (who was there), asked on the Salesperson step
        const planned = prevCrew && prevCrew[n.id] && !Object.keys(prevCrew).some((k) => /^p\d+$/.test(k)) ? Number(prevCrew[n.id]) : null;       // only an old-style plan, if one was saved
        const w = planned ? { worker_id: planned } : null;
        await query('INSERT INTO shift_meters (shift_id, nozzle_id, opening, opening_source, worker_id, test_litres) VALUES ($1,$2,$3,$4,$5,$6)', [sid, n.id, info.openings[n.id] ?? null, info.first ? 'assumed' : 'carried', w ? w.worker_id : null, no === 1 ? (td.nozzles[n.id] || 0) : 0]);
      }
      for (const t of TANKS) await query('INSERT INTO shift_dips (shift_id, tank, opening_litres, opening_source) VALUES ($1,$2,$3,$4)', [sid, t.id, info.opening_litres[t.id] ?? null, info.first ? 'assumed' : 'carried']);
      await audit(sid, 'start');
      return res.status(201).json(await loadShift(sid));
    }

    if (!id) return fail(res, 'id is required');
    const sh = (await query('SELECT id, status, summary IS NOT NULL AS was_locked, to_char(shift_date,\'YYYY-MM-DD\') AS shift_date, shift_no FROM shifts WHERE id=$1', [id])).rows[0];
    if (!sh) return fail(res, 'Shift not found', 404);

    if (isTally) {
      if (sh.status !== 'locked') return fail(res, 'Close the shift first', 409);
      const tl = await loadTally(id, (await query('SELECT summary FROM shifts WHERE id=$1', [id])).rows[0].summary);
      const done = !!tl.tallied_at;
      if (action === 'tally_reopen') {
        if (!done) return fail(res, 'This shift is not tallied', 409);
        await query('UPDATE shifts SET tallied_at=NULL, tallied_by=NULL, tally_signature=NULL WHERE id=$1', [id]); await audit(id, 'tally_reopen');
      } else if (action === 'tally_save' || action === 'tally_confirm') {
        if (done) return fail(res, 'This shift is already tallied. Reopen it to change the cash.', 409);
        if (action === 'tally_save' || Array.isArray(b.rows)) {
          for (const r of b.rows || []) {
            const w = tl.rows.find((x) => x.name === r.name); if (!w) continue;
            const h = r.handed === '' || r.handed == null ? null : Number(r.handed);
            if (h !== null && !(h >= 0 && h < 1e8)) return fail(res, `Enter a valid amount for ${w.name}`);
            await query(`INSERT INTO shift_tally (shift_id, worker_id, worker_name, needed, handed, note) VALUES ($1,$2,$3,$4,$5,$6)
              ON CONFLICT (shift_id, worker_name) DO UPDATE SET handed=EXCLUDED.handed, note=EXCLUDED.note, needed=EXCLUDED.needed`, [id, w.worker_id, w.name, w.needed, h === null ? null : Math.round(h * 100) / 100, String(r.note || '').slice(0, 200) || null]);
          }
        }
        if (action === 'tally_confirm') {
          const cur = await loadTally(id, (await query('SELECT summary FROM shifts WHERE id=$1', [id])).rows[0].summary);
          const missing = cur.rows.filter((r) => r.handed == null).map((r) => r.name);
          if (missing.length && !b.skip_cash) return fail(res, 'Enter the cash for: ' + missing.join(', '));      // the owner's page confirms a shift without counting cash (skip_cash)
          for (const r of cur.rows) await query(`INSERT INTO shift_tally (shift_id, worker_id, worker_name, needed, handed) VALUES ($1,$2,$3,$4,$5)
            ON CONFLICT (shift_id, worker_name) DO UPDATE SET handed=EXCLUDED.handed, needed=EXCLUDED.needed`, [id, r.worker_id, r.name, r.needed, r.handed]);      // what the instalments add up to, kept for the history
          const sig = typeof b.signature === 'string' && b.signature.length <= 90000 && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(b.signature) ? b.signature : null;
          await query('UPDATE shifts SET tallied_at=now(), tallied_by=$2, tally_signature=$3 WHERE id=$1', [id, user.name || 'Owner', sig]);
          await audit(id, 'tally_confirm', cur.rows.map((r) => `${r.name}: needed ${r.needed}, handed ${r.handed}`).join('; '));
        }
      } else return fail(res, 'Unknown action');
      return res.json(await loadShift(id));
    }

    if (action === 'unlock') {
      if (sh.status !== 'locked') return fail(res, 'This shift is not closed', 409);
      if ((await query('SELECT tallied_at FROM shifts WHERE id=$1', [id])).rows[0].tallied_at) return fail(res, 'The owner has already tallied this shift. Ask the owner to reopen the tally first.', 409);
      const reason = String(b.reason || '').trim();
      // (a remark is not asked for any more: the change is still written to the history with who and when)
      const newer = (await query(`SELECT id FROM shifts WHERE (shift_date, shift_no) > ($1::date, $2) LIMIT 1`, [sh.shift_date, sh.shift_no])).rows[0];
      if (newer && user.role !== 'owner') return fail(res, 'Only the most recent shift can be edited (a later shift already exists). Ask the owner.', 409);      // the owner may correct any saved shift
      const old = (await query('SELECT summary FROM shifts WHERE id=$1', [id])).rows[0].summary;
      await query(`UPDATE shifts SET status='draft', locked_at=NULL, locked_by=NULL WHERE id=$1`, [id]);
      await query('DELETE FROM shift_tally WHERE shift_id=$1', [id]);                     // the amounts change when the shift is edited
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
        const rates = {}, priorRates = (await nextInfo()).rates, src = b.keep ? priorRates : b.rates;      // "No change" goes back to the prices of the last shift
        for (const f of FUELS) { const v = numOrNull(src && src[f]); if (!(v > 0 && v < 1000)) return fail(res, `Enter a valid ${f} price`); rates[f] = Math.round(v * 100) / 100; }
        const prev = (await query('SELECT rates FROM shifts WHERE id=$1', [id])).rows[0].rates;
        const prior = priorRates;
        const changed = FUELS.some((f) => Number(prior[f]) !== rates[f]);
        await query('UPDATE shifts SET rates=$2::jsonb, price_changed=$3, prices_confirmed=true WHERE id=$1', [id, JSON.stringify(rates), changed]);
        await audit(id, 'prices', changed ? `changed from ${JSON.stringify(prev)}` : 'no change', rates);
        break;
      }
      case 'crew_att': {                                                   // who came to this shift: the boxes, the extra workers, and the manager's confirmation
        const def = (await query('SELECT crew_default, shift_no FROM shifts WHERE id=$1', [id])).rows[0];
        const n = def.crew_default ?? crewDefaultFor(def.shift_no, await crewCounts());
        const slots = Array.from({ length: n }, (_, i) => { const v = (Array.isArray(b.slots) ? b.slots : [])[i]; return v === 0 || v === '0' ? 0 : Number(v) > 0 ? Number(v) : null; });
        const extra = (Array.isArray(b.extra) ? b.extra : []).map(Number).filter((x) => x > 0).slice(0, 20);
        const ids = [...new Set([...slots.filter((x) => x > 0), ...extra])];
        if (ids.length && (await query('SELECT id FROM workers WHERE id = ANY($1::int[]) AND active', [ids])).rows.length !== ids.length) return fail(res, 'Choose workers from the list');
        await query('UPDATE shifts SET crew_att=$2::jsonb, crew_default=COALESCE(crew_default,$3) WHERE id=$1', [id, JSON.stringify({ slots, extra, confirmed: !!b.confirmed }), n]);
        await applyCrewRule(id, slots);                                                           // the owner's default: who is on which product or machine
        break;
      }
      case 'next_crew': {                                                  // who works the next shift (asked just before closing this one)
        if (Array.isArray(b.people)) {                                       // a plain list of people (the same person may be listed twice); the keys p1, p2... never match a nozzle
          const list = b.people.map(Number).filter((x) => x > 0).slice(0, 30);
          const okIds = list.length ? new Set((await query('SELECT id FROM workers WHERE id = ANY($1::int[]) AND active', [[...new Set(list)]])).rows.map((r) => r.id)) : new Set();
          const crew2 = {}; list.filter((x) => okIds.has(x)).forEach((x, i) => { crew2['p' + (i + 1)] = x; });
          await query('UPDATE shifts SET next_crew=$2::jsonb WHERE id=$1', [id, JSON.stringify(crew2)]);
          await audit(id, 'next_crew', null, crew2);
          break;
        }
        const crew = {};
        for (const n of NOZZLES) { const raw = (b.crew || {})[n.id]; if (raw === undefined) continue; const wid = Number(raw); if (wid) { if ((await query('SELECT 1 FROM workers WHERE id=$1 AND active', [wid])).rows.length) crew[n.id] = wid; } else crew[n.id] = 0; }       // 0 = nobody on that nozzle
        await query('UPDATE shifts SET next_crew=$2::jsonb WHERE id=$1', [id, JSON.stringify(crew)]);
        await audit(id, 'next_crew', null, crew);
        break;
      }
      case 'testing': {                                                    // the testing litres of this shift (Close shift > Testing > Change), several nozzles at once
        const vals = b.values && typeof b.values === 'object' ? b.values : {}, td = await testingDefaults();
        const cur = Object.fromEntries((await query(`SELECT m.nozzle_id, m.opening::float8 AS opening, m.closing::float8 AS closing, m.reset_reason, (st.status = 'not_in_use') AS unused FROM shift_meters m LEFT JOIN nozzle_shift_status st ON st.shift_id = m.shift_id AND st.nozzle_id = m.nozzle_id WHERE m.shift_id=$1`, [id])).rows.map((r) => [r.nozzle_id, r]));
        const list = [];
        for (const [k, v] of Object.entries(vals)) {
          const nid = Number(k), n = NOZZLES.find((x) => x.id === nid); if (!n) return fail(res, 'Unknown nozzle');
          const l = numOrNull(v); if (l === null || Number.isNaN(l) || l < 0 || l > 1000) return fail(res, `${n.label}: enter the testing litres (0 to 1000)`);
          const c = cur[nid] || {};
          if (c.unused && l > 0) return fail(res, `${n.label} is not in use this shift`);
          if (c.opening != null && c.closing != null && !c.reset_reason && l > c.closing - c.opening + 1e-9) return fail(res, `${n.label}: testing is more than the litres through the meter`);
          list.push([nid, l]);
        }
        for (const [nid, l] of list) await query('UPDATE shift_meters SET test_litres=$3, test_is_default=$4, test_changed_by=$5, test_changed_at=now() WHERE shift_id=$1 AND nozzle_id=$2', [id, nid, l, Math.abs(l - (td.nozzles[nid] ?? 0)) < 1e-9, user.name || user.role]);
        await audit(id, 'testing', null, vals);
        break;
      }
      case 'nozzle_status': {                                              // "Not in use this shift": no reading, no testing, no salesperson needed
        const nid = Number(b.nozzle_id); if (!NOZZLES.some((n) => n.id === nid)) return fail(res, 'Unknown nozzle');
        if (b.status === 'not_in_use') {
          const reason = ['repair', 'no_stock', 'no_staff', 'other'].includes(b.reason) ? b.reason : null;
          await query("INSERT INTO nozzle_shift_status (shift_id, nozzle_id, status, reason, set_by) VALUES ($1,$2,'not_in_use',$3,$4) ON CONFLICT (shift_id, nozzle_id) DO UPDATE SET status='not_in_use', reason=$3, set_by=$4, set_at=now()", [id, nid, reason, user.name || user.role]);
          await query('UPDATE shift_meters SET closing=opening, test_litres=0, test_is_default=false, worker_id=NULL, reset_reason=NULL WHERE shift_id=$1 AND nozzle_id=$2', [id, nid]);
        } else {
          await query('DELETE FROM nozzle_shift_status WHERE shift_id=$1 AND nozzle_id=$2', [id, nid]);
          const td = await testingDefaults();
          await query('UPDATE shift_meters SET closing=CASE WHEN closing = opening THEN NULL ELSE closing END, test_litres=$3, test_is_default=true WHERE shift_id=$1 AND nozzle_id=$2', [id, nid, sh.shift_no === 1 ? (td.nozzles[nid] || 0) : 0]);
        }
        await audit(id, 'nozzle_status', b.reason || null, { nozzle_id: nid, status: b.status });
        break;
      }
      case 'meter': {
        if (!NOZZLES.some((n) => n.id === Number(b.nozzle_id))) return fail(res, 'Unknown nozzle');
        const sets = [], vals = [id, Number(b.nozzle_id)];
        const cur = (await query('SELECT opening::float8 AS opening, closing::float8 AS closing, reset_reason FROM shift_meters WHERE shift_id=$1 AND nozzle_id=$2', [id, Number(b.nozzle_id)])).rows[0] || {};
        for (const k of ['opening', 'closing']) if (has(b, k)) { const v = numOrNull(b[k]); if (Number.isNaN(v) || (v !== null && v < 0)) return fail(res, `Invalid ${k} reading`); vals.push(v); sets.push(`${k}=$${vals.length}`); }
        // a closing reading below the opening one is refused, unless the owner/manager marks the meter as reset / rolled over (with a reason, kept in the audit log)
        if (has(b, 'closing') || has(b, 'opening')) {
          const op = has(b, 'opening') ? numOrNull(b.opening) : cur.opening, cl = has(b, 'closing') ? numOrNull(b.closing) : cur.closing;
          const reason = String(b.reason || '').trim().slice(0, 200);
          if (b.rollover === true && reason.length < 3) return fail(res, 'Give a reason for the meter reset');
          const reset = b.rollover === true ? true : b.rollover === false ? false : !!cur.reset_reason;
          if (cl != null && op != null && cl < op && !reset) return fail(res, `Closing reading cannot be less than opening (${op})`);
          if (reset && cl != null && op != null && cl < op) { vals.push(b.rollover === true ? reason : cur.reset_reason); sets.push(`reset_reason=$${vals.length}`); if (b.rollover === true) { vals.push(user.name || user.role); sets.push(`reset_by=$${vals.length}`); sets.push('reset_at=now()'); } }
          else if (cur.reset_reason) sets.push('reset_reason=NULL', 'reset_by=NULL', 'reset_at=NULL');                  // a normal reading again: the reset flag goes
          if (b.rollover === true && cl != null && op != null && cl < op) await audit(id, 'meter_reset', reason, { nozzle_id: Number(b.nozzle_id), opening: op, closing: cl });
        }
        if (has(b, 'photo')) {                                                                          // the picture the scan read, kept with the reading
          if (b.photo === null) sets.push('photo=NULL');
          else if (typeof b.photo === 'string' && b.photo.length <= 320000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(b.photo)) { vals.push(b.photo); sets.push(`photo=$${vals.length}`); }
          else return fail(res, 'Invalid photo');
        } else if (has(b, 'closing') && b.source !== 'scan') sets.push('photo=NULL');                      // a typed reading replaces a scanned one: the old picture no longer matches
        if (has(b, 'opening')) { vals.push(b.opening_source === 'scan' ? 'scan' : 'typed'); sets.push(`opening_source=$${vals.length}`); }
        if (has(b, 'worker_id')) { vals.push(b.worker_id ? Number(b.worker_id) : null); sets.push(`worker_id=$${vals.length}`); }
        if (has(b, 'source')) { vals.push(b.source === 'scan' ? 'scan' : 'manual'); sets.push(`source=$${vals.length}`); }
        if (has(b, 'test_litres')) {                                                                   // fuel taken out for testing on this nozzle (counted as credit)
          const t = numOrNull(b.test_litres); if (t !== null && (Number.isNaN(t) || t < 0 || t > 1000)) return fail(res, 'Testing quantity must be between 0 and 1000 litres');
          vals.push(t || 0); sets.push(`test_litres=$${vals.length}`);
          if (b.test_default === true) await query('INSERT INTO test_defaults (nozzle_id, litres, set_by, updated_at) VALUES ($1,$2,$3,now()) ON CONFLICT (nozzle_id) DO UPDATE SET litres=$2, set_by=$3, updated_at=now()', [Number(b.nozzle_id), t || 0, user.name || user.role]);
        }
        if (!sets.length) return fail(res, 'Nothing to save');
        try { await query(`UPDATE shift_meters SET ${sets.join(', ')} WHERE shift_id=$1 AND nozzle_id=$2`, vals); }
        catch (e) { if (e.code === '23503') return fail(res, 'Unknown salesperson'); throw e; }
        break;
      }
      case 'dip': {
        if (!TANKS.some((t) => t.id === b.tank)) return fail(res, 'Unknown tank');
        const sets = [], vals = [id, b.tank];
        for (const k of ['dip', 'litres', 'opening_litres', 'water_dip']) if (has(b, k)) { const v = numOrNull(b[k]); if (Number.isNaN(v) || (v !== null && v < 0)) return fail(res, `Invalid ${k}`); vals.push(v); sets.push(`${k}=$${vals.length}`); }
        if (has(b, 'source')) { vals.push(b.source === 'chart' ? 'chart' : 'manual'); sets.push(`source=$${vals.length}`); }
        if (has(b, 'opening_litres')) sets.push("opening_source='typed'");
        if (!sets.length) return fail(res, 'Nothing to save');
        await query(`UPDATE shift_dips SET ${sets.join(', ')} WHERE shift_id=$1 AND tank=$2`, vals);
        // a tank with no earlier stock (a new tank): its first reading is taken as the opening stock until the real figure is typed
        if (!has(b, 'opening_litres') && numOrNull(b.litres) != null) await query("UPDATE shift_dips SET opening_litres=$3, opening_source='assumed' WHERE shift_id=$1 AND tank=$2 AND opening_litres IS NULL", [id, b.tank, numOrNull(b.litres)]);
        if (b.lean === true) { const o = (await query('SELECT opening_litres::float8 AS opening_litres, opening_source FROM shift_dips WHERE shift_id=$1 AND tank=$2', [id, b.tank])).rows[0] || {}; return res.json({ lean: true, tank: b.tank, dip: numOrNull(b.dip), litres: numOrNull(b.litres), opening_litres: o.opening_litres ?? null, opening_source: o.opening_source ?? null }); }      // the tank reading screen only needs this back, not the whole shift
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
        let data = await loadShift(id);
        const problems = lockProblems(data);                                  // never a reason to stop: they are kept as remarks on the report
        // cash the owner took from creditors is not the manager's to confirm: it simply counts in this shift
        await query(`UPDATE ledger SET shift_id=$1, confirmed_at=now(), confirmed_by='owner' WHERE kind='payment' AND by_role='owner' AND confirmed_at IS NULL AND NOT voided`, [id]);
        data = await loadShift(id);
        const un = (await query(`SELECT reason FROM shift_audit WHERE shift_id=$1 AND action='unlock' ORDER BY at DESC, id DESC LIMIT 1`, [id])).rows[0];
        const att = await saveAttendance(id, user, sh.was_locked ? 'Corrected after closing' + (un && un.reason ? ': ' + un.reason : '') : null);
        const summary = buildSummary(data); summary.remarks = [...problems, ...((att && att.remarks) || [])];
        if (att) summary.attendance = { present: att.present, default: att.default, names: att.names };
        { const asg = await crewAssign(); summary.assign = asg ? { mode: asg.mode } : null; }
        await query(`UPDATE shifts SET status='locked', summary=$2::jsonb, locked_by=$3, locked_at=now() WHERE id=$1`, [id, JSON.stringify(summary), user.name || user.role]);       // the manager's own name; the role only when the login has no name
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
    if (b.lean === true && ['meter', 'testing', 'next_crew'].includes(b.action)) return res.json({ lean: true, action: b.action });       // the screen already shows the change: no need to rebuild the whole shift
    return res.json(await loadShift(id));
  } catch (e) { console.error(e); res.status(500).json({ error: errMsg(e) }); }
}
