import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { message, paymentMessage, waNumber, fillTemplate, aiPrompt, PLACEHOLDERS } from '../../src/dayend.js';

const e = (o) => ({ kind: 'debt', fuel: 'Petrol', litres: 5.6, amount: 2000, created_at: '2026-12-21T13:15:00Z', ...o });   // 6:45 pm IST

test('the WhatsApp statement is in Marathi and English, with the date and every amount in bold, and no total balance', () => {
  const m = message({ name: 'Ramesh', entries: [e()], balance: 1200, debt: 2000, paid: 0 }, 'Shree Petroleum KSK');
  assert.match(m, /^नमस्कार,/);
  assert.match(m, /दिनांक \*21 डिसेंबर 2026\*, 6:45 pm रोजी आपण \*₹2,000\* चे पेट्रोल \(5\.6 लिटर\) उधारीवर घेतले आहे\./);
  assert.match(m, /धन्यवाद\.\nShree Petroleum KSK\nआपला दिवस शुभ जावो\./);
  assert.match(m, /Hello,\nOn \*21 Dec 2026\* 6:45 pm you took petrol worth \*Rs\. 2,000\* \(5\.6 L\)\./i);
  assert.match(m, /Thank you\.\nShree Petroleum KSK\nHave a great day\./);
  assert.ok(m.indexOf('नमस्कार') < m.indexOf('Hello'));                      // Marathi first
  assert.doesNotMatch(m, /1,200|बाकी|balance/i);                                // the old credit is not in the app yet
});
test('payments are listed with several entries', () => {
  const pay = e({ kind: 'payment', fuel: null, litres: null, amount: 500, method: 'cash' });
  const m = message({ name: 'A', entries: [e(), pay], balance: -300 }, 'KSK');
  assert.match(m, /आपण \*₹500\* जमा केले आहेत/); assert.match(m, /we received your payment of \*Rs\. 500\*/);
  assert.doesNotMatch(m, /300|advance|आगाऊ/);
  assert.equal(waNumber('98765 43210'), '919876543210');
});
test('an owner template is filled in; unknown placeholders stay visible; the payment message has its own template', () => {
  const c = { name: 'Ramesh', entries: [e(), e({ kind: 'payment', amount: 500, method: 'cash', fuel: null, litres: null })] };
  const m = message(c, 'KSK Petroleum', 'नमस्कार {customer}\n{entries}\nउधारी {credit_total}, जमा {paid_total}\n{pump} {oops}');
  assert.match(m, /^नमस्कार Ramesh\n• 21 Dec 2026, 6:45 pm – Petrol 5\.6 L – ₹2,000 \(credit\)\n• .* – ₹500 received \(cash\)\nउधारी ₹2,000, जमा ₹500\nKSK Petroleum \{oops\}$/);
  const p = paymentMessage({ amount: 1500, method: 'online', created_at: '2026-12-21T13:15:00Z', note: '' }, 'Ramesh', 'KSK', 'Thanks {customer}, {amount} by {method} on {date} at {time}. {pump}');
  assert.equal(p, 'Thanks Ramesh, ₹1,500 by online on 21 Dec 2026 at 6:45 pm. KSK');
  assert.match(paymentMessage({ amount: 500, method: 'cash', created_at: '2026-12-21T13:15:00Z' }, 'Ramesh', 'KSK'), /जमा केले आहेत \(रोख\)/);
  assert.equal(fillTemplate('{a}{b}', { a: 1 }), '1{b}');
});
test('the AI prompt lists every placeholder of its kind and says not to mention the balance', () => {
  for (const k of ['statement', 'payment']) { const t = aiPrompt(k); for (const [n] of PLACEHOLDERS[k]) assert.ok(t.includes(`{${n}}`), n); assert.match(t, /Reply with only the finished template/); assert.match(t, /total balance/); }
  assert.ok(!PLACEHOLDERS.statement.some(([k]) => /balance|due/.test(k)));
});

// templates and the "sent" mark on the server
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'tpl-test';
const customers = (await import('../../api/customers.js')).default; const ledger = (await import('../../api/ledger.js')).default;
const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js'); await init();
const run = async (h, role, method, body, q = {}) => { let out; await h({ method, headers: { authorization: 'Bearer ' + sign(role, { name: role }) }, query: q, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };
test('only the owner designs templates; one per kind is in use; deleting works', async () => {
  assert.equal((await run(customers, 'ledger', 'POST', { action: 'template_save', kind: 'payment', name: 'x', body: 'Hello there' })).s, 403);
  const a = await run(customers, 'owner', 'POST', { action: 'template_save', kind: 'payment', name: 'Short', body: 'Thanks {customer}, got {amount}' }); assert.equal(a.s, 200);
  assert.equal((await run(customers, 'owner', 'POST', { action: 'template_save', kind: 'payment', name: 'Short', body: '' })).s, 400);
  const id = a.d.templates[0].id;
  assert.equal((await run(customers, 'owner', 'POST', { action: 'template_use', kind: 'payment', id })).d.templates[0].active, true);
  assert.equal((await run(customers, 'ledger', 'GET', null, { templates: 1 })).d.templates.length, 1);              // everyone can read them to send messages
  assert.equal((await run(customers, 'owner', 'POST', { action: 'template_use', kind: 'payment' })).d.templates[0].active, false);   // back to the built-in message
  assert.equal((await run(customers, 'owner', 'POST', { action: 'template_delete', id })).d.templates.length, 0);
});
test('a payment entry can be marked as sent on WhatsApp', async () => {
  const cid = (await db.query(`INSERT INTO customers (name) VALUES ('Ramesh') RETURNING id`)).rows[0].id;
  const lid = (await db.query(`INSERT INTO ledger (customer_id, kind, amount, method, by_role) VALUES ($1,'payment',500,'cash','owner') RETURNING id`, [cid])).rows[0].id;
  const before = (await run(ledger, 'owner', 'GET', null, { customer: cid })).d.entries[0]; assert.equal(before.notified, false);
  assert.equal((await run(ledger, 'owner', 'PATCH', { id: lid, notified: true })).s, 200);
  assert.equal((await run(ledger, 'owner', 'GET', null, { customer: cid })).d.entries[0].notified, true);
  assert.equal((await run(ledger, 'sales', 'PATCH', { id: lid, notified: true })).s, 403);
});
