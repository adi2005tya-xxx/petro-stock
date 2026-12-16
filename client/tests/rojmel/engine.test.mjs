import test from 'node:test';
import assert from 'node:assert/strict';
import { toPaise, fromPaise, fmtINR, postEntry, lineView, dayCloseDiff, countDenoms, RojmelError, TYPES } from '../../shared/rojmelEngine.js';
import { similarNames } from '../../shared/rojmelNames.js';

const ctx = {
  accounts: {
    1: { id: 1, kind: 'cash', name: 'Cash' }, 2: { id: 2, kind: 'bank', name: 'SBI' }, 3: { id: 3, kind: 'bank', name: 'HDFC' }, 4: { id: 4, kind: 'income', name: 'Sales' },
    5: { id: 5, kind: 'expense', name: 'Purchases' }, 6: { id: 6, kind: 'owner', name: 'Capital' }, 7: { id: 7, kind: 'owner', name: 'Drawings' }, 8: { id: 8, kind: 'customer', name: 'Sharma' },
    9: { id: 9, kind: 'supplier', name: 'Gupta' }, 10: { id: 10, kind: 'staff', name: 'Raju' }, 11: { id: 11, kind: 'expense', name: 'Rent' }, 12: { id: 12, kind: 'expense', name: 'Cash short' }, 13: { id: 13, kind: 'income', name: 'Cash excess' },
  },
  cashId: 1, defaultBankId: 2, salesId: 4, purchasesId: 5, capitalId: 6, drawingsId: 7, cashShortId: 12, cashExcessId: 13,
};
const day = '2026-12-10';
const dc = (e) => e.map((x) => [x.account_id, x.debit, x.credit]);

test('money: exact paise, no float errors', () => {
  assert.equal(toPaise('0.1') + toPaise('0.2'), toPaise('0.3'));
  assert.equal(toPaise(19.99), 1999); assert.equal(toPaise('1,23,456.5'), 12345650); assert.equal(fromPaise(5), '0.05'); assert.equal(fromPaise(-12345), '-123.45');
  for (const x of ['', 'abc', '1.234', '1e3', '--1', null]) assert.throws(() => toPaise(x), RojmelError, String(x));
  let t = 0; for (let i = 0; i < 1000; i++) t += toPaise('0.10'); assert.equal(fromPaise(t), '100.00');
});

test('Indian number format', () => {
  assert.equal(fmtINR('123456'), '₹1,23,456.00'); assert.equal(fmtINR('999.5'), '₹999.50'); assert.equal(fmtINR('12345678.9'), '₹1,23,45,678.90');
  assert.equal(fmtINR('-1000'), '-₹1,000.00'); assert.equal(fmtINR('1000', { symbol: false, decimals: false }), '1,000');
});

