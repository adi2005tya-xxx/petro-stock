import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// Attendance inside Close shift: the owner's default headcount, the boxes, extras, duplicates, closing, the monthly report and owner corrections
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'att-test';
const shifts = (await import('../../api/shifts.js')).default, workers = (await import('../../api/workers.js')).default, rates = (await import('../../api/rates.js')).default;
const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
await init();
const mk = (h) => async (role, method, body, q = {}, name) => { let out; await h({ method, headers: { authorization: 'Bearer ' + sign(role, { name: name || role }) }, query: q, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };
const S = mk(shifts), W = mk(workers), R = mk(rates);
const wid = {}; for (const n of ['Ramesh', 'Suresh', 'Mahesh', 'Dinesh']) wid[n] = (await db.query(`INSERT INTO workers (name, role) VALUES ($1,'salesperson') RETURNING id`, [n])).rows[0].id;
const start = async (date, no) => (await S('ledger', 'POST', { action: 'start', date, shift_no: no })).d.shift.id;
const crew = (id, body) => S('ledger', 'POST', { action: 'crew_att', id, ...body });
const close = (id) => S('ledger', 'POST', { action: 'lock', id });
const att = async (month, role = 'owner', name) => (await W(role, 'GET', null, { attendance: '1', month }, name)).d;

test('the default is 2 for Day and Night, and a new shift gets that many boxes with nothing counted as present', async () => {
  const id = await start('2026-12-01', 1);
  const d = (await S('ledger', 'GET', null, { id })).d;
  assert.equal(d.crew.default, 2); assert.equal(d.crew.slots.length, 2); assert.equal(d.crew.present, 0); assert.equal(d.crew.complete, false);
});
test('2 of 2: two different workers, confirmed, are saved at closing', async () => {
  const id = await start('2026-12-02', 1);
  assert.equal((await crew(id, { slots: [wid.Ramesh, wid.Suresh], extra: [], confirmed: true })).d.crew.present, 2);
  const r = await close(id); assert.equal(r.d.shift.status, 'locked'); assert.deepEqual(r.d.summary.attendance, { present: 2, default: 2, names: ['Ramesh', 'Suresh'] });
  assert.ok(!r.d.summary.remarks.some((x) => /Attendance/.test(x)));
});
test('1 of 2: "No one came" in one box is allowed; only one person counts as present', async () => {
  const id = await start('2026-12-03', 1);
  await crew(id, { slots: [wid.Ramesh, 0], extra: [], confirmed: true });
  const r = await close(id); assert.equal(r.d.summary.attendance.present, 1); assert.equal(r.d.summary.attendance.default, 2);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM shift_attendance WHERE shift_id=$1', [id])).rows[0].n, 1);
});
test('an empty box is not present; closing still works but the report carries a remark', async () => {
  const id = await start('2026-12-04', 1);
  await crew(id, { slots: [wid.Ramesh, null], extra: [], confirmed: true });
  const r = await close(id); assert.equal(r.d.summary.attendance.present, 1); assert.ok(r.d.summary.remarks.some((x) => /left empty/.test(x)));
});
test('a third worker can be added for this shift only: 3 of 2 (1 extra)', async () => {
  const id = await start('2026-12-05', 1);
  const c = (await crew(id, { slots: [wid.Ramesh, wid.Suresh], extra: [wid.Mahesh], confirmed: true })).d.crew;
  assert.equal(c.present, 3); assert.equal(c.extraCount, 1); assert.equal(c.default, 2);
  const r = await close(id); assert.equal(r.d.summary.attendance.present, 3);
  assert.equal((await R('owner', 'GET', null, { crew: '1' })).d.day, 2);                         // the default did not move
  assert.equal((await db.query('SELECT extra FROM shift_attendance WHERE shift_id=$1 AND worker_id=$2', [id, wid.Mahesh])).rows[0].extra, true);
});
test('the same worker can be in several boxes and counts once for each box', async () => {
  const id = await start('2026-12-06', 1);
  const a = await crew(id, { slots: [wid.Ramesh, wid.Ramesh], extra: [], confirmed: true }); assert.equal(a.s, 200); assert.equal(a.d.crew.present, 2);
  const b = await crew(id, { slots: [wid.Ramesh, wid.Suresh], extra: [wid.Suresh], confirmed: true }); assert.equal(b.s, 200); assert.equal(b.d.crew.present, 3);
  await db.query(`UPDATE workers SET active=false WHERE id=$1`, [wid.Dinesh]);
  assert.equal((await crew(id, { slots: [wid.Dinesh, null], extra: [], confirmed: true })).s, 400);         // only active workers
  await db.query(`UPDATE workers SET active=true WHERE id=$1`, [wid.Dinesh]);
  await crew(id, { slots: [wid.Ramesh, wid.Ramesh], extra: [], confirmed: true }); await close(id);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM shift_attendance WHERE shift_id=$1', [id])).rows[0].n, 2);
});
test('next shift people are a plain list, the same person may be listed twice, and no nozzle gets a worker', async () => {
  const id = await start('2026-12-15', 1);
  await S('ledger', 'POST', { action: 'next_crew', id, people: [wid.Mahesh, wid.Mahesh, wid.Dinesh] });
  assert.deepEqual((await db.query('SELECT next_crew FROM shifts WHERE id=$1', [id])).rows[0].next_crew, { p1: wid.Mahesh, p2: wid.Mahesh, p3: wid.Dinesh });
  await crew(id, { slots: [wid.Ramesh, wid.Suresh], extra: [], confirmed: true }); await close(id);
  const nx = await start('2026-12-15', 2);
  const d = (await S('ledger', 'GET', null, { id: nx })).d;
  assert.deepEqual(d.crew.slots, [wid.Mahesh, wid.Mahesh]); assert.deepEqual(d.crew.extra, [wid.Dinesh]); assert.equal(d.crew.present, 3);
  assert.ok(d.meters.every((m) => m.worker_id === null));
  await close(nx);
});
test('names chosen as Next shift workers are offered, but only confirmed once the manager confirms', async () => {
  const id = await start('2026-12-07', 1);
  await S('ledger', 'POST', { action: 'next_crew', id, crew: { 1: wid.Mahesh, 2: wid.Dinesh } });
  await crew(id, { slots: [wid.Ramesh, wid.Suresh], extra: [], confirmed: true }); await close(id);
  const nx = await start('2026-12-07', 2);
  const c = (await S('ledger', 'GET', null, { id: nx })).d.crew;
  assert.deepEqual(c.slots, [wid.Mahesh, wid.Dinesh]); assert.equal(c.prefilled, true); assert.equal(c.confirmed, false);
  const r = await close(nx); assert.ok(r.d.summary.remarks.some((x) => /not (entered|confirmed)/.test(x)));
});
test('changing the default from 2 to 3 affects new shifts only', async () => {
  const old = await start('2026-12-08', 1);
  assert.equal((await R('ledger', 'POST', { action: 'crew_defaults', day: 3, night: 2 })).s, 403);       // owner only
  assert.equal((await R('owner', 'POST', { action: 'crew_defaults', day: 3, night: 2 })).d.day, 3);
  assert.equal((await S('ledger', 'GET', null, { id: old })).d.crew.default, 2);                           // the open shift keeps its own number
  await close(old);
  const fresh = await start('2026-12-09', 1); const fd = (await S('ledger', 'GET', null, { id: fresh })).d.crew.default; await close(fresh); const night = await start('2026-12-09', 2);
  assert.equal(fd, 3);
  assert.equal((await S('ledger', 'GET', null, { id: night })).d.crew.default, 2);
  assert.equal((await db.query('SELECT crew_default FROM shifts WHERE id=$1', [old])).rows[0].crew_default, 2);
  assert.equal((await R('owner', 'POST', { action: 'crew_defaults', day: 0, night: 2 })).s, 400);
  await close(night); await R('owner', 'POST', { action: 'crew_defaults', day: 2, night: 2 });
});
test('the same worker in a Day and a Night shift is counted twice; the owner sees the short-staffed shifts; a worker sees only their own', async () => {
  const d = await start('2026-11-10', 1); await crew(d, { slots: [wid.Ramesh, wid.Suresh], extra: [], confirmed: true }); await close(d);
  const n = await start('2026-11-10', 2); await crew(n, { slots: [wid.Ramesh, 0], extra: [], confirmed: true }); await close(n);
  const a = await att('2026-11');
  const ram = a.totals.find((t) => t.name === 'Ramesh'); assert.deepEqual([ram.day, ram.night, ram.total], [1, 1, 2]);
  assert.deepEqual(a.short, [{ date: '2026-11-10', shift: 2, present: 1, default: 2, names: ['Ramesh'] }]);
  const mine = await att('2026-11', 'sales', 'Suresh'); assert.equal(mine.mine, true); assert.equal(mine.total, 1); assert.equal(mine.short, undefined);
});
test('an owner correction after closing updates the attendance and keeps the history', async () => {
  const id = await start('2026-11-12', 1); await crew(id, { slots: [wid.Ramesh, wid.Suresh], extra: [], confirmed: true }); await close(id);
  assert.equal((await S('owner', 'POST', { action: 'unlock', id, reason: 'wrong worker' })).s, 200);
  await S('owner', 'POST', { action: 'crew_att', id, slots: [wid.Ramesh, wid.Mahesh], extra: [], confirmed: true });
  const r = await S('owner', 'POST', { action: 'lock', id }); assert.deepEqual(r.d.summary.attendance.names, ['Mahesh', 'Ramesh']);
  const a = await att('2026-11'); assert.ok(a.totals.find((t) => t.name === 'Mahesh')); assert.equal(a.totals.find((t) => t.name === 'Suresh').day, 1);          // only the 10th now
  const log = (await db.query('SELECT reason, before, after FROM attendance_log WHERE shift_id=$1 ORDER BY id', [id])).rows;
  assert.equal(log.length, 2); assert.match(log[1].reason, /wrong worker/); assert.equal(log[1].before.length, 2); assert.equal(log[1].after[0].name, 'Mahesh');
});
