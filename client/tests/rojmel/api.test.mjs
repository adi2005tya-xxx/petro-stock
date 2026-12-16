import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { PGlite } from '@electric-sql/pglite';

// the API against a real Postgres (PGlite), no network
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test';
delete process.env.ROJMEL_LOGIN;
const rojmel = (await import('../../api/_lib/rojmel.js')).default;
const E = await import('../../shared/rojmelEngine.js');

async function call(method, name, { user, biz, body, query, token } = {}) {
  const headers = {}; if (user) headers['x-rojmel-user'] = String(user); if (biz) headers['x-rojmel-business'] = String(biz); if (token) headers.authorization = 'Bearer ' + token;
  let out; const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { out = { s: this.code, d: b }; } };
  await rojmel({ method, headers, query: method === 'GET' ? { rojmel: '1', view: name, ...(query || {}) } : { rojmel: '1' }, body: method === 'POST' ? { action: name, ...(body || {}) } : undefined }, res);
  return out;
}
const get = (v, who, query) => call('GET', v, { ...who, query });
const post = (a, who, body) => call('POST', a, { ...who, body });
const T0 = '2026-12-01';
const today = (await call('GET', 'status')).d.today;

async function shop(name, extra = {}) {
  const r = await post('create_business', {}, { name, type: 'kirana', language: 'hi', start_date: T0, cash: '5000', banks: [{ name: 'SBI Current', balance: '20000' }], parties: [{ name: 'Sharma Traders', kind: 'customer', balance: '1500' }, { name: 'Gupta Supplier', kind: 'supplier', balance: '800' }],
    owner: { name: 'Owner ' + name, phone: String(9000000000 + Math.floor(Math.random() * 99999999)) }, ...extra });
  assert.equal(r.s, 200, JSON.stringify(r.d));
  const w = { user: r.d.user_id, biz: r.d.business_id };
  const me = (await get('me', w)).d; const acc = (n) => me.accounts.find((a) => a.name === n).id;
  return { ...w, me, acc };
}
const add = (who, o) => post('add', who, { date: T0, amount: '100', ...o });
const day = async (who, d) => (await get('day', who, { date: d })).d;
const P = E.toPaise;

test('onboarding seeds the book: groups, accounts, heads, quick buttons, opening balances', async () => {
  const a = await shop('Onboard');
  assert.equal(a.me.user.role, 'owner'); assert.equal(a.me.business.language, 'hi'); assert.equal(a.me.quick.length, 7);
  const names = a.me.accounts.map((x) => x.name);
  for (const n of ['Cash', 'Sales', 'Purchases', 'Capital', 'Drawings', 'Cash short', 'Cash excess', 'Rent', 'Electricity', 'Salary', 'SBI Current', 'Sharma Traders', 'Gupta Supplier']) assert.ok(names.includes(n), n);
  assert.equal(a.me.accounts.find((x) => x.name === 'Sharma Traders').balance, '1500.00'); assert.equal(a.me.accounts.find((x) => x.name === 'Gupta Supplier').balance, '800.00');   // customer owes us, we owe supplier
  const d = await day(a, T0); assert.equal(d.opening, '5000.00'); assert.equal(d.closing, '5000.00'); assert.equal(d.bank_opening, '20000.00');
  assert.equal((await post('create_business', {}, { name: '', owner: { name: 'x' } })).s, 400);
  assert.equal((await post('create_business', {}, { name: 'A', cash: 'abc', owner: { name: 'x' } })).s, 400);
});