test('every entry type posts the mapping in the spec', () => {
  const p = (o) => postEntry({ date: day, amount: '100', ...o }, ctx);
  assert.deepEqual(dc(p({ type: 'sale' }).entries), [[1, '100.00', '0.00'], [4, '0.00', '100.00']]);                       // Dr Cash, Cr Sales
  assert.deepEqual(dc(p({ type: 'sale', mode: 'upi' }).entries), [[2, '100.00', '0.00'], [4, '0.00', '100.00']]);          // Dr Bank, Cr Sales
  assert.deepEqual(dc(p({ type: 'sale', mode: 'upi', bank_id: 3 }).entries), [[3, '100.00', '0.00'], [4, '0.00', '100.00']]);
  assert.deepEqual(dc(p({ type: 'credit_sale', party_id: 8 }).entries), [[8, '100.00', '0.00'], [4, '0.00', '100.00']]);   // Dr Customer, Cr Sales
  assert.deepEqual(dc(p({ type: 'collect', party_id: 8 }).entries), [[1, '100.00', '0.00'], [8, '0.00', '100.00']]);       // Dr Cash, Cr Customer
  assert.deepEqual(dc(p({ type: 'collect', party_id: 8, mode: 'bank' }).entries), [[2, '100.00', '0.00'], [8, '0.00', '100.00']]);
  assert.deepEqual(dc(p({ type: 'credit_purchase', party_id: 9 }).entries), [[5, '100.00', '0.00'], [9, '0.00', '100.00']]);// Dr Purchases, Cr Supplier
  assert.deepEqual(dc(p({ type: 'supplier_pay', party_id: 9 }).entries), [[9, '100.00', '0.00'], [1, '0.00', '100.00']]);   // Dr Supplier, Cr Cash
  assert.deepEqual(dc(p({ type: 'supplier_pay', party_id: 9, mode: 'cheque' }).entries), [[9, '100.00', '0.00'], [2, '0.00', '100.00']]);
  assert.deepEqual(dc(p({ type: 'expense', party_id: 11 }).entries), [[11, '100.00', '0.00'], [1, '0.00', '100.00']]);      // Dr Expense, Cr Cash
  assert.deepEqual(dc(p({ type: 'bank_deposit' }).entries), [[2, '100.00', '0.00'], [1, '0.00', '100.00']]);               // contra: Dr Bank, Cr Cash
  assert.deepEqual(dc(p({ type: 'bank_withdraw' }).entries), [[1, '100.00', '0.00'], [2, '0.00', '100.00']]);              // contra: Dr Cash, Cr Bank
  assert.deepEqual(dc(p({ type: 'drawings' }).entries), [[7, '100.00', '0.00'], [1, '0.00', '100.00']]);
  assert.deepEqual(dc(p({ type: 'capital_in', mode: 'bank' }).entries), [[2, '100.00', '0.00'], [6, '0.00', '100.00']]);
  assert.deepEqual(dc(p({ type: 'staff_advance', party_id: 10 }).entries), [[10, '100.00', '0.00'], [1, '0.00', '100.00']]);
  assert.deepEqual(dc(p({ type: 'cash_short' }).entries), [[12, '100.00', '0.00'], [1, '0.00', '100.00']]);
  assert.deepEqual(dc(p({ type: 'cash_excess' }).entries), [[1, '100.00', '0.00'], [13, '0.00', '100.00']]);
  assert.deepEqual(dc(p({ type: 'generic', direction: 'in', party_id: 8 }).entries), [[1, '100.00', '0.00'], [8, '0.00', '100.00']]);   // Aaya
  assert.deepEqual(dc(p({ type: 'generic', direction: 'out', party_id: 9, mode: 'bank' }).entries), [[9, '100.00', '0.00'], [2, '0.00', '100.00']]); // Gaya
  assert.equal(p({ type: 'sale' }).voucher.kind, 'sales'); assert.equal(p({ type: 'collect', party_id: 8 }).voucher.kind, 'receipt'); assert.equal(p({ type: 'bank_deposit' }).voucher.kind, 'contra');
  assert.equal(p({ type: 'generic', direction: 'out', party_id: 9 }).voucher.kind, 'payment');
});

test('every posted voucher balances, for awkward amounts too', () => {
  for (const a of ['0.01', '0.10', '33.33', '99999999.99', '1234567.89', '5']) for (const type of Object.keys(TYPES)) {
    if (type === 'journal') continue;
    const party = { credit_sale: 8, collect: 8, credit_purchase: 9, supplier_pay: 9, expense: 11, staff_advance: 10, generic: 8 }[type];
    const r = postEntry({ type, amount: a, date: day, party_id: party, direction: 'in' }, ctx);
    const d = r.entries.reduce((s, e) => s + toPaise(e.debit), 0), c = r.entries.reduce((s, e) => s + toPaise(e.credit), 0);
    assert.equal(d, c, type + ' ' + a); assert.equal(d, toPaise(a));
    for (const e of r.entries) assert.ok((toPaise(e.debit) > 0) !== (toPaise(e.credit) > 0), 'one side only');
  }
});

