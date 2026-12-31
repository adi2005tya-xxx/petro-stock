import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// Owner settings that feed the lock screen: holidays (Banks closed), the tank low level, and the reminder's "Show on lock screen"
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'lock-settings';
const rates = (await import('../../api/rates.js')).default, shifts = (await import('../../api/shifts.js')).default;
const { sign } = await import('../../api/_lib/auth.js'); const { init } = await import('../../api/_lib/db.js'); const { bankClosed } = await import('../../api/_lib/lockinfo.js');
await init();
const call = (h) => async (role, method, body, q = {}) => { let out; await h({ method, headers: { authorization: 'Bearer ' + sign(role, { name: role }) }, query: q, body }, { status(c) { this.code = c; return this; }, json(b) { out = { s: this.code || 200, d: b }; } }); return out; };
const R = call(rates), S = call(shifts);

test('holidays: add, edit, delete, owner only; Sundays and the 2nd and 4th Saturdays are bank closed by themselves', async () => {
  assert.equal((await R('ledger', 'POST', { action: 'holiday_save', date: '2027-01-26', name: 'Republic Day', banks_closed: true })).s, 403);
  const a = await R('owner', 'POST', { action: 'holiday_save', date: '2027-01-26', name: 'Republic Day', banks_closed: true });
  assert.equal(a.d.holidays.length, 1); assert.equal(a.d.holidays[0].banks_closed, true);
  const id = a.d.holidays[0].id;
  const e = await R('owner', 'POST', { action: 'holiday_save', id, date: '2027-01-26', name: 'Republic Day (office open)', banks_closed: false });
  assert.equal(e.d.holidays[0].banks_closed, false); assert.match(e.d.holidays[0].name, /office open/);
  assert.equal((await R('owner', 'POST', { action: 'holiday_save', date: 'bad', name: 'x' })).s, 400);
  assert.equal((await R('owner', 'POST', { action: 'holiday_delete', id })).d.holidays.length, 0);
  assert.equal(bankClosed('2027-01-03'), true);            // Sunday
  assert.equal(bankClosed('2027-01-09'), true);            // 2nd Saturday
  assert.equal(bankClosed('2027-01-02'), false);           // 1st Saturday
  assert.equal(bankClosed('2027-01-23'), true);            // 4th Saturday
  assert.equal(bankClosed('2027-01-04'), false);
  assert.equal(bankClosed('2027-01-05', [{ date: '2027-01-05', banks_closed: true }]), true);       // a holiday the owner ticked
});
test('the low level of a tank: 1 to 90 percent, owner only', async () => {
  const t = await R('owner', 'GET', null, { tanklow: '1' }); assert.equal(t.s, 200); assert.equal(t.d.tanks[0].pct, 15);
  assert.equal((await R('owner', 'POST', { action: 'tank_low', tank_id: 'T1', pct: 25 })).d.tanks.find((x) => x.id === 'T1').pct, 25);
  assert.equal((await R('owner', 'POST', { action: 'tank_low', tank_id: 'T1', pct: 0 })).s, 400);
  assert.equal((await R('owner', 'POST', { action: 'tank_low', tank_id: 'T1', pct: 95 })).s, 400);
  assert.equal((await R('ledger', 'POST', { action: 'tank_low', tank_id: 'T1', pct: 30 })).s, 403);
});
test('a reminder is private on the lock screen unless "Show on lock screen" is ticked', async () => {
  const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const a = await S('owner', 'POST', { action: 'rem_save', title: 'Pay the tanker', due_date: day });
  assert.equal(a.d.reminders[0].lock_show, false);
  const b = await S('owner', 'POST', { action: 'rem_save', title: 'Renew licence', due_date: day, lock_show: true });
  assert.equal(b.d.reminders.find((r) => r.title === 'Renew licence').lock_show, true);
});
