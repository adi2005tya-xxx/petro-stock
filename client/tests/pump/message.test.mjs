import test from 'node:test';
import assert from 'node:assert/strict';
import { message, waNumber } from '../../src/dayend.js';

const e = (o) => ({ kind: 'debt', fuel: 'Petrol', litres: 5.6, amount: 2000, created_at: '2026-12-21T13:15:00Z', ...o });   // 6:45 pm IST

test('the WhatsApp statement is in Marathi and English, with the date and every amount in bold', () => {
  const m = message({ name: 'Ramesh', entries: [e()], balance: 1200, debt: 2000, paid: 0 }, 'Shree Petroleum KSK');
  assert.match(m, /^नमस्कार,/);
  assert.match(m, /दिनांक \*21 डिसेंबर 2026\*, 6:45 pm रोजी आपण \*₹2,000\* चे पेट्रोल \(5\.6 लिटर\) उधारीवर घेतले आहे\./);
  assert.match(m, /आपली एकूण बाकी रक्कम \*₹1,200\* आहे\./);
  assert.match(m, /धन्यवाद\.\nShree Petroleum KSK\nआपला दिवस शुभ जावो\./);
  assert.match(m, /Hello,\nOn \*21 Dec 2026\* 6:45 pm you took petrol worth \*Rs\. 2,000\* \(5\.6 L\)\./i);
  assert.match(m, /Your total balance is \*Rs\. 1,200\*\./);
  assert.match(m, /Thank you\.\nShree Petroleum KSK\nHave a great day\./);
  assert.ok(m.indexOf('नमस्कार') < m.indexOf('Hello'));                      // Marathi first
});
test('payments, an advance and a settled account read correctly; several entries are listed', () => {
  const pay = e({ kind: 'payment', fuel: null, litres: null, amount: 500, method: 'cash' });
  const m = message({ name: 'A', entries: [e(), pay], balance: -300 }, 'KSK');
  assert.match(m, /आपण \*₹500\* जमा केले आहेत/); assert.match(m, /we received your payment of \*Rs\. 500\*/);
  assert.match(m, /आपले \*₹300\* आगाऊ जमा आहेत\./); assert.match(m, /advance of \*Rs\. 300\*/);
  assert.match(message({ name: 'A', entries: [e()], balance: 0 }, 'KSK'), /कोणतीही रक्कम बाकी नाही/);
  assert.equal(waNumber('98765 43210'), '919876543210');
});