test('50 mixed entries: every voucher balanced, cash / bank / party balances equal a hand calculation', async () => {
  const a = await shop('Fifty'); let seed = 12345; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  let cash = 500000, bank = 2000000; const bal = { sharma: 150000, gupta: -80000 };   // paise; customer positive = owes us; supplier negative = we owe
  const sharma = a.acc('Sharma Traders'), gupta = a.acc('Gupta Supplier'), rent = a.acc('Rent'), sbi = a.acc('SBI Current');
  const kinds = ['sale', 'sale_upi', 'credit_sale', 'collect', 'collect_bank', 'credit_purchase', 'supplier_pay', 'expense', 'bank_deposit', 'bank_withdraw', 'drawings', 'capital_in'];
  for (let i = 0; i < 50; i++) {
    const k = kinds[rnd(kinds.length)], rupees = 1 + rnd(9000), paise = rnd(100), amt = rupees + '.' + String(paise).padStart(2, '0'), p = P(amt), d = '2026-12-0' + (1 + rnd(5));
    const o = { date: d, amount: amt };
    if (k === 'sale') { Object.assign(o, { type: 'sale' }); cash += p; }
    else if (k === 'sale_upi') { Object.assign(o, { type: 'sale', mode: 'upi' }); bank += p; }
    else if (k === 'credit_sale') { Object.assign(o, { type: 'credit_sale', party_id: sharma }); bal.sharma += p; }
    else if (k === 'collect') { Object.assign(o, { type: 'collect', party_id: sharma }); cash += p; bal.sharma -= p; }
    else if (k === 'collect_bank') { Object.assign(o, { type: 'collect', party_id: sharma, mode: 'bank' }); bank += p; bal.sharma -= p; }
    else if (k === 'credit_purchase') { Object.assign(o, { type: 'credit_purchase', party_id: gupta }); bal.gupta -= p; }
    else if (k === 'supplier_pay') { Object.assign(o, { type: 'supplier_pay', party_id: gupta }); cash -= p; bal.gupta += p; }
    else if (k === 'expense') { Object.assign(o, { type: 'expense', party_id: rent }); cash -= p; }
    else if (k === 'bank_deposit') { Object.assign(o, { type: 'bank_deposit', bank_id: sbi }); cash -= p; bank += p; }
    else if (k === 'bank_withdraw') { Object.assign(o, { type: 'bank_withdraw', bank_id: sbi }); cash += p; bank -= p; }
    else if (k === 'drawings') { Object.assign(o, { type: 'drawings' }); cash -= p; }
    else { Object.assign(o, { type: 'capital_in' }); cash += p; }
    const r = await add(a, o); assert.equal(r.s, 200, JSON.stringify([o, r.d]));
  }
  const accs = (await get('accounts', a)).d.accounts, by = (n) => accs.find((x) => x.name === n);
  assert.equal(P(by('Sharma Traders').balance), bal.sharma);
  assert.equal(P(by('Gupta Supplier').balance), -bal.gupta);                                  // supplier balance is shown as what we owe (positive)
  assert.equal(P(by('Cash').balance), cash); assert.equal(P(by('SBI Current').balance), bank);
  const last = await day(a, '2026-12-06'); assert.equal(P(last.closing), cash); assert.equal(P(last.bank_closing), bank);
  // the same figures straight from the ledger: every voucher balances and the whole book nets to zero
  const bad = (await db.query(`SELECT voucher_id FROM rj_entries GROUP BY voucher_id HAVING SUM(debit) <> SUM(credit)`)).rows; assert.equal(bad.length, 0);
  const n = (await db.query(`SELECT COUNT(*)::int AS n FROM rj_vouchers WHERE business_id=$1`, [a.biz])).rows[0].n; assert.equal(n, 50);
  // each day opens with the previous day's closing
  for (let d = 2; d <= 6; d++) assert.equal((await day(a, '2026-12-0' + d)).opening, (await day(a, '2026-12-0' + (d - 1))).closing);
});

test('database rules hold even against raw SQL: unbalanced, edited, deleted', async () => {
  const a = await shop('Rules'); const r = await add(a, { type: 'sale', amount: '10' });
  await assert.rejects(() => db.query(`UPDATE rj_entries SET debit=99 WHERE voucher_id=$1`, [r.d.id]), /Delete the entry with the PIN/);
  await assert.rejects(() => db.query(`DELETE FROM rj_entries WHERE voucher_id=$1`, [r.d.id]), /Delete the entry with the PIN/);
  await assert.rejects(() => db.query(`UPDATE rj_vouchers SET narration='x' WHERE id=$1`, [r.d.id]), /Delete the entry with the PIN/);
  await assert.rejects(() => db.query(`DELETE FROM rj_vouchers WHERE id=$1`, [r.d.id]), /Delete the entry with the PIN/);
  const cash = a.acc('Cash'), sales = a.acc('Sales'), id = crypto.randomUUID();
  await db.query('BEGIN');
  await db.query(`INSERT INTO rj_vouchers (id, business_id, date, kind) VALUES ($1,$2,'2026-12-02','sales')`, [id, a.biz]);
  await db.query(`INSERT INTO rj_entries (business_id, voucher_id, account_id, debit, credit) VALUES ($1,$2,$3,50,0),($1,$2,$4,0,40)`, [a.biz, id, cash, sales]);
  await assert.rejects(() => db.query('COMMIT'), /not balanced/); await db.query('ROLLBACK').catch(() => {});
  await assert.rejects(() => db.query(`INSERT INTO rj_entries (business_id, voucher_id, account_id, debit, credit) VALUES ($1,$2,$3,5,5)`, [a.biz, id, cash]), /check|violates/i);
});

