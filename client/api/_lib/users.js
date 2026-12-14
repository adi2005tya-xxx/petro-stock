import crypto from 'crypto';

// Passwords are stored only as salted scrypt hashes.
export const hashPw = (pw) => { const salt = crypto.randomBytes(16).toString('hex'); return salt + ':' + crypto.scryptSync(String(pw), salt, 32).toString('hex'); };
export function checkPw(pw, stored) {
  const [salt, h] = String(stored || '').split(':'); if (!salt || !h) return false;
  const a = crypto.scryptSync(String(pw), salt, 32), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const AL = 'abcdefghjkmnpqrstuvwxyz23456789';                      // no look-alike letters (i, l, o, 0, 1)
// workers get a 6-digit PIN (easy to type at the pump), owners and managers an 8-character password
export const genPassword = (kind) => (kind === 'worker' ? String(crypto.randomInt(100000, 1000000)) : Array.from({ length: 8 }, () => AL[crypto.randomInt(AL.length)]).join(''));
export const cleanUsername = (u) => String(u || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 30);
export const slug = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20);

// Roles of the people in a pump, and the app role each one gets when they sign in
export const KINDS = ['owner', 'manager', 'worker'];
export const APP_ROLE = { owner: 'ledger', manager: 'ledger', worker: 'sales' };
export const FUEL_CHOICES = ['Petrol', 'Diesel', 'Premium'];
