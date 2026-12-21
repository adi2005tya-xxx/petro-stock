import test from 'node:test';
import assert from 'node:assert/strict';
import { message, waNumber } from '../../src/dayend.js';

const e = (o) => ({ kind: 'debt', fuel: 'Petrol', litres: 5.6, amount: 2000, created_at: '2026-12-21T13:15:00Z', ...o });   // 6:45 pm IST

test('the WhatsApp statement is in Marathi and English, with the date and every amount in bold', () => {
  const m = message({ name: 'Ramesh', entries: [e()], balance: 1200, debt: 2000, paid: 0 }, 'Shree Petroleum KSK');
  assert.match(m, /^Namaskar,/);
  assert.match(m, /aaj dinank \*21 Dec 2026\* 6:45 pm apan \*Rs\. 2,000\* ch petrol \(5\.6 L\) ghetla ahe\./i);
  assert.match(m, /ekun baki apli \*Rs\. 1,200\* ahe\./);
  assert.match(m, /Dhanyawad\.\nShree Petroleum KSK\nAple diwas shubh jau\./);
  assert.match(m, /Hello,\nOn \*21 Dec 2026\* 6:45 pm you took petrol worth \*Rs\. 2,000\* \(5\.6 L\)\./i);
  assert.match(m, /Your total balance is \*Rs\. 1,200\*\./);
  assert.match(m, /Thank you\.\nShree Petroleum KSK\nHave a great day\./);
  assert.ok(m.indexOf('Namaskar') < m.indexOf('Hello'));                      // Marathi first
});
test('payments, an advance and a settled account read correctly; several entries are listed', () => {
  const pay = e({ kind: 'payment', fuel: null, litres: null, amount: 500, method: 'cash' });
  const m = message({ name: 'A', entries: [e(), pay], balance: -300 }, 'KSK');
  assert.match(m, /apan \*Rs\. 500\* bharle ahet/); assert.match(m, /we received your payment of \*Rs\. 500\*/);
  assert.match(m, /apli \*Rs\. 300\* advance jama ahe\./); assert.match(m, /advance of \*Rs\. 300\*/);
  assert.match(message({ name: 'A', entries: [e()], balance: 0 }, 'KSK'), /kahi baki nahi/);
  assert.equal(waNumber('98765 43210'), '919876543210');
});