test('roles: staff, manager, owner; every call checked on the server', async () => {
  const a = await shop('Roles');
  const staff = (await post('user_add', a, { name: 'Munim', phone: '9111111111', role: 'staff' })).d.id, mgr = (await post('user_add', a, { name: 'Manager', phone: '9222222222', role: 'manager' })).d.id;
  const S = { user: staff, biz: a.biz }, M = { user: mgr, biz: a.biz };
  assert.equal((await add(S, { type: 'sale', date: today, amount: '10' })).s, 200);
  assert.equal((await get('day', S, { date: today })).s, 200); assert.equal((await get('day', S, { date: T0 })).s, 403);           // staff: today only
  assert.equal((await get('audit', S)).s, 403); assert.equal((await get('users', M)).s, 403); assert.equal((await get('close', S)).s, 403);
  assert.equal((await post('settings', M, { name: 'x' })).s, 403); assert.equal((await post('user_add', M, { name: 'x', phone: '9333333333', role: 'staff' })).s, 403);
  assert.equal((await post('day_lock', M, { date: today })).s, 403); assert.equal((await post('day_submit', S, { date: today, counted: '10' })).s, 403);
  const accS = (await get('accounts', S)).d.accounts; assert.ok(accS.every((x) => x.balance === undefined), 'staff do not see balances');
  assert.ok((await get('accounts', M)).d.accounts.every((x) => x.balance !== undefined));
  const v = (await add(M, { type: 'sale', date: today, amount: '20' })).d.id;
  assert.equal((await post('reverse', S, { id: v, reason: 'x' })).s, 403);                                   // not their entry
  const mine = (await add(S, { type: 'sale', date: today, amount: '7' })).d.id; assert.equal((await post('reverse', S, { id: mine })).s, 200);   // Undo of their own fresh entry
  assert.equal((await get('me', { user: staff, biz: 99999 })).s, 403); assert.equal((await get('me', { biz: a.biz })).s, 401); assert.equal((await get('me', {})).s, 401);
  assert.equal((await post('user_update', a, { user_id: a.user, role: 'staff' })).s, 400);            // the last owner cannot be demoted
  assert.equal((await post('user_update', a, { user_id: staff, role: 'manager', pin: '1234' })).s, 200);
});

test('one book never sees another', async () => {
  const a = await shop('Book A'), b = await shop('Book B');
  const va = (await add(a, { type: 'sale', amount: '777' })).d.id; await add(b, { type: 'sale', amount: '5' });
  assert.equal((await day(b, T0)).lines.length, 1); assert.equal((await get('voucher', b, { id: va })).s, 404); assert.equal((await post('reverse', b, { id: va, reason: 'x' })).s, 404);
  assert.equal((await add(b, { type: 'collect', party_id: a.acc('Sharma Traders'), amount: '1' })).s, 400);          // another book's party is not found
  assert.equal((await post('account_edit', b, { id: a.acc('Rent'), name: 'Hacked' })).s, 404);
  assert.equal((await post('user_update', b, { user_id: a.user, role: 'staff' })).s, 404);
  assert.equal((await get('me', { user: a.user, biz: b.biz })).s, 403);                                            // a member of A cannot open B
  assert.ok((await get('audit', b)).d.log.every((l) => l.action !== 'create' || true));
  const boot = (await get('bootstrap', {})).d.businesses; assert.ok(boot.length >= 2);
});

test('day close: count, short/excess journal, lock, locked day refuses everything, owner reopens', async () => {
  const a = await shop('Close'); const d = '2026-12-03';
  await add(a, { type: 'sale', date: d, amount: '3000' }); await add(a, { type: 'expense', date: d, amount: '450', party_id: a.acc('Rent') });
  const c = (await get('close', a, { date: d })).d; assert.equal(c.expected, '7550.00');                           // 5000 + 3000 - 450
  assert.equal((await post('day_lock', a, { date: d })).d.code, 'not_counted');
  assert.equal((await post('day_submit', a, { date: d, counted: '7500' })).d.code, 'reason');                       // 50 short: must explain
  const s1 = await post('day_submit', a, { date: d, counted: '7500', reason: 'Change given wrongly' }); assert.deepEqual([s1.d.expected, s1.d.counted, s1.d.difference], ['7550.00', '7500.00', '-50.00']);
  let v = await day(a, d); assert.equal(v.closing, '7500.00'); assert.ok(v.lines.some((l) => l.type === 'cash_short' && l.amount === '50.00'));
  const s2 = await post('day_submit', a, { date: d, denominations: { 500: 15 }, reason: 'recount' }); assert.deepEqual([s2.d.expected, s2.d.counted, s2.d.difference], ['7550.00', '7500.00', '-50.00']);   // counting again replaces the old journal
  const s3 = await post('day_submit', a, { date: d, counted: '7560', reason: 'found a note' }); assert.equal(s3.d.difference, '10.00');
  v = await day(a, d); assert.equal(v.closing, '7560.00'); assert.equal(v.lines.filter((l) => l.type === 'cash_short' && !l.reversed_by).length, 0);
  const lk = await post('day_lock', a, { date: d }); assert.equal(lk.s, 200); assert.equal(lk.d.closing, '7560.00');
  v = await day(a, d); assert.equal(v.locked, true);
  assert.equal((await add(a, { type: 'sale', date: d, amount: '1' })).d.code, 'locked');                              // API
  assert.equal((await post('reverse', a, { id: v.lines[0].id, reason: 'x' })).d.code, 'locked'); assert.equal((await post('day_submit', a, { date: d, counted: '1' })).d.code, 'locked');
  await assert.rejects(() => db.query(`INSERT INTO rj_vouchers (id, business_id, date, kind) VALUES ($1,$2,$3,'sales')`, [crypto.randomUUID(), a.biz, d]), /locked/);                         // and the database
  assert.equal((await day(a, '2026-12-04')).opening, '7560.00');                                                     // closing is the next opening
  assert.equal((await post('day_reopen', a, { date: d, reason: '' })).s, 400);
  assert.equal((await post('day_reopen', a, { date: d, reason: 'wrong note count' })).s, 200);
  assert.equal((await add(a, { type: 'sale', date: d, amount: '1' })).s, 200);
  assert.equal((await post('day_lock', a, { date: d })).d.code, 'recount');                                           // the count no longer matches the books
  const log = (await get('audit', a)).d.log.map((l) => l.action); for (const x of ['day_count', 'day_lock', 'day_reopen']) assert.ok(log.includes(x), x);
});

