import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Audit fixes: translated button text, Settings help lines that wrap, and a 44 px tap area for the small "Open" links
const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('"Add cash count" has a Marathi and a Hindi text', () => {
  const t = read('src/uiText.js');
  assert.match(t, /\['Add cash count', 'रोकड मोजणी जोडा', 'नकद गिनती जोड़ें'\]/);
});
test('help lines under the Settings sections wrap instead of being cut off', () => {
  const css = read('src/tokens.css');
  assert.match(css, /\.foldtitle small\{white-space:normal;overflow:visible/);
});
test('the small Daily Sales "Open" links get an invisible 44 px tap area', () => {
  const css = read('src/tokens.css');
  assert.match(css, /\.dsrdatebtn::after\{content:"";position:absolute;inset:-10px -8px\}/);
});
