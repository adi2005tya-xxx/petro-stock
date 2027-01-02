import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// The owner's default "who handles what": worker box 1 = Petrol, box 2 = Diesel. The nozzles are set from the crew boxes; nobody picks them one by one.
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'crew-rule';
const shifts = (await import('../../api/shifts.js')).default, rates = (await import('../../api/rates.js')).default;
const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
await init();
const call = (h) => async (role, method, body, q = {}) => { let out; await h({ method, headers: { authorization: 'Bearer ' + sign(role, { name: role }) }, query: q, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };
const S = call(shifts), R = call(rates);
const W = {}; for (const n of ['Vishal', 'Ramesh']) W[n] = (await db.query(`INSERT INTO workers (name, role) VALUES ($1,'salesperson') RETURNING id`, [n])).rows[0].id;
const start = async (date) => (await S('ledger', 'POST', { action: 'start', date, shift_no: 1 })).d.shift.id;
const metersOf = async (id) => Object.fromEntries((await db.query('SELECT nozzle_id, worker_id FROM shift_meters WHERE shift_id=$1', [id])).rows.map((r) => [r.nozzle_id, r.worker_id]));

test('only the owner sets the rule; a product can belong to one worker only', async () => {
  assert.equal((await R('ledger', 'POST', { action: 'crew_rule', mode: 'product', rows: [{ targets: ['Petrol'] }] })).s, 403);
  assert.equal((await R('owner', 'POST', { action: 'crew_rule', mode: 'product', rows: [{ targets: ['Petrol'] }, { targets: ['Petrol'] }] })).s, 400);
  const ok = await R('owner', 'POST', { action: 'crew_rule', mode: 'product', rows: [{ targets: ['Petrol'] }, { targets: ['Diesel'] }] });
  assert.equal(ok.s, 200); assert.deepEqual(ok.d.rule.rows, [{ targets: ['Petrol'] }, { targets: ['Diesel'] }]);
});
test('choosing the crew puts worker 1 on Petrol and worker 2 on Diesel; the same person in both boxes takes both', async () => {
  const id = await start('2026-12-01');
  const c = (await S('ledger', 'POST', { action: 'crew_att', id, slots: [W.Vishal, W.Ramesh], extra: [], confirmed: true })).d;
  assert.deepEqual(await metersOf(id), { 1: W.Vishal, 2: W.Ramesh });
  assert.deepEqual(c.crew.assign.rows, [{ box: 1, targets: ['Petrol'] }, { box: 2, targets: ['Diesel'] }]);
  await S('ledger', 'POST', { action: 'crew_att', id, slots: [W.Vishal, W.Vishal], extra: [], confirmed: true });
  assert.deepEqual(await metersOf(id), { 1: W.Vishal, 2: W.Vishal });
  await S('ledger', 'POST', { action: 'crew_att', id, slots: [W.Vishal, 0], extra: [], confirmed: true });                   // "No one came" in box 2: nobody on Diesel
  assert.deepEqual(await metersOf(id), { 1: W.Vishal, 2: null });
  await db.query('UPDATE shift_meters SET closing=opening+100 WHERE shift_id=$1', [id]);
  await S('ledger', 'POST', { action: 'crew_att', id, slots: [W.Vishal, W.Ramesh], extra: [], confirmed: true });
  const r = await S('ledger', 'POST', { action: 'lock', id });
  assert.deepEqual(r.d.summary.workers.map((w) => w.name).sort(), ['Ramesh', 'Vishal']);             // collections per worker, as before
  assert.equal(r.d.summary.assign.mode, 'product');
});
test('with the rule switched off nothing is assigned per nozzle (the shift has one crew)', async () => {
  await R('owner', 'POST', { action: 'crew_rule', mode: 'none' });
  const id = await start('2026-12-02');
  await S('ledger', 'POST', { action: 'crew_att', id, slots: [W.Vishal, W.Ramesh], extra: [], confirmed: true });
  assert.deepEqual(await metersOf(id), { 1: null, 2: null });
});
