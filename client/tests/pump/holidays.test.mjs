import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// Holidays on the reminder calendar: the list is data (state + year), Sundays and the 2nd / 4th Saturdays are bank closed by themselves,
// a bank reminder on a closed day is offered another day (never changed by itself), the owner can change the list, the admin adds each year
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'hol-test';
const rates = (await import('../../api/rates.js')).default, admin = (await import('../../api/admin.js')).default;
const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js');
const { isBankClosed, bankReason, suggestBankDay, isBankTopic, dayKind } = await import('../../shared/holidays.js');
await init();
const call = (h, r) => async (role, method, body, q = {}) => { let out; await h({ method, headers: { authorization: 'Bearer ' + sign(role, { name: role, ...(role === 'admin' ? {} : {}) }) }, query: q, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };
const R = call(rates), A = call(admin);
const list = async (y, role = 'owner') => (await R(role, 'GET', null, { hol: String(y) })).d;

test('Maharashtra 2027 is loaded as data: 9 and 23 Jan are red (2nd and 4th Saturday), 16 Jan is not; 26 Jan is a named bank holiday', async () => {
  const d = await list(2027); assert.equal(d.listed, true); assert.equal(d.state, 'Maharashtra');
  assert.equal(isBankClosed('2027-01-09', d.items), true); assert.equal(isBankClosed('2027-01-23', d.items), true); assert.equal(isBankClosed('2027-01-16', d.items), false);
  assert.equal(bankReason('2027-01-03', d.items).kind, 'sunday'); assert.equal(bankReason('2027-01-09', d.items).kind, 'sat2'); assert.equal(bankReason('2027-01-23', d.items).kind, 'sat4');
  const rd = bankReason('2027-01-26', d.items); assert.equal(rd.kind, 'holiday'); assert.equal(rd.names[0].en, 'Republic Day'); assert.equal(rd.names[0].mr, 'प्रजासत्ताक दिन'); assert.equal(rd.names[0].hi, 'गणतंत्र दिवस');
  assert.equal(isBankClosed('2027-04-01', d.items), true);                                         // bank yearly closing
  const fest = dayKind('2027-01-14', d.items); assert.equal(fest.festival, true); assert.equal(fest.bank, false);       // Makar Sankranti: a festival only
  assert.equal(d.items.filter((h) => h.bank).length, 25); assert.equal(d.items.filter((h) => h.festival && !h.bank).length, 6);
  assert.equal(d.items.find((h) => h.date === '2027-03-10').may_change, true);                       // Ramzan Id may change
  assert.equal(d.items.filter((h) => h.date === '2027-08-15').length, 3);
});
test('a month with no holidays has none in the list (only its Sundays and Saturdays are red); 2028 has no list yet', async () => {
  const d = await list(2027); assert.equal(d.items.filter((h) => h.date.startsWith('2027-07')).length, 0);
  assert.equal(isBankClosed('2027-07-04', d.items), true);                                           // still a Sunday
  const n = await list(2028); assert.equal(n.listed, false); assert.equal(n.items.length, 0);
  assert.equal(isBankClosed('2028-01-02', n.items), true);                                           // Sundays are red even without a list
});
test('a bank reminder on 26 Jan offers 25 Jan; if that day has passed, the next open day; a non-bank reminder gets no offer; nothing is changed by itself', async () => {
  const d = await list(2027);
  assert.equal(suggestBankDay('2027-01-26', d.items, '2027-01-10'), '2027-01-25');
  assert.equal(suggestBankDay('2027-01-26', d.items, '2027-01-26'), '2027-01-27');                     // 25 Jan already past: the next open day
  assert.equal(suggestBankDay('2027-01-25', d.items, '2027-01-10'), null);                           // an open day needs no offer
  assert.equal(suggestBankDay('2027-04-01', d.items, '2027-03-01'), '2027-03-31');
  for (const t of ['Deposit cash', 'bank visit', 'Cheque clear', 'बैंक में जमा', 'चेक जमा करना', 'बँकेत भरणा', 'धनादेश']) assert.equal(isBankTopic(t), true, t);
  assert.equal(isBankTopic('Call the tanker'), false);
});
test('the owner adds, changes and removes days; a changed state day becomes the pump\'s own; the admin adds a year', async () => {
  assert.equal((await R('ledger', 'POST', { action: 'holiday_save', date: '2027-07-10', name_en: 'Local fair', bank: true })).s, 403);
  const a = await R('owner', 'POST', { action: 'holiday_save', date: '2027-07-10', name_en: 'Local fair', name_hi: 'स्थानीय मेला', name_mr: 'स्थानिक जत्रा', bank: true, festival: true });
  assert.equal(a.s, 200); const mine = a.d.items.find((h) => h.date === '2027-07-10'); assert.equal(mine.bank, true); assert.equal(mine.own, true); assert.equal(mine.name.mr, 'स्थानिक जत्रा');
  assert.equal((await R('owner', 'POST', { action: 'holiday_save', date: 'bad', name_en: 'x' })).s, 400);
  // change a state day (Republic Day moves, say): the state row is hidden for this pump and the pump's own copy is used
  const rd = (await list(2027)).items.find((h) => h.date === '2027-01-26');
  const moved = await R('owner', 'POST', { action: 'holiday_save', id: rd.id, date: '2027-01-27', name_en: 'Republic Day (moved)', bank: true });
  assert.equal(moved.d.items.some((h) => h.date === '2027-01-26'), false); assert.equal(moved.d.items.some((h) => h.date === '2027-01-27' && h.own), true);
  const del = await R('owner', 'POST', { action: 'holiday_delete', id: mine.id, year: 2027 }); assert.equal(del.d.items.some((h) => h.date === '2027-07-10'), false);
  assert.equal((await R('owner', 'POST', { action: 'holiday_delete', id: moved.d.items.find((h) => h.own && h.date === '2027-01-27').id, year: 2027 })).d.items.some((h) => h.date === '2027-01-27'), false);
  // the admin adds 2028 (copy of 2027, marked "may change"), and the pump sees it
  assert.equal((await A('owner', 'POST', { action: 'hol_copy', state: 'Maharashtra', from: 2027, to: 2028 })).s, 403);
  const c = await A('admin', 'POST', { action: 'hol_copy', state: 'Maharashtra', from: 2027, to: 2028 }); assert.equal(c.s, 200);
  const n = await list(2028); assert.equal(n.listed, true); assert.ok(n.items.length > 20); assert.ok(n.items.every((h) => h.may_change));
  assert.equal((await A('admin', 'POST', { action: 'hol_copy', state: 'Maharashtra', from: 2027, to: 2028 })).s, 409);
});
test('the admin is reminded in December when next year has no list', async () => {
  const g = await A('admin', 'GET', null, { holidays: '1' }); assert.equal(g.s, 200); assert.ok(g.d.lists.some((l) => l.state === 'Maharashtra'));
  const one = await A('admin', 'GET', null, { hol_state: 'Maharashtra', hol_year: '2027' }); assert.ok(one.d.rows.length >= 31); assert.ok(Array.isArray(g.d.remind));
});
test('the list is never loaded twice, even when several screens ask at the same moment; every month has each day once', async () => {
  await db.query("DELETE FROM holiday_hidden"); await db.query("DELETE FROM holidays"); await db.query("DELETE FROM holiday_years");          // as if 2027 had never been loaded
  const { holidaysFor } = await import('../../api/_lib/holidays.js');
  await Promise.all([1, 2, 3, 4, 5, 6].map(() => holidaysFor(0, 2027)));
  const n = (await db.query('SELECT count(*)::int AS n FROM holidays WHERE pump_id IS NULL')).rows[0].n; assert.equal(n, 31);
  assert.equal((await db.query('SELECT hdate, name FROM holidays GROUP BY hdate, name HAVING count(*) > 1')).rows.length, 0);
  const d = await holidaysFor(0, 2027); assert.equal(d.items.length, 31);
  for (let m = 1; m <= 12; m++) { const mm = d.items.filter((h) => h.date.startsWith('2027-' + String(m).padStart(2, '0'))); assert.equal(new Set(mm.map((h) => h.date + h.name.en)).size, mm.length, 'month ' + m); }
  assert.equal(d.items.filter((h) => h.date === '2027-01-14').length, 1);                                  // Makar Sankranti once
  await assert.rejects(() => db.query("INSERT INTO holidays (pump_id, state, hdate, name) VALUES (NULL,'Maharashtra','2027-01-14','Makar Sankranti')"));          // the database itself refuses a repeat
});
test('a daily bank reminder is hidden on a bank closed day and shows again on the next open day', async () => {
  const { hideOnClosedDay } = await import('../../shared/holidays.js');
  const d = await list(2027); const r = { title: 'Deposit cash in bank', note: '', repeat: 'daily', due_date: '2027-01-01' };
  assert.equal(hideOnClosedDay(r, '2027-01-03', d.items), true);             // Sunday
  assert.equal(hideOnClosedDay(r, '2027-01-26', d.items), true);             // Republic Day
  assert.equal(hideOnClosedDay(r, '2027-01-04', d.items), false);            // Monday: shown again (as due since the closed days)
  assert.equal(hideOnClosedDay({ ...r, title: 'Call the tanker' }, '2027-01-03', d.items), false);        // not about the bank
  assert.equal(hideOnClosedDay({ ...r, repeat: 'none' }, '2027-01-03', d.items), false);                  // not a daily one
  assert.equal(hideOnClosedDay({ ...r, due_date: '2027-01-10' }, '2027-01-03', d.items), false);          // not due yet
});
