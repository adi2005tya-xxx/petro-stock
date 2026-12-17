import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// Meter reading safety: no closing below opening (unless reset with a reason), the scan photo is kept, scanned vs typed is recorded
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'meter-test';
const shifts = (await import('../../api/shifts.js')).default; const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
const { loadShift, lockProblems } = await import('../../api/_lib/shift.js');
await init();
const call = async (role, method, query, body) => { let out; await shifts({ method, headers: { authorization: 'Bearer ' + sign(role, { name: role + ' user' }) }, query: query || {}, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };
const JPEG = 'data:image/jpeg;base64,' + Buffer.from('not really a picture but a valid base64 body').toString('base64');
let id;
test('setup: a draft shift with opening readings', async () => {
  id = (await db.query(`INSERT INTO shifts (shift_date, shift_no, status, rates) VALUES ('2026-12-17', 1, 'draft', '{"Petrol":100,"Diesel":90}'::jsonb) RETURNING id`)).rows[0].id;
  await db.query(`INSERT INTO shift_meters (shift_id, nozzle_id, opening) VALUES ($1,1,1000),($1,2,5000)`, [id]);
});
const meter = (body, role = 'ledger') => call(role, 'POST', {}, { action: 'meter', id, ...body });

test('a closing reading lower than the opening one is refused with the opening value in the message', async () => {
  const r = await meter({ nozzle_id: 1, closing: 900, source: 'manual' }); assert.equal(r.s, 400); assert.match(r.d.error, /Closing reading cannot be less than opening \(1000\)/);
  assert.equal((await db.query('SELECT closing FROM shift_meters WHERE shift_id=$1 AND nozzle_id=1', [id])).rows[0].closing, null);                    // nothing was saved
  assert.equal((await meter({ nozzle_id: 1, closing: 1000, source: 'manual' })).s, 200);                                                             // equal is fine
});
test('meter reset / rolled over: only with a reason; it is audited and counts again from zero; a normal reading clears it', async () => {
  assert.equal((await meter({ nozzle_id: 1, closing: 12, rollover: true })).s, 400);                                                                  // no reason
  assert.equal((await meter({ nozzle_id: 1, closing: 12, rollover: true, reason: 'ab' })).s, 400);
  const ok = await meter({ nozzle_id: 1, closing: 12.5, rollover: true, reason: 'Meter rolled over at 9,99,999', source: 'manual' }, 'owner'); assert.equal(ok.s, 200, JSON.stringify(ok.d));
  const row = (await db.query('SELECT closing::float8 AS c, reset_reason, reset_by, reset_at FROM shift_meters WHERE shift_id=$1 AND nozzle_id=1', [id])).rows[0];
  assert.equal(row.c, 12.5); assert.equal(row.reset_reason, 'Meter rolled over at 9,99,999'); assert.equal(row.reset_by, 'owner user'); assert.ok(row.reset_at);
  const au = (await db.query(`SELECT role, reason, snapshot FROM shift_audit WHERE shift_id=$1 AND action='meter_reset'`, [id])).rows; assert.equal(au.length, 1); assert.equal(au[0].reason, 'Meter rolled over at 9,99,999'); assert.equal(au[0].snapshot.opening, 1000);
  const d = await loadShift(id); assert.equal(d.summary.meters.find((m) => m.nozzle_id === 1).litres, 12.5); assert.equal(d.summary.meters.find((m) => m.nozzle_id === 1).reset, 'Meter rolled over at 9,99,999');
  assert.ok(!lockProblems(d).some((p) => /lower than opening/.test(p)));                                                                              // the closing step will not complain
  assert.equal((await meter({ nozzle_id: 1, closing: 20 })).s, 200);                                                                                  // still a reset meter: a later correction under the opening value is fine
  assert.equal((await meter({ nozzle_id: 1, closing: 1200, source: 'manual' })).s, 200);                                                             // a normal reading again
  assert.equal((await db.query('SELECT reset_reason FROM shift_meters WHERE shift_id=$1 AND nozzle_id=1', [id])).rows[0].reset_reason, null);
  assert.equal((await meter({ nozzle_id: 1, closing: 5 })).s, 400);                                                                                   // and the block is back
});
test('the scan photo is stored with the reading, kept for the history, and replaced by a typed reading', async () => {
  assert.equal((await meter({ nozzle_id: 2, closing: 5600, source: 'scan', photo: JPEG })).s, 200);
  assert.equal((await meter({ nozzle_id: 2, photo: 'data:text/html;base64,AAAA' })).s, 400);                                                         // only a small jpeg
  assert.equal((await meter({ nozzle_id: 2, photo: 'data:image/jpeg;base64,' + 'A'.repeat(400000) })).s, 400);
  let d = await loadShift(id); const m2 = d.meters.find((m) => m.nozzle_id === 2); assert.equal(m2.has_photo, true); assert.equal(m2.source, 'scan'); assert.equal(d.summary.meters.find((m) => m.nozzle_id === 2).has_photo, true);
  assert.equal(JSON.stringify(d).includes(JPEG), false);                                                                                              // the picture itself is never inside the shift payload
  const p = await call('ledger', 'GET', { photo: '1', shift: id, nozzle: 2 }); assert.equal(p.s, 200); assert.equal(p.d.photo, JPEG);
  assert.equal((await call('sales', 'GET', { photo: '1', shift: id, nozzle: 2 })).s, 403);
  // history: lock the shift as it is and look at it in the history list
  await db.query(`UPDATE shift_meters SET closing=1300 WHERE shift_id=$1 AND nozzle_id=1`, [id]);
  d = await loadShift(id); await db.query(`UPDATE shifts SET status='locked', locked_at=now(), summary=$2::jsonb WHERE id=$1`, [id, JSON.stringify(d.summary)]);
  const h = (await call('owner', 'GET', { history: '1', limit: '10' })).d.shifts.find((s) => s.id === id);
  const hm = h.meters.find((m) => m.nozzle_id === 2); assert.equal(hm.has_photo, true); assert.equal(hm.source, 'scan'); assert.equal(h.meters.find((m) => m.nozzle_id === 1).has_photo, false);
  await db.query(`UPDATE shifts SET status='draft', locked_at=NULL WHERE id=$1`, [id]);
  assert.equal((await meter({ nozzle_id: 2, closing: 5650, source: 'manual' })).s, 200);                                                             // typed afterwards
  d = await loadShift(id); const t = d.meters.find((m) => m.nozzle_id === 2); assert.equal(t.has_photo, false); assert.equal(t.source, 'manual');
});
