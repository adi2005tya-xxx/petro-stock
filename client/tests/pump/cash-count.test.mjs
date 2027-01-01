import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// Cash count: a standalone record (not part of any shift calculation)
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'cash-test';
const shifts = (await import('../../api/shifts.js')).default; const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
const { countTotal } = await import('../../api/_lib/cashcount.js');
await init();
async function call(who, method, query, body) {
  let out; await shifts({ method, headers: { authorization: 'Bearer ' + sign(who.role, { name: who.name, ...(who.uid ? { uid: who.uid } : {}) }) }, query: query || {}, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out;
}
const add = (who, body) => call(who, 'POST', {}, { action: 'cashcount_add', ...body });
const cancel = (who, id, reason) => call(who, 'POST', {}, { action: 'cashcount_cancel', id, reason });
const list = (who, q) => call(who, 'GET', { cashcount: 'list', ...(q || {}) });
const M = { role: 'ledger', name: 'Manager Ravi', uid: 11 }, M2 = { role: 'stock', name: 'Other Manager', uid: 12 }, O = { role: 'owner', name: 'Owner', uid: 1 }, S = { role: 'sales', name: 'Rahul', uid: 21 };
const den = { 500: 100, 200: 4, 100: 8, 50: 1, 20: 5, 10: 4, coins: 10 };       // 50000 + 800 + 800 + 50 + 100 + 40 + 10 = 51800

test('the total is worked out on the server from the notes, whatever the phone says', async () => {
  assert.equal(countTotal(den).total, 51800); assert.deepEqual(countTotal({ 500: 0, 100: 2 }).denominations, { 100: 2 });
  assert.throws(() => countTotal({}), /Count some cash/); assert.throws(() => countTotal({ 500: -1 }), /whole number/); assert.throws(() => countTotal({ 500: 1.5 }), /whole number/);
  const w = (await db.query(`INSERT INTO workers (name) VALUES ('Rahul') RETURNING id`)).rows[0].id;
  const r = await add(M, { given_by_worker_id: w, denominations: den, total: 999999, client_id: 'cc-aaaaaaaa-1' });                    // a wrong total from the client is ignored
  assert.equal(r.s, 200, JSON.stringify(r.d)); assert.equal(r.d.record.total, 51800); assert.equal(r.d.record.given_by_name, 'Rahul'); assert.equal(r.d.record.counted_by_name, 'Manager Ravi');
  assert.deepEqual(r.d.record.denominations, { 10: 4, 20: 5, 50: 1, 100: 8, 200: 4, 500: 100, coins: 10 });
});
test('a free name works, with limits; the note is optional and capped', async () => {
  const r = await add(M, { given_by_name: 'Tanker driver Mohan', denominations: { 500: 2 }, note: 'x'.repeat(300), client_id: 'cc-aaaaaaaa-2' });
  assert.equal(r.s, 200); assert.equal(r.d.record.given_by_name, 'Tanker driver Mohan'); assert.equal(r.d.record.given_by_worker_id, null); assert.equal(r.d.record.note.length, 100);
  assert.equal((await add(M, { given_by_name: 'N'.repeat(80), denominations: { 100: 1 } })).d.record.given_by_name.length, 40);
  assert.equal((await add(M, { denominations: { 100: 1 } })).s, 400);                                                     // nobody named
  assert.equal((await add(M, { given_by_worker_id: 99999, denominations: { 100: 1 } })).s, 400);
});
test('offline: the same client id sent twice is saved once', async () => {
  const body = { given_by_name: 'Sync Test', denominations: { 200: 3 }, client_id: 'cc-offline-0001' };
  const a = await add(M, body), b = await add(M, body);
  assert.equal(a.d.duplicate, false); assert.equal(b.d.duplicate, true); assert.equal(a.d.record.id, b.d.record.id);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM cash_counts WHERE client_id='cc-offline-0001'`)).rows[0].n, 1);
});
test('cancelling: needs a reason; the saver (same day) or the owner; the record stays, struck through; a worker can only count and list their own cash', async () => {
  const id = (await add(M, { given_by_name: 'Wrong One', denominations: { 500: 1 }, client_id: 'cc-cancel-01' })).d.record.id;
  assert.equal((await cancel(M, id, 'x')).s, 400);                                                                        // reason too short
  assert.equal((await cancel(M2, id, 'not mine')).s, 403);                                                                // another manager cannot
  const c = await cancel(M, id, 'counted twice'); assert.equal(c.s, 200); assert.ok(c.d.record.cancelled_at); assert.equal(c.d.record.cancel_reason, 'counted twice'); assert.equal(c.d.record.cancelled_by, 'Manager Ravi'); assert.equal(c.d.record.can_cancel, false);
  assert.equal((await cancel(M, id, 'again please')).s, 409);
  assert.ok((await list(O)).d.records.some((r) => r.id === id && r.cancelled_at));                                          // still listed
  const id2 = (await add(M, { given_by_name: 'Owner Cancels', denominations: { 500: 1 }, client_id: 'cc-cancel-02' })).d.record.id;
  await db.query(`UPDATE cash_counts SET created_at = created_at - interval '2 days' WHERE id=$1`, [id2]);
  assert.equal((await cancel(M, id2, 'too late now')).s, 403);                                                            // a different day: only the owner
  assert.equal((await cancel(O, id2, 'owner fixes it')).s, 200);
  assert.equal((await call_(S, { cashcount: 'meta' })).s, 403);                                                           // a worker gets no list of people
  const own = await add(S, { given_by_name: 'x y', denominations: { 100: 1 } }); assert.equal(own.s, 200); assert.equal(own.d.record.given_by_name, 'Rahul');      // but counts their own cash under their own name
  assert.equal((await list(S)).s, 200);
});
const call_ = (who, q) => call(who, 'GET', q);

test('the owner sees everything with filters; a manager sees only their own counts of today; the on-duty list comes with the workers', async () => {
  await db.query(`UPDATE cash_counts SET created_at = created_at - interval '3 days' WHERE client_id='cc-aaaaaaaa-1'`);
  const all = (await list(O)).d.records; assert.ok(all.length >= 5); assert.ok(all.every((r) => typeof r.total === 'number'));
  assert.ok(all[0].created_at >= all[all.length - 1].created_at);                                                         // newest first
  const rahul = (await list(O, { name: 'rahul' })).d.records; assert.ok(rahul.length >= 1 && rahul.every((r) => /rahul/i.test(r.given_by_name)));
  const day = all.find((r) => r.client_id === undefined && r.given_by_name === 'Rahul').day;
  assert.equal((await list(O, { from: day, to: day, name: 'rahul' })).d.records.length, 1);
  assert.equal((await list(O, { from: '2999-01-01' })).d.records.length, 0);
  const mine = (await list(M)).d.records; assert.ok(mine.length > 0 && mine.every((r) => r.counted_by_name === 'Manager Ravi'));
  assert.equal((await list(M2)).d.records.length, 0);
  const meta = (await call(M, 'GET', { cashcount: 'meta' })).d; assert.ok(Array.isArray(meta.on_duty)); assert.ok(meta.workers.some((w) => w.name === 'Rahul'));
});