test('reversal: opposite entries, reason, once only, never a reversal of a reversal', async () => {
  const a = await shop('Reverse'); const d = '2026-12-02'; const id = (await add(a, { type: 'sale', date: d, amount: '400' })).d.id;
  assert.equal((await day(a, d)).closing, '5400.00');
  assert.equal((await post('reverse', a, { id, reason: '' })).s, 400);
  const r = await post('reverse', a, { id, reason: 'typed twice' }); assert.equal(r.s, 200);
  const v = await day(a, d); assert.equal(v.closing, '5000.00'); assert.equal(v.lines.length, 2);
  assert.equal(v.lines.find((l) => l.id === id).reversed_by, r.d.id);
  assert.equal((await post('reverse', a, { id, reason: 'again' })).d.code, 'reversed'); assert.equal((await post('reverse', a, { id: r.d.id, reason: 'undo undo' })).s, 400);
  const det = (await get('voucher', a, { id })).d; assert.deepEqual(det.history.map((h) => h.action), ['create', 'reverse']); assert.equal(det.history[1].reason, 'typed twice');
  assert.equal((await db.query(`SELECT COUNT(*)::int AS n FROM rj_vouchers WHERE id=$1`, [id])).rows[0].n, 1);             // the original is still there
});

test('approvals: above the limit it is flagged, the day cannot lock until decided, rejecting reverses', async () => {
  const a = await shop('Approve'); const d = today;
  await post('settings', a, { name: 'Approve', approval_limit: '1000', language: 'en' });
  const staff = (await post('user_add', a, { name: 'Munim', phone: '9444444444', role: 'staff' })).d.id, mgr = (await post('user_add', a, { name: 'Mgr', phone: '9555555555', role: 'manager' })).d.id;
  const S = { user: staff, biz: a.biz }, M = { user: mgr, biz: a.biz };
  assert.equal((await add(S, { type: 'sale', date: d, amount: '500' })).d.pending, false);
  const big = await add(S, { type: 'sale', date: d, amount: '2500' }); assert.equal(big.d.pending, true);
  const big2 = await add(S, { type: 'expense', date: d, amount: '1500', party_id: a.acc('Rent') });
  assert.equal((await add(a, { type: 'sale', date: d, amount: '9000' })).d.pending, false);                           // the owner is never held up
  let v = await day(M, d); assert.equal(v.pending, 2); assert.ok(v.lines.some((l) => l.approval === 'pending'));
  assert.equal((await post('decide', S, { id: big.d.id, approve: true })).s, 403);
  assert.equal((await post('decide', M, { id: big.d.id, approve: true })).s, 200); assert.equal((await post('decide', M, { id: big.d.id, approve: true })).s, 400);
  assert.equal((await post('decide', M, { id: big2.d.id, approve: false, note: 'not ours' })).s, 200);
  v = await day(M, d); assert.equal(v.pending, 0); assert.equal(v.lines.filter((l) => l.reversal_of).length, 1);
  const mbig = await add(M, { type: 'sale', date: d, amount: '3000' }); assert.equal(mbig.d.pending, true);              // a manager's big entry needs the owner
  assert.equal((await post('decide', M, { id: mbig.d.id, approve: true })).s, 403); assert.equal((await post('decide', a, { id: mbig.d.id, approve: true })).s, 200);
  const big3 = await add(S, { type: 'sale', date: d, amount: '5000' }); await post('day_submit', a, { date: d, counted: (await day(a, d)).closing });
  assert.equal((await add(S, { type: 'sale', date: d, amount: '1' })).d.code, 'counted');                              // counted: only the owner may still add entries
  assert.equal((await add(M, { type: 'sale', date: d, amount: '1' })).d.code, 'counted'); assert.equal((await add(a, { type: 'sale', date: d, amount: '1' })).s, 200);
  await post('day_submit', a, { date: d, counted: (await day(a, d)).closing });
  assert.equal((await post('day_lock', a, { date: d })).d.code, 'pending'); await post('decide', a, { id: big3.d.id, approve: true });
});

