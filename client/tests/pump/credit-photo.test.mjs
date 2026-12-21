import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// A credit entry can carry a photo taken with the camera; the list says which entries have one and the picture is fetched separately
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'photo-test';
const ledger = (await import('../../api/ledger.js')).default, customers = (await import('../../api/customers.js')).default;
const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
await init();
async function call(h, role, method, body, query = {}) {
  let out; const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { out = { s: this.code, d: b }; } };
  await h({ method, headers: { authorization: 'Bearer ' + sign(role, { name: role }) }, query, body }, res); return out;
}
const PIC = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
test('photo saved with a credit entry shows in the ledger list and can be fetched; bad photos are refused', async () => {
  const cid = (await call(customers, 'owner', 'POST', { name: 'Photo Co' })).d.customer.id;
  assert.equal((await call(ledger, 'ledger', 'POST', { customer_id: cid, kind: 'debt', amount: 500, fuel: 'Diesel', photo: 'nope' })).s, 400);
  const r = await call(ledger, 'ledger', 'POST', { customer_id: cid, kind: 'debt', amount: 500, fuel: 'Diesel', photo: PIC });
  assert.equal(r.s, 201); assert.equal(r.d.entry.has_photo, true);
  await call(ledger, 'ledger', 'POST', { customer_id: cid, kind: 'debt', amount: 100, fuel: 'Petrol' });
  const list = (await call(ledger, 'owner', 'GET', null, { customer: String(cid) })).d.entries;
  assert.deepEqual(list.map((e) => e.has_photo).sort(), [false, true]); assert.ok(list.every((e) => !('photo' in e)));
  assert.equal((await call(ledger, 'owner', 'GET', null, { photo: String(r.d.entry.id) })).d.photo, PIC);
});
