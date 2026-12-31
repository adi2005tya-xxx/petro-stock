import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSettings, placeLine, leftLogo } from '../../shared/brand.js';

// The top band takes the pump's name, place and logo from its own settings
test('the place line is village, taluka, district; empty parts are left out; nothing = no line', () => {
  assert.equal(placeLine(mergeSettings({ village: 'Karanje', taluka: 'Satara', district: 'Satara' })), 'Karanje, Satara, Satara');
  assert.equal(placeLine(mergeSettings({ taluka: ' Satara ', district: 'Satara' })), 'Satara, Satara');
  assert.equal(placeLine(mergeSettings({})), '');
  assert.equal(placeLine(mergeSettings(null)), '');
});
test('place parts are kept short and logos may be PNG or SVG pictures', () => {
  assert.equal(mergeSettings({ village: 'x'.repeat(100) }).village.length, 40);
  const svg = 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', png = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal(leftLogo(mergeSettings({ logo_left: svg })), svg);
  assert.equal(leftLogo(mergeSettings({ logo_left: png })), png);
  assert.notEqual(leftLogo(mergeSettings({ logo_left: 'data:text/html;base64,AAAA' })), 'data:text/html;base64,AAAA');
});