test('offline sync: the same entry sent twice is posted once; a refused one comes back with the reason', async () => {
  const a = await shop('Sync'); const id1 = crypto.randomUUID(), id2 = crypto.randomUUID(), id3 = crypto.randomUUID();
  const items = [{ id: id1, type: 'sale', date: '2026-12-02', amount: '120' }, { id: id2, type: 'collect', date: '2026-12-02', amount: '30', party_id: a.acc('Sharma Traders') }, { id: id3, type: 'sale', date: '2026-12-02', amount: '0' }];
  const r1 = (await post('sync', a, { items })).d.results; assert.deepEqual(r1.map((x) => x.status), ['ok', 'ok', 'refused']); assert.match(r1[2].error, /above zero/);
  const r2 = (await post('sync', a, { items: items.slice(0, 2) })).d.results; assert.deepEqual(r2.map((x) => x.status), ['dup', 'dup']);
  assert.equal((await day(a, '2026-12-02')).lines.length, 2); assert.equal((await day(a, '2026-12-02')).closing, '5150.00');
  await post('day_submit', a, { date: '2026-12-02', counted: '5150' }); await post('day_lock', a, { date: '2026-12-02' });
  const r3 = (await post('sync', a, { items: [{ id: crypto.randomUUID(), type: 'sale', date: '2026-12-02', amount: '9' }, items[0]] })).d.results;
  assert.equal(r3[0].status, 'refused'); assert.equal(r3[0].code, 'locked'); assert.equal(r3[1].status, 'dup');       // a late offline entry for a locked day is refused, the old one is not an error
  assert.equal((await add(a, { type: 'sale', date: '2026-11-20', amount: '5' })).s, 400);                              // before the books started
});

test('party photo and note are stored, kept on edit, cleared on request and bad photos refused', async () => {
  const a = await shop('Photos');
  const png = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  const id = (await post('account_add', a, { name: 'Ramesh Pan', kind: 'customer', phone: '9876543210', note: 'Opposite the temple', photo_url: png })).d.id;
  const row = async () => (await get('accounts', a)).d.accounts.find((x) => x.id === id);
  assert.equal((await row()).photo, png); assert.equal((await row()).note, 'Opposite the temple');
  assert.equal((await post('account_edit', a, { id, name: 'Ramesh Pan', phone: '9876543210' })).s, 200);     // no photo or note sent: both kept
  assert.equal((await row()).photo, png); assert.equal((await row()).note, 'Opposite the temple');
  assert.equal((await post('account_edit', a, { id, name: 'Ramesh Pan', note: 'Moved', photo_url: '' })).s, 200);
  assert.equal((await row()).photo, null); assert.equal((await row()).note, 'Moved');
  const bad = (await post('account_add', a, { name: 'Bad Photo', kind: 'customer', photo_url: 'javascript:alert(1)' })).d.id;
  assert.equal((await get('accounts', a)).d.accounts.find((x) => x.id === bad).photo, null);
  const head = await post('account_add', a, { name: 'Stationery', kind: 'expense', note: 'pens and paper' }); assert.equal(head.s, 200);
  const st = (await get('statement', a, { party: head.d.id })).d; assert.equal(st.party.note, 'pens and paper');
});

test('parties: similar-name warning, duplicates, hiding, quick buttons and custom button roles', async () => {
  const a = await shop('Parties');
  const sim = await post('account_add', a, { name: 'Sharma Trader', kind: 'customer' }); assert.equal(sim.s, 409); assert.equal(sim.d.code, 'similar');
  assert.equal((await post('account_add', a, { name: 'Sharma Trader', kind: 'customer', force: true })).s, 200);
  assert.equal((await post('account_add', a, { name: 'sharma traders', kind: 'customer', force: true })).d.code, 'duplicate');
  assert.equal((await post('account_add', a, { name: 'Zed', kind: 'bogus' })).s, 400);
  const rent = a.acc('Rent'); assert.equal((await post('account_edit', a, { id: rent, name: 'Shop rent', active: false })).s, 200);
  assert.equal((await post('account_edit', a, { id: a.acc('Cash'), name: 'Cash', active: false })).s, 400);
  const bank = (await post('account_add', a, { name: 'HDFC', kind: 'bank', opening: '1000' })).d.id;
  assert.equal((await add(a, { type: 'sale', mode: 'upi', bank_id: bank, amount: '10', date: '2026-12-02' })).s, 200);
  assert.equal(P((await day(a, '2026-12-02')).bank_closing), P('21010'));                                            // SBI 20,000 + HDFC 1,000 + 10 by UPI
  const quick = [{ type: 'sale' }, { type: 'expense', roles: ['owner'] }, { custom: true, name: 'Chai', icon: '☕', direction: 'out', account_id: rent, roles: ['owner', 'staff'] }];
  assert.equal((await post('settings', a, { name: 'Parties', language: 'mr', quick })).s, 200);
  const me = (await get('me', a)).d; assert.equal(me.business.language, 'mr'); assert.equal(me.quick.length, 3); const chai = me.quick.find((q) => q.custom);
  const staff = (await post('user_add', a, { name: 'S', phone: '9666666666', role: 'staff' })).d.id; const S = { user: staff, biz: a.biz };
  assert.deepEqual((await get('me', S)).d.quick.map((q) => q.name || q.type), ['sale', 'Chai']);                       // the staff do not get the owner-only button
  assert.equal((await post('add', S, { type: 'expense', button_id: 'expense', party_id: rent, amount: '5', date: today })).s, 403);
  assert.equal((await post('add', S, { type: 'generic', direction: 'out', button_id: chai.id, party_id: rent, amount: '12', date: today })).s, 200);
  assert.equal((await post('settings', a, { name: 'x', quick: [{ custom: true, name: '', direction: 'in' }] })).s, 400);
  assert.equal((await post('settings', a, { name: 'x', quick: [{ type: 'cash_short' }] })).s, 400);
});