test('bad input is refused with a clear message', () => {
  const p = (o) => postEntry({ date: day, amount: '10', ...o }, ctx);
  assert.throws(() => p({ type: 'nope' }), /Unknown/); assert.throws(() => p({ type: 'sale', amount: '0' }), /above zero/); assert.throws(() => p({ type: 'sale', amount: '-5' }), /valid amount|above zero/);
  assert.throws(() => p({ type: 'sale', date: '2026-02-30' }), /valid date/); assert.throws(() => p({ type: 'sale', mode: 'barter' }), /cash, bank/);
  assert.throws(() => p({ type: 'credit_sale' }), /Choose the party/); assert.throws(() => p({ type: 'credit_sale', party_id: 9 }), /cannot be used/);       // a supplier is not a customer
  assert.throws(() => p({ type: 'expense', party_id: 8 }), /cannot be used/); assert.throws(() => p({ type: 'generic', party_id: 1, direction: 'in' }), /not cash or bank/);
  assert.throws(() => p({ type: 'generic', party_id: 8 }), /Aaya/); assert.throws(() => p({ type: 'sale', amount: '99999999999' }), /too large/);
  assert.throws(() => postEntry({ type: 'sale', mode: 'upi', date: day, amount: '5' }, { ...ctx, defaultBankId: null }), /bank account first/);
  assert.throws(() => p({ type: 'collect', party_id: 999 }), /not found/);
});

test('journal must balance and each line has one side', () => {
  const j = (lines) => postEntry({ type: 'journal', date: day, lines, is_ca_entry: true }, ctx);
  assert.equal(j([{ account_id: 11, debit: '50' }, { account_id: 1, credit: '50' }]).voucher.is_ca_entry, true);
  assert.throws(() => j([{ account_id: 11, debit: '50' }, { account_id: 1, credit: '40' }]), /equal/); assert.throws(() => j([{ account_id: 11, debit: '50', credit: '50' }, { account_id: 1, credit: '0' }]), /either/); assert.throws(() => j([{ account_id: 11, debit: '5' }]), /two lines/);
});

test('lineView: which column and how much cash moved', () => {
  const v = (type, o = {}) => { const r = postEntry({ type, amount: '250.50', date: day, ...o }, ctx); return lineView(r.entries, ctx.accounts); };
  assert.deepEqual([v('sale').side, v('sale').cash], ['in', 25050]); assert.deepEqual([v('expense', { party_id: 11 }).side, v('expense', { party_id: 11 }).cash], ['out', -25050]);
  assert.equal(v('credit_sale', { party_id: 8 }).side, 'credit'); assert.equal(v('credit_sale', { party_id: 8 }).cash, 0);
  assert.deepEqual([v('sale', { mode: 'upi' }).side, v('sale', { mode: 'upi' }).cash, v('sale', { mode: 'upi' }).bank], ['in', 0, 25050]);
  assert.deepEqual([v('bank_deposit').side, v('bank_deposit').cash, v('bank_deposit').bank], ['out', -25050, 25050]);
});

test('day close arithmetic and denomination count', () => {
  assert.deepEqual(dayCloseDiff(10000, 10000), { diff: 0, type: null, amount: 0 }); assert.equal(dayCloseDiff(10000, 9500).type, 'cash_short'); assert.equal(dayCloseDiff(10000, 10250).type, 'cash_excess'); assert.equal(dayCloseDiff(10000, 9500).amount, 500);
  assert.equal(countDenoms({ 500: 3, 200: 2, 100: 1, 50: 0, 20: 4, 10: 5, 5: 1, 1: 3 }), (1500 + 400 + 100 + 80 + 50 + 5 + 3) * 100);
  assert.throws(() => countDenoms({ 500: 1.5 }), /whole/); assert.throws(() => countDenoms({ 500: -1 }), /whole/);
});

test('similar names warn before a duplicate party is made', () => {
  const list = ['Sharma Traders', 'Gupta', 'Raju'];
  assert.deepEqual(similarNames('sharma traders', list), ['Sharma Traders']); assert.deepEqual(similarNames('Sharma Trader', list), ['Sharma Traders']); assert.deepEqual(similarNames('Guptaa', list), ['Gupta']);
  assert.deepEqual(similarNames('Mehta', list), []); assert.deepEqual(similarNames('Ra', list), []);
});
