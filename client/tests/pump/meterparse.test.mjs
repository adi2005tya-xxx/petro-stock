import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReadings, PROMPT } from '../../api/_lib/meterparse.js';

// The reader can answer with several counters (a display with one line per nozzle) or with one
test('a two-line display gives both counters with their nozzle tags and without leading zeros', () => {
  const r = parseReadings('{"readings":[{"reading":"0000557355.760","label":"2N"},{"reading":"0000026043.850","label":"4n"}]}');
  assert.deepEqual(r, [{ reading: '557355.760', label: '2N' }, { reading: '26043.850', label: '4N' }]);
});
test('a one-counter display ("NOZZLE A1 Cu.Vl") and the older single answer still work', () => {
  assert.deepEqual(parseReadings('{"readings":[{"reading":"990705.962","label":"NOZZLE A1"}]}'), [{ reading: '990705.962', label: 'A1' }]);
  assert.deepEqual(parseReadings('{"reading":"317,635.470","label":null}'), [{ reading: '317635.470', label: null }]);
});
test('nothing readable, junk, repeated or invalid numbers give no readings; at most six', () => {
  assert.deepEqual(parseReadings('{"readings":[]}'), []); assert.deepEqual(parseReadings('sorry'), []);
  assert.deepEqual(parseReadings('```json {"readings":[{"reading":"12.500","label":"1N"},{"reading":"12.500","label":"1N"},{"reading":"abc","label":null}]} ```'), [{ reading: '12.500', label: '1N' }]);
  assert.equal(parseReadings(JSON.stringify({ readings: Array.from({ length: 9 }, (_, i) => ({ reading: String(100 + i) + '.000', label: null })) })).length, 6);
  assert.match(PROMPT, /2N0000557355\.760/);
});