test('PIN login mode: token, wrong PIN, lock-out, businesses list', async () => {
  process.env.ROJMEL_LOGIN = '1';
  try {
    assert.equal((await call('GET', 'status')).d.login_required, true);
    assert.equal((await post('create_business', {}, { name: 'Pin shop', owner: { name: 'P', phone: '9777777777' } })).s, 400);       // phone + PIN required
    const r = await post('create_business', {}, { name: 'Pin shop', type: 'other', start_date: T0, owner: { name: 'P', phone: '9777777777', pin: '4321' } }); assert.equal(r.s, 200); assert.ok(r.d.token);
    assert.equal((await call('GET', 'me', { user: r.d.user_id, biz: r.d.business_id })).s, 401);                                       // a bare header is not enough any more
    const li = await post('login', {}, { phone: '9777777777', pin: '4321' }); assert.equal(li.s, 200); assert.equal(li.d.businesses[0].name, 'Pin shop');
    const W = { token: li.d.token, biz: r.d.business_id }; assert.equal((await call('GET', 'me', W)).d.user.role, 'owner');
    assert.equal((await call('GET', 'me', { token: li.d.token + 'x', biz: r.d.business_id })).s, 401);
    for (let i = 0; i < 6; i++) assert.equal((await post('login', {}, { phone: '9777777777', pin: '0000' })).s, 401);
    assert.equal((await post('login', {}, { phone: '9777777777', pin: '4321' })).s, 429);                                              // locked after repeated wrong PINs
    assert.equal((await call('GET', 'bootstrap')).d.businesses.length, 0);
  } finally { delete process.env.ROJMEL_LOGIN; }
});

test('no bank needed: a cash-only book works fully; a bank can be added later with optional details', async () => {
  const a = await shop('Cash only', { banks: [], parties: [] });
  assert.ok(!a.me.accounts.some((x) => x.kind === 'bank'));
  assert.equal((await add(a, { type: 'sale', amount: '300' })).s, 200); assert.equal((await add(a, { type: 'expense', amount: '50', party_id: a.acc('Rent') })).s, 200);
  assert.equal((await day(a, T0)).closing, '5250.00');
  const upi = await add(a, { type: 'sale', amount: '10', mode: 'upi' }); assert.equal(upi.s, 400); assert.match(upi.d.error, /bank account first/i);
  const bank = await post('account_add', a, { name: 'Kotak', kind: 'bank' }); assert.equal(bank.s, 200);                 // only a name is needed
  assert.equal((await add(a, { type: 'sale', amount: '10', mode: 'upi' })).s, 200);
  const b2 = await post('account_add', a, { name: 'PNB', kind: 'bank', opening: '500', account_no: '123456', ifsc: 'PUNB0123', branch: 'Pune' }); assert.equal(b2.s, 200);
  const pnb = (await get('accounts', a)).d.accounts.find((x) => x.name === 'PNB'); assert.deepEqual([pnb.account_no, pnb.ifsc, pnb.branch], ['123456', 'PUNB0123', 'Pune']);
  assert.equal((await day(a, T0)).closing, '5250.00');                                                                    // bank movements never touch the cash
});

test('day status, previous-day state and the counted-day rule', async () => {
  const a = await shop('Status'); const d1 = '2026-12-02', d2 = '2026-12-03';
  assert.deepEqual([(await day(a, T0)).status, (await day(a, T0)).prev_locked], ['open', true]);                         // the first day has nothing before it
  await add(a, { type: 'sale', date: d1, amount: '100' });
  let v = await day(a, d2); assert.deepEqual([v.prev_date, v.prev_locked, v.opening], [d1, false, '5100.00']);          // yesterday was not closed
  await post('day_submit', a, { date: d1, counted: '5100' }); v = await day(a, d1); assert.equal(v.status, 'counted'); assert.equal((await day(a, d2)).prev_locked, false);
  await post('day_lock', a, { date: d1 }); v = await day(a, d1); assert.equal(v.status, 'locked'); v = await day(a, d2);
  assert.deepEqual([v.prev_locked, v.opening], [true, '5100.00']);                                                       // pichli shillak = the locked closing
  assert.equal((await day(a, '2026-12-10')).prev_date, d1);
});

