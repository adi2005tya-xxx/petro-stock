import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// A shift always closes; whatever is unusual is kept as red remarks on the report
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'lock-test';
const shifts = (await import('../../api/shifts.js')).default;
const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
await init();
const call = async (role, method, body, q = {}) => { let out; await shifts({ method, headers: { authorization: 'Bearer ' + sign(role, { name: role }) }, query: q, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };

test('closing with readings missing still closes, and the problems are written as remarks', async () => {
  const s = await call('ledger', 'POST', { action: 'start', date: '2026-12-20', shift_no: 1 }); assert.equal(s.s, 201);
  const r = await call('ledger', 'POST', { action: 'lock', id: s.d.shift.id });
  assert.equal(r.s, 200); assert.equal(r.d.shift.status, 'locked');
  assert.ok(r.d.summary.remarks.length > 0); assert.ok(r.d.summary.remarks.some((x) => /closing reading is missing/i.test(x)));
});
