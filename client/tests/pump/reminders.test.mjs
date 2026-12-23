import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// Owner reminders (to-do): create, tick off (a repeating one makes the next), undo, snooze, delete and restore, and who sees what
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'rem-test';
const shifts = (await import('../../api/shifts.js')).default; const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
const { nextDue } = await import('../../api/_lib/reminders.js');
await init();
const run = async (role, method, body, q = {}) => { let out; await shifts({ method, headers: { authorization: 'Bearer ' + sign(role, { name: role + ' user', pump: null }) }, query: q, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };
const owner = (b) => run('owner', 'POST', b), list = async (role = 'owner') => (await run(role, 'GET', null, { reminders: 1 })).d.reminders;

test('repeat dates: month ends and years work out', () => {
  assert.equal(nextDue('2026-01-31', 'monthly'), '2026-02-28'); assert.equal(nextDue('2028-02-29', 'yearly'), '2029-02-28');
  assert.equal(nextDue('2026-12-20', 'days', 90), '2027-03-20'); assert.equal(nextDue('2026-12-20', 'none'), null);
});
test('create validates, lists by date; the manager sees only what is assigned to the manager', async () => {
  assert.equal((await owner({ action: 'rem_save', title: 'x', due_date: '2026-12-24' })).s, 400);
  assert.equal((await owner({ action: 'rem_save', title: 'Deposit cash', due_date: 'nope' })).s, 400);
  assert.equal((await owner({ action: 'rem_save', title: 'Deposit cash', due_date: '2026-12-24', repeat: 'daily', remind_before: [7, 30, 99] })).s, 200);
  await owner({ action: 'rem_save', title: 'Pay salary', due_date: '2026-12-30', assigned_to: 'manager', category: 'staff' });
  const all = await list(); assert.equal(all.length, 2); assert.deepEqual(all[0].remind_before, [30, 7]);                 // only 1, 7 and 30 days are kept, largest first
  const mine = await list('ledger'); assert.deepEqual(mine.map((r) => r.title), ['Pay salary']);
  assert.equal((await run('ledger', 'POST', { action: 'rem_save', title: 'Secret', due_date: '2026-12-31', assigned_to: 'owner' })).s, 403);
  assert.equal((await run('stock', 'GET', null, { reminders: 1 })).s, 403);                                   // salespeople have no reminders
});
test('done on a repeating reminder makes the next one (after today); undo takes both back', async () => {
  const r = (await list()).find((x) => x.title === 'Deposit cash');
  const d = await owner({ action: 'rem_done', id: r.id }); assert.equal(d.s, 200); assert.ok(d.d.next_id);
  const after = await list(); assert.equal(after.find((x) => x.id === r.id).status, 'done');
  const nx = after.find((x) => x.id === d.d.next_id); assert.equal(nx.status, 'open'); assert.ok(nx.due_date > new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10));
  await owner({ action: 'rem_done', id: r.id, undo: true, next_id: d.d.next_id });
  const back = await list(); assert.equal(back.find((x) => x.id === r.id).status, 'open'); assert.equal(back.some((x) => x.id === d.d.next_id), false);
});
test('snooze moves it, delete hides it and restore brings it back', async () => {
  const r = (await list()).find((x) => x.title === 'Pay salary');
  await owner({ action: 'rem_snooze', id: r.id, due_date: '2027-01-05', due_time: '09:00' });
  assert.equal((await list()).find((x) => x.id === r.id).due_date, '2027-01-05');
  await owner({ action: 'rem_delete', id: r.id }); assert.equal((await list()).some((x) => x.id === r.id), false);
  await owner({ action: 'rem_delete', id: r.id, restore: true }); assert.equal((await list()).some((x) => x.id === r.id), true);
  assert.equal((await owner({ action: 'rem_assign', id: r.id, assigned_to: 'owner' })).s, 200);
  assert.equal((await run('ledger', 'POST', { action: 'rem_assign', id: r.id, assigned_to: 'manager' })).s, 404);       // not assigned to the manager any more
});

test('ticking a repeating reminder twice, or ticking, undoing and ticking again, never leaves two future copies', async () => {
  await owner({ action: 'rem_save', title: 'Fire check', due_date: '2026-12-20', repeat: 'daily' });
  const r = (await list()).find((x) => x.title === 'Fire check');
  await owner({ action: 'rem_done', id: r.id }); await owner({ action: 'rem_done', id: r.id });                    // a double tap
  assert.equal((await list()).filter((x) => x.title === 'Fire check' && x.status === 'open').length, 1);
  await owner({ action: 'rem_done', id: r.id, undo: true }); await owner({ action: 'rem_done', id: r.id });          // undo, then tick again
  assert.equal((await list()).filter((x) => x.title === 'Fire check' && x.status === 'open').length, 1);
  await owner({ action: 'rem_done', id: r.id, undo: true });
  assert.deepEqual((await list()).filter((x) => x.title === 'Fire check').map((x) => x.status), ['open']);               // only the original is left
});