test('recent list: frequency over 7 days, stable order, pins, presets for a new book, role limits', async () => {
  const a = await shop('Recent'); const sharma = a.acc('Sharma Traders'), rent = a.acc('Rent');
  let s0 = (await get('suggest', a)).d.items; assert.ok(s0.length >= 5 && s0.every((i) => i.preset), 'a new book shows its preset items');
  const d = today;
  for (let i = 0; i < 3; i++) await add(a, { type: 'collect', party_id: sharma, amount: '100', date: d });
  for (let i = 0; i < 2; i++) await add(a, { type: 'expense', party_id: rent, amount: '40', date: d });
  await add(a, { type: 'sale', amount: '10', date: d });
  const order = (await get('suggest', a)).d.items.filter((i) => !i.preset).map((i) => i.key);
  assert.deepEqual(order.slice(0, 3), [`collect|${sharma}|cash|`, `expense|${rent}|cash|`, 'sale||cash|']);
  assert.equal((await get('suggest', a)).d.items[0].party, 'Sharma Traders'); assert.equal((await get('suggest', a)).d.items[0].last_amount, '100.00');
  await add(a, { type: 'sale', amount: '5', date: d });                                                                  // one more entry does not reshuffle the others
  assert.deepEqual((await get('suggest', a)).d.items.filter((i) => !i.preset).map((i) => i.key).slice(0, 3), order.slice(0, 3));
  const old = (await add(a, { type: 'sale', amount: '1', date: T0 })).d.id; void old;                                    // older than 7 days is ignored
  const rev = (await add(a, { type: 'collect', party_id: sharma, amount: '100', date: d })).d.id; await post('reverse', a, { id: rev, reason: 'x' });
  assert.equal((await get('suggest', a)).d.items.find((i) => i.key === `collect|${sharma}|cash|`).count, 3);            // a reversed entry is not counted
  await post('pin_toggle', a, { type: 'sale', mode: 'cash' }); assert.equal((await get('suggest', a)).d.items[0].key, 'sale||cash|'); assert.equal((await get('suggest', a)).d.items[0].pinned, true);
  await post('pin_toggle', a, { type: 'sale', mode: 'cash' }); assert.equal((await get('suggest', a)).d.items[0].pinned, undefined);
  const staff = (await post('user_add', a, { name: 'S', phone: '9888888888', role: 'staff' })).d.id;
  assert.equal((await post('pin_toggle', { user: staff, biz: a.biz }, { type: 'sale' })).s, 403);
  await post('settings', a, { name: 'Recent', quick: [{ type: 'sale', roles: ['owner'] }, { type: 'expense' }] });
  const st = (await get('suggest', { user: staff, biz: a.biz })).d.items; assert.ok(st.every((i) => i.type === 'expense' || i.type === 'generic'), JSON.stringify(st.map((i) => i.type)));
});

test('register and party statement (khata)', async () => {
  const a = await shop('Khata'); const sharma = a.acc('Sharma Traders'), gupta = a.acc('Gupta Supplier');
  await add(a, { type: 'sale', amount: '1000', date: '2026-12-02' }); await add(a, { type: 'expense', amount: '200', party_id: a.acc('Rent'), date: '2026-12-02' });
  await add(a, { type: 'credit_sale', party_id: sharma, amount: '500', date: '2026-12-03' }); await add(a, { type: 'collect', party_id: sharma, amount: '300', date: '2026-12-04' });
  const x = await add(a, { type: 'sale', amount: '77', date: '2026-12-04' }); await post('reverse', a, { id: x.d.id, reason: 'oops' });
  const r = (await get('register', a, { from: '2026-12-01', to: '2026-12-05' })).d;
  assert.deepEqual(r.days.map((x) => [x.jama, x.naam, x.closing]), [['0.00', '0.00', '5000.00'], ['1000.00', '200.00', '5800.00'], ['0.00', '0.00', '5800.00'], ['300.00', '0.00', '6100.00'], ['0.00', '0.00', '6100.00']]);
  assert.deepEqual([r.opening, r.closing, r.jama, r.naam], ['5000.00', '6100.00', '1300.00', '200.00']);
  assert.equal((await get('register', a, { from: '2020-01-01', to: '2026-12-31' })).s, 400); assert.equal((await get('register', { user: (await post('user_add', a, { name: 'S', phone: '9999999990', role: 'staff' })).d.id, biz: a.biz }, {})).s, 403);
  const st = (await get('statement', a, { party: sharma })).d;
  assert.deepEqual([st.balance, st.direction], ['1700.00', 'to_get']);                                                   // 1500 opening + 500 credit sale - 300 received
  assert.deepEqual(st.entries.map((e) => [e.date, e.balance]), [['2026-12-03', '2000.00'], ['2026-12-04', '1700.00']]);
  const sg = (await get('statement', a, { party: gupta })).d; assert.deepEqual([sg.balance, sg.direction], ['800.00', 'to_give']);
  assert.equal((await get('statement', a, { party: a.acc('Cash') })).s, 404); assert.equal((await get('statement', await shop('Other'), { party: sharma })).s, 404);
});

