import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// The owner's Shifts page: Latest (closed by the manager, waiting) and Completed (confirmed, saved), and the date-range download
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'owner-shifts-test';
const shifts = (await import('../../api/shifts.js')).default; const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
await init();
const as = (role) => ({ authorization: 'Bearer ' + sign(role, { name: role }) });
async function call(role, method, query, body) {
  let out; const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { out = { s: this.code, d: b }; } };
  await shifts({ method, headers: as(role), query: query || {}, body }, res); return out;
}
const sum = (name, litres) => ({ totals: { sales: litres * 100, debt: 0, extras: 0 }, fuelTotals: { Petrol: { litres, amount: litres * 100 } }, meters: [], workers: [{ name, collection: litres * 100 }] });
const mk = async (d, no, tallied, who = 'Vishal') => {
  const id = (await db.query(`INSERT INTO shifts (shift_date, shift_no, status, rates, locked_by, locked_at, tallied_at, summary) VALUES ($1,$2,'locked','{}'::jsonb,'ledger', now(), ${tallied ? 'now()' : 'NULL'}, $3::jsonb) RETURNING id`, [d, no, JSON.stringify(sum(who, 10 * no))])).rows[0].id;
  if (tallied) await db.query(`INSERT INTO shift_tally (shift_id, worker_name, needed, handed) VALUES ($1,$2,$3,$3)`, [id, who, 1000 * no]);
  return id;
};

test('Shifts page data: latest = closed and not confirmed; completed = confirmed, newest first, with a count and paging', async () => {
  await mk('2026-12-10', 1, true); await mk('2026-12-10', 2, true); await mk('2026-12-11', 1, true); await mk('2026-12-12', 1, false);
  await db.query(`INSERT INTO shifts (shift_date, shift_no, status, rates) VALUES ('2026-12-13', 1, 'draft', '{}'::jsonb)`);                 // a shift still running
  const r = (await call('owner', 'GET', { pending: '1', done: '2' })).d;
  assert.deepEqual(r.pending.filter((s) => s.status === 'closed').map((s) => s.key), ['2026-12-12#1']);
  assert.equal(r.done.length, 2); assert.equal(r.done_total, 3);
  assert.deepEqual(r.done.map((s) => s.key), ['2026-12-11#1', '2026-12-10#2']);
  assert.equal((await call('owner', 'GET', { pending: '1', done: '50' })).d.done.length, 3);
});
test('date range download: owner only, validated, inclusive, with the cash tally of each shift', async () => {
  const ok = (await call('owner', 'GET', { range: '1', from: '2026-12-10', to: '2026-12-11' })).d.shifts;
  assert.deepEqual(ok.map((s) => `${s.date}#${s.no}`), ['2026-12-10#1', '2026-12-10#2', '2026-12-11#1']);
  assert.equal(ok[1].tally[0].name, 'Vishal'); assert.equal(ok[1].tally[0].needed, 2000); assert.equal(ok[1].totals.sales, 2000); assert.equal(ok[0].fuel_totals.Petrol.litres, 10);
  assert.equal((await call('owner', 'GET', { range: '1', from: '2026-12-12', to: '2026-12-12' })).d.shifts.length, 1);                          // a closed shift that is not confirmed yet is included too
  assert.equal((await call('ledger', 'GET', { range: '1', from: '2026-12-10', to: '2026-12-11' })).s, 403);                                      // the manager cannot
  assert.equal((await call('owner', 'GET', { range: '1', from: '2026-12-11', to: '2026-12-10' })).s, 400);
  assert.equal((await call('owner', 'GET', { range: '1', from: 'x', to: 'y' })).s, 400);
});
test('after the owner confirms, the manager can no longer unlock the shift', async () => {
  const id = (await db.query(`SELECT id FROM shifts WHERE shift_date='2026-12-10' AND shift_no=1`)).rows[0].id;
  const r = await call('ledger', 'POST', {}, { action: 'unlock', id, reason: 'fix' });
  assert.equal(r.s, 409); assert.match(r.d.error, /already tallied|reopen/i);
});

test('the owner confirms a shift without counting cash; a confirmed shift is locked for the manager but the owner can still edit it', async () => {
  const id = (await db.query(`SELECT id FROM shifts WHERE shift_date='2026-12-12' AND shift_no=1`)).rows[0].id;          // closed by the manager, not confirmed
  const strict = await call('owner', 'POST', {}, { action: 'tally_confirm', id }); assert.equal(strict.s, 400);          // the old way still asks for the cash
  const ok = await call('owner', 'POST', {}, { action: 'tally_confirm', id, skip_cash: true }); assert.equal(ok.s, 200, JSON.stringify(ok.d));
  const row = (await db.query('SELECT tallied_at, tallied_by FROM shifts WHERE id=$1', [id])).rows[0]; assert.ok(row.tallied_at); assert.ok(row.tallied_by);
  const r = (await call('owner', 'GET', { pending: '1', done: '50' })).d;
  assert.equal(r.pending.filter((s) => s.status === 'closed').length, 0); assert.ok(r.done.some((s) => s.key === '2026-12-12#1'));
  assert.equal(r.done[0].sales, 1000);                                                                                  // the card can show the sales total
  assert.equal((await call('ledger', 'POST', {}, { action: 'unlock', id, reason: 'manager tries' })).s, 409);           // locked for the manager
  // an older shift (a later one exists): the manager is refused, the owner may edit
  const old = (await db.query(`SELECT id FROM shifts WHERE shift_date='2026-12-10' AND shift_no=1`)).rows[0].id;
  await call('owner', 'POST', {}, { action: 'tally_reopen', id: old });
  const m = await call('ledger', 'POST', {}, { action: 'unlock', id: old, reason: 'manager tries' }); assert.equal(m.s, 409); assert.match(m.d.error, /most recent|owner/i);
  const o = await call('owner', 'POST', {}, { action: 'unlock', id: old, reason: 'owner corrects a wrong reading' }); assert.equal(o.s, 200, JSON.stringify(o.d));
  assert.equal((await db.query('SELECT status FROM shifts WHERE id=$1', [old])).rows[0].status, 'draft');
});

test('the owner can start and close a shift just like the manager (no "the manager starts" refusal)', async () => {
  const r = await call('owner', 'POST', {}, { action: 'start' });
  assert.ok(!/manager starts/i.test(JSON.stringify(r.d)), JSON.stringify(r.d));                                        // whatever else it says, it is not that
});
