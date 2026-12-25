import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMeter } from '../../src/close/resolve.js';

// The tag set up on the machine screen ("2N") says which meter a scanned reading belongs to
const meters = [{ nozzle_id: 1, opening: 1000 }, { nozzle_id: 2, opening: 1010 }, { nozzle_id: 3, opening: 5000 }];
test('a tag set up for a meter picks it even when the readings are close together', () => {
  const tags = { 1: '2N', 2: '4N', 3: '1' };
  assert.equal(resolveMeter({ meters, reading: '1020', label: '4N', tags }), 2);
  assert.equal(resolveMeter({ meters, reading: '1020', label: '2', tags }), 1);        // "2" and "2N" are the same tag
  assert.equal(resolveMeter({ meters, reading: '5040', label: '1N', tags }), 3);
});
test('without a tag it still goes by the readings; two machines sharing a tag are told apart by the reading', () => {
  assert.equal(resolveMeter({ meters, reading: '5040', tags: {} }), 3);
  assert.equal(resolveMeter({ meters, reading: '1020', label: '1N', tags: { 1: '1N', 2: '1N', 3: 'A1' } }), null);
  assert.equal(resolveMeter({ meters, reading: '1005', label: '1N', tags: { 1: '1N', 2: '1N', 3: 'A1' } }), 1);
});
