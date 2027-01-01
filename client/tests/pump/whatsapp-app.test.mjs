import test from 'node:test';
import assert from 'node:assert/strict';
import { waUrl } from '../../src/dayend.js';

// The same number and message, whichever WhatsApp the phone uses
const ANDROID = 'Mozilla/5.0 (Linux; Android 13; SM-A135F) Chrome/120', IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari', PC = 'Mozilla/5.0 (Windows NT 10.0) Chrome/120';
test('automatic: the normal wa.me link; WhatsApp Business: opens the Business app on Android and iPhone', () => {
  const text = 'नमस्कार ₹500 & more';
  assert.equal(waUrl('919876543210', text, { app: 'auto', ua: ANDROID }), 'https://wa.me/919876543210?text=' + encodeURIComponent(text));
  const b = waUrl('919876543210', text, { app: 'business', ua: ANDROID });
  assert.match(b, /^intent:\/\/send\/\?phone=919876543210&text=/); assert.match(b, /package=com\.whatsapp\.w4b;/); assert.ok(b.includes(encodeURIComponent(text)));
  assert.match(b, /S\.browser_fallback_url=https%3A%2F%2Fwa\.me%2F919876543210/);             // if the app is missing it falls back to the normal link
  assert.match(waUrl('919876543210', text, { app: 'personal', ua: ANDROID }), /package=com\.whatsapp;/);
  assert.match(waUrl('919876543210', text, { app: 'business', ua: IPHONE }), /^whatsapp-business:\/\/send\?phone=919876543210&text=/);
  assert.equal(waUrl('919876543210', text, { app: 'business', ua: PC }), 'https://wa.me/919876543210?text=' + encodeURIComponent(text));   // a computer: WhatsApp Web
  assert.equal(waUrl('919876543210', '', { app: 'auto', ua: ANDROID }), 'https://wa.me/919876543210');
  assert.equal(waUrl('', 'hello', { app: 'business', ua: ANDROID }).includes('phone='), false);
});
