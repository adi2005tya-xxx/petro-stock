import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// Admin "Delete shift": preview, typed confirmation, cascade, ledger entries released, audit line
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'admin-test'; delete process.env.ADMIN_PASSWORD;
const admin = (await import('../../api/admin.js')).default; const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
await init();
const H = { authorization: 'Bearer ' + sign('admin', {}) };
async function call(method, body, query = {}) {
  let out; const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { out = { s: this.code, d: b }; } };
  await admin({ method, headers: H, query, body }, res); return out;
}
const n = async (sql, p) => (await db.query(sql, p)).rows[0].n;

test('delete shift: needs the typed confirmation, removes the shift with its parts, releases ledger entries, keeps an audit line', async () => {
  const mk = async (d, no) => (await db.query(`INSERT INTO shifts (shift_date, shift_no, status, rates, locked_at, tallied_at) VALUES ($1,$2,'locked','{}'::jsonb, now(), now()) RETURNING id`, [d, no])).rows[0].id;
  const a = await mk('2026-12-14', 1), b = await mk('2026-12-14', 2);
  await db.query(`INSERT INTO shift_meters (shift_id, nozzle_id, opening, closing) VALUES ($1,1,100,200),($1,2,300,400)`, [a]);
  await db.query(`INSERT INTO shift_tally (shift_id, worker_name, needed, handed) VALUES ($1,'Vishal',5000,5000)`, [a]);
  await db.query(`INSERT INTO collections (shift_date, shift_no, worker_name, seq, total) VALUES ('2026-12-14',1,'Vishal',1,5000),('2026-12-14',2,'Vishal',1,700)`);
  const cust = (await db.query(`INSERT INTO customers (name) VALUES ('Raju') RETURNING id`)).rows[0].id;
  await db.query(`INSERT INTO ledger (customer_id, kind, amount, by_role, shift_id, confirmed_at, confirmed_by) VALUES ($1,'debt',500,'sales',$2,now(),'ledger')`, [cust, a]);

  assert.deepEqual((await call('GET', undefined, { shifts: '1' })).d.shifts.map((s) => `${s.date}#${s.no}`), ['2026-12-14#2', '2026-12-14#1']);
  const pv = (await call('POST', { action: 'shift_preview', date: '2026-12-14', no: 1 })).d.facts;
  assert.equal(pv.readings, 2); assert.equal(pv.collections, 1); assert.equal(pv.collected, 5000); assert.equal(pv.entries, 1); assert.equal(pv.later, 1);
  assert.equal((await call('POST', { action: 'delete_shift', date: '2026-12-14', no: 1 })).s, 400);                          // no confirmation
  assert.equal((await call('POST', { action: 'delete_shift', date: '2026-12-14', no: 1, confirm: '2026-12-14 #2' })).s, 400);   // the wrong one
  assert.equal(await n('SELECT count(*)::int AS n FROM shifts'), 2);
  const r = await call('POST', { action: 'delete_shift', date: '2026-12-14', no: 1, confirm: '2026-12-14 #1', reason: 'entered on the wrong day' });
  assert.equal(r.s, 200, JSON.stringify(r.d));
  assert.equal(await n('SELECT count(*)::int AS n FROM shifts WHERE id=$1', [a]), 0);
  assert.equal(await n('SELECT count(*)::int AS n FROM shift_meters WHERE shift_id=$1', [a]), 0);
  assert.equal(await n('SELECT count(*)::int AS n FROM shift_tally WHERE shift_id=$1', [a]), 0);
  assert.equal(await n(`SELECT count(*)::int AS n FROM collections WHERE shift_date='2026-12-14' AND shift_no=1`), 0);
  assert.equal(await n(`SELECT count(*)::int AS n FROM collections WHERE shift_date='2026-12-14' AND shift_no=2`), 1);          // the other shift is untouched
  assert.equal(await n('SELECT count(*)::int AS n FROM shifts WHERE id=$1', [b]), 1);
  const e = (await db.query('SELECT shift_id, confirmed_at, confirmed_by FROM ledger')).rows[0]; assert.equal(e.shift_id, null); assert.equal(e.confirmed_at, null);   // entry kept, unconfirmed
  const au = (await db.query(`SELECT role, action, reason, snapshot FROM shift_audit WHERE action='deleted_by_admin'`)).rows[0];
  assert.equal(au.role, 'admin'); assert.equal(au.reason, 'entered on the wrong day'); assert.equal(au.snapshot.collections, 1);
  assert.equal((await call('POST', { action: 'delete_shift', date: '2026-12-14', no: 1, confirm: '2026-12-14 #1' })).s, 404);       // gone
  const noAdmin = []; await admin({ method: 'POST', headers: {}, query: {}, body: { action: 'delete_shift', date: '2026-12-14', no: 2, confirm: '2026-12-14 #2' } }, { status(c) { noAdmin.push(c); return this; }, json() {} });
  assert.deepEqual(noAdmin, [401]);                                                                                                // only the admin may
});
