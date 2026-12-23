import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// The staff message: defaults, limits, who may change it, and that it reaches staff through the settings call
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'sm-test';
const rates = (await import('../../api/rates.js')).default; const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
const { mergeStaffMessage, DEFAULT_STAFF_TEXT, STAFF_MAX } = await import('../../shared/brand.js');
await init();
const pump = (await db.query(`INSERT INTO pumps (code, name) VALUES ('ksk','KSK') RETURNING id`)).rows[0].id;
const run = async (role, method, body, q = {}, extra = {}) => { let out; await rates({ method, headers: { authorization: 'Bearer ' + sign(role, { name: role, pump, ...extra }) }, query: q, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };

test('defaults: on, Marathi, the three given sentences', () => {
  const m = mergeStaffMessage(null); assert.equal(m.enabled, true); assert.equal(m.language, 'mr'); assert.deepEqual(m.text, DEFAULT_STAFF_TEXT);
  assert.equal(DEFAULT_STAFF_TEXT.en, 'I will be polite to every customer, give the correct quantity, and handle money honestly.');
  for (const k of ['en', 'mr', 'hi']) assert.ok([...DEFAULT_STAFF_TEXT[k]].length <= STAFF_MAX);
  assert.equal(mergeStaffMessage({ language: 'xx', text: { en: '   ' } }).text.en, DEFAULT_STAFF_TEXT.en);            // an empty text falls back to the default
});
test('only the owner saves it; more than 160 characters is refused; staff get it from the settings call', async () => {
  const msg = { enabled: true, language: 'hi', text: { en: 'Be kind.', mr: 'छान वागा.', hi: 'विनम्र रहें।' } };
  assert.equal((await run('ledger', 'POST', { action: 'staff_message', staff_message: msg })).s, 403);
  assert.equal((await run('owner', 'POST', { action: 'staff_message', staff_message: { ...msg, text: { ...msg.text, en: 'x'.repeat(161) } } })).s, 400);
  const ok = await run('owner', 'POST', { action: 'staff_message', staff_message: msg }); assert.equal(ok.s, 200); assert.equal(ok.d.staff_message.language, 'hi');
  const staff = await run('sales', 'GET', null, { settings: 1 }); assert.equal(staff.d.settings.staff_message.language, 'hi'); assert.equal(staff.d.settings.staff_message.text.en, 'Be kind.');
  await run('owner', 'POST', { action: 'staff_message', staff_message: { ...msg, enabled: false } });
  assert.equal((await run('sales', 'GET', null, { settings: 1 })).d.settings.staff_message.enabled, false);
  assert.equal((await run('owner', 'POST', { action: 'staff_message', staff_message: msg }, {}, { pump: null })).s, 400);          // a login not tied to a pump cannot save
});
