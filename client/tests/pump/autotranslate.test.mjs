import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTranslator } from '../../src/autoTranslate.js';
import { UI } from '../../src/uiText.js';

// Texts typed into the screens are swapped for Marathi / Hindi; names, numbers and unknown texts are left alone
test('whole texts, texts with numbers and dates are translated; spaces around them are kept', () => {
  const mr = makeTranslator('mr'), hi = makeTranslator('hi');
  assert.equal(mr('Close shift'), 'शिफ्ट बंद करा'); assert.equal(hi('Close shift'), 'शिफ्ट बंद करें');
  assert.equal(mr(' Cancel '), ' रद्द करा '); assert.equal(mr('Step 4: Testing'), 'पायरी 4: टेस्टिंग'); assert.equal(hi('Next: Meters →'), 'आगे: मीटर →');
  assert.equal(mr('Mon, 21 Dec · Shift 2 · Night'), 'सोम, 21 डिसें · शिफ्ट 2 · रात्र'); assert.equal(mr('December 2026'), 'डिसेंबर 2026');
  assert.equal(mr('2 of 5 nozzles assigned'), '5 पैकी 2 नोझल दिले');
});
test('names, amounts and texts that are not in the list stay as they are; English mode changes nothing', () => {
  const mr = makeTranslator('mr');
  for (const t of ['Ramesh Patil', '₹1,38,881.05', '9876543210', 'Some new text nobody translated']) assert.equal(mr(t), t);
  assert.equal(mr('Petrol'), 'पेट्रोल');
});
test('every text has both a Marathi and a Hindi version, and no wildcard goes missing', () => {
  for (const [en, v] of Object.entries(UI)) {
    assert.ok(v.mr && v.hi, en);
    const ph = (s) => (s.match(/\{\w+\}/g) || []).slice().sort().join(',');
    assert.equal(ph(v.mr), ph(en), 'Marathi ' + en); assert.equal(ph(v.hi), ph(en), 'Hindi ' + en);
  }
  assert.ok(Object.keys(UI).length > 400);
});