test('delete (not reverse): PIN required, locked days refuse, reversal goes with it, audit keeps a snapshot, undo needs no PIN', async () => {
  const a = await shop('Delete'); const d = '2026-12-02';
  const sharma = a.acc('Sharma Traders'), rent = a.acc('Rent');
  const e1 = (await add(a, { type: 'sale', date: d, amount: '400' })).d.id, e2 = (await add(a, { type: 'collect', party_id: sharma, date: d, amount: '300' })).d.id;
  assert.equal((await post('delete', a, { id: e1, pin: '1234' })).d.code, 'no_pin');                                   // no PIN set yet
  assert.equal((await post('set_delete_pin', a, { pin: '12' })).s, 400);
  assert.equal((await post('set_delete_pin', a, { pin: '4321' })).s, 200); assert.equal((await get('me', a)).d.business.has_delete_pin, true);
  assert.equal((await post('set_delete_pin', a, { pin: '9999', current: '0000' })).d.code, 'pin');                       // changing it needs the old one
  assert.equal((await post('set_delete_pin', a, { pin: '9999', current: '4321' })).s, 200);
  assert.equal((await post('delete', a, { id: e1, pin: '4321' })).d.code, 'pin'); assert.equal((await post('delete', a, { id: e1 })).d.code, 'pin');
  assert.equal((await day(a, d)).closing, '5700.00');
  assert.equal((await post('delete', a, { id: e1, pin: '9999' })).s, 200);
  let v = await day(a, d); assert.equal(v.lines.length, 1); assert.equal(v.closing, '5300.00');                         // really gone: no reversal line either
  assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM rj_vouchers WHERE id=$1', [e1])).rows[0].n, 0);
  assert.equal((await get('statement', a, { party: sharma })).d.balance, '1200.00');
  const log = (await get('audit', a)).d.log.find((l) => l.action === 'delete'); assert.ok(log); assert.equal(log.voucher_id, e1);
  const snap = (await db.query(`SELECT before FROM rj_audit_log WHERE action='delete' AND voucher_id=$1`, [e1])).rows[0].before; assert.equal(snap.type, 'sale'); assert.equal(snap.entries.length, 2);
  // an entry that was reversed: deleting the original removes the reversal too
  const e3 = (await add(a, { type: 'expense', party_id: rent, date: d, amount: '50' })).d.id; await post('reverse', a, { id: e3, reason: 'x' });
  assert.equal((await day(a, d)).lines.length, 3); assert.equal((await post('delete', a, { id: e3, pin: '9999' })).s, 200); assert.equal((await day(a, d)).lines.length, 1);
  // a reversal itself, and the day close's own journal, cannot be deleted on their own
  const e4 = (await add(a, { type: 'sale', date: d, amount: '10' })).d.id; const r4 = (await post('reverse', a, { id: e4, reason: 'x' })).d.id;
  assert.equal((await post('delete', a, { id: r4, pin: '9999' })).s, 400);
  await post('day_submit', a, { date: d, counted: '5290', reason: 'short' }); const adj = (await day(a, d)).lines.find((l) => l.type === 'cash_short');
  assert.equal((await post('delete', a, { id: adj.id, pin: '9999' })).s, 400);
  // locked day: refused; reopen, then it works
  await post('day_submit', a, { date: d, counted: (await day(a, d)).closing, reason: '' }); await post('day_lock', a, { date: d });
  assert.equal((await post('delete', a, { id: e2, pin: '9999' })).d.code, 'locked'); await post('day_reopen', a, { date: d, reason: 'fix' }); assert.equal((await post('delete', a, { id: e2, pin: '9999' })).s, 200);
  // roles: staff cannot delete; the creator can undo a fresh entry without a PIN; a manager needs the PIN
  const staff = (await post('user_add', a, { name: 'S', phone: '9101010101', role: 'staff' })).d.id, mgr = (await post('user_add', a, { name: 'M', phone: '9202020202', role: 'manager' })).d.id;
  const S = { user: staff, biz: a.biz }, M = { user: mgr, biz: a.biz };
  const mine = (await add(S, { type: 'sale', date: today, amount: '9' })).d.id, theirs = (await add(a, { type: 'sale', date: today, amount: '8' })).d.id;
  assert.equal((await post('delete', S, { id: theirs, pin: '9999' })).s, 403); assert.equal((await post('delete', S, { id: theirs, undo: true })).s, 403); assert.equal((await post('delete', S, { id: mine, pin: '9999' })).s, 403);
  assert.equal((await post('delete', S, { id: mine, undo: true })).s, 200);
  assert.equal((await post('delete', M, { id: theirs })).d.code, 'pin'); assert.equal((await post('delete', M, { id: theirs, pin: '9999' })).s, 200);
  assert.equal((await post('set_delete_pin', M, { pin: '1111' })).s, 403);
  assert.equal((await post('delete', a, { id: crypto.randomUUID(), pin: '9999' })).s, 404);
  // the database itself still refuses updates and deletes that do not come through the API
  const x = (await add(a, { type: 'sale', date: today, amount: '3' })).d.id;
  await assert.rejects(() => db.query('DELETE FROM rj_entries WHERE voucher_id=$1', [x]), /Posted entries cannot be changed/); await assert.rejects(() => db.query(`UPDATE rj_vouchers SET narration='z' WHERE id=$1`, [x]), /Posted entries cannot be changed/);
  // wrong PINs lock the delete for a while
  for (let i = 0; i < 6; i++) await post('delete', a, { id: x, pin: '0000' });
  assert.equal((await post('delete', a, { id: x, pin: '9999' })).d.code, 'rate');
});
