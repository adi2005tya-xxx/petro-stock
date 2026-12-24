import test from 'node:test';
import assert from 'node:assert/strict';
import { translit, noteNames, swapNames } from '../../src/translit.js';

test('English names are shown in Devanagari; known names and words are spelled properly', () => {
  assert.equal(translit('Ramesh Patil'), 'रमेश पाटील'); assert.equal(translit('Raju Traders'), 'राजू ट्रेडर्स'); assert.equal(translit('रमेश'), 'रमेश');
});
test('names received from the server are swapped inside longer texts; other words stay', () => {
  noteNames({ customers: [{ name: 'Anil Kumar' }, { name: 'Mahesh Transport' }] });
  assert.equal(swapNames('Credit to Anil Kumar today'), 'Credit to अनिल कुमार today');
  assert.equal(swapNames('₹500 · Mahesh Transport'), '₹500 · महेश ट्रान्सपोर्ट');
});
