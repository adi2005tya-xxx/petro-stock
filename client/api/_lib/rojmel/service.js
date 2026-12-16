import crypto from 'crypto';
import { postEntry, lineView, toPaise, fromPaise, balanceOf, dayCloseDiff, countDenoms, isDate, RojmelError, TYPES, DEBIT_NATURE } from '../../../shared/rojmelEngine.js';
import { similarNames } from '../../../shared/rojmelNames.js';
import { hashPw, checkPw } from '../users.js';

export class HttpError extends Error { constructor(status, msg, code) { super(msg); this.status = status; this.code = code || 'error'; } }
export const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const clean = (t, n = 120) => String(t ?? '').trim().slice(0, n) || null;
const P = (s) => (s == null ? 0 : toPaise(String(s)));
export const ROLES = ['owner', 'manager', 'staff', 'ca'];

// ---------- seed data
const GROUPS = [
  ['Sundry Debtors', 'asset'], ['Sundry Creditors', 'liability'], ['Cash-in-Hand', 'asset'], ['Bank Accounts', 'asset'], ['Sales Accounts', 'income'],
  ['Purchase Accounts', 'expense'], ['Indirect Expenses', 'expense'], ['Indirect Incomes', 'income'], ['Loans and Advances (Asset)', 'asset'], ['Loans (Liability)', 'liability'], ['Capital Account', 'capital'],
];
const GROUP_OF = { cash: 'Cash-in-Hand', bank: 'Bank Accounts', customer: 'Sundry Debtors', supplier: 'Sundry Creditors', staff: 'Loans and Advances (Asset)', expense: 'Indirect Expenses', income: 'Indirect Incomes', owner: 'Capital Account', loan: 'Loans (Liability)' };
const HEADS = {
  kirana: ['Rent', 'Electricity', 'Salary', 'Transport', 'Packing', 'Tea and snacks', 'Miscellaneous'],
  medical: ['Rent', 'Electricity', 'Salary', 'Transport', 'Licence and fees', 'Miscellaneous'],
  hardware: ['Rent', 'Electricity', 'Salary', 'Transport', 'Loading and unloading', 'Miscellaneous'],
  petrol_pump: ['Salary', 'Electricity', 'Rent', 'Maintenance', 'Miscellaneous'],
  transport: ['Diesel', 'Driver salary', 'Toll', 'Repairs', 'Insurance', 'Miscellaneous'],
  restaurant: ['Rent', 'Electricity', 'Salary', 'Gas', 'Vegetables and raw material', 'Miscellaneous'],
  other: ['Rent', 'Electricity', 'Salary', 'Transport', 'Miscellaneous'],
};
const QUICK = {
  default: ['sale', 'credit_sale', 'collect', 'expense', 'bank_deposit', 'supplier_pay', 'drawings'],
  petrol_pump: ['sale', 'collect', 'expense', 'bank_deposit', 'supplier_pay', 'drawings', 'staff_advance'],
  transport: ['sale', 'collect', 'expense', 'bank_deposit', 'supplier_pay', 'staff_advance', 'drawings'],
  restaurant: ['sale', 'expense', 'bank_deposit', 'supplier_pay', 'staff_advance', 'drawings', 'credit_purchase'],
};
export const BUSINESS_TYPES = Object.keys(HEADS);
export const quickFor = (type) => (QUICK[type] || QUICK.default).map((t) => ({ id: t, type: t }));

// a small photo of a party, kept as a data URL (the phone shrinks it first)
export const cleanPhoto = (v) => (typeof v === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(v) && v.length <= 60000 ? v : null);

export async function addAccount(q, biz, a) {
  const g = (await q('SELECT id FROM rj_account_groups WHERE business_id=$1 AND name=$2', [biz, GROUP_OF[a.kind]])).rows[0];
  const r = await q(`INSERT INTO rj_accounts (business_id, name, kind, group_id, system_key, opening_balance, opening_date, phone, credit_limit, account_no, ifsc, branch, photo_url, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
    [biz, a.name, a.kind, g.id, a.system_key || null, a.opening || '0', a.opening_date || null, clean(a.phone, 20), a.credit_limit || null, clean(a.account_no, 30), clean(a.ifsc, 15), clean(a.branch, 60), cleanPhoto(a.photo_url), clean(a.note, 300)]);
  return r.rows[0].id;
}

export async function seedBusiness(q, biz, { type, start_date, cash, banks = [], parties = [] }) {
  for (const [name, nature] of GROUPS) await q('INSERT INTO rj_account_groups (business_id, name, nature, tally_name) VALUES ($1,$2,$3,$2)', [biz, name, nature]);
  const od = start_date;
  await addAccount(q, biz, { name: 'Cash', kind: 'cash', system_key: 'cash', opening: cash || '0', opening_date: od });
  await addAccount(q, biz, { name: 'Sales', kind: 'income', system_key: 'sales' });
  await addAccount(q, biz, { name: 'Purchases', kind: 'expense', system_key: 'purchases' });
  await addAccount(q, biz, { name: 'Capital', kind: 'owner', system_key: 'capital' });
  await addAccount(q, biz, { name: 'Drawings', kind: 'owner', system_key: 'drawings' });
  await addAccount(q, biz, { name: 'Cash short', kind: 'expense', system_key: 'cash_short' });
  await addAccount(q, biz, { name: 'Cash excess', kind: 'income', system_key: 'cash_excess' });
  for (const h of HEADS[type] || HEADS.other) await addAccount(q, biz, { name: h, kind: 'expense' });
  for (const b of banks) await addAccount(q, biz, { name: b.name, kind: 'bank', opening: b.balance || '0', opening_date: od, account_no: b.account_no, ifsc: b.ifsc, branch: b.branch });
  for (const p of parties) await addAccount(q, biz, { name: p.name, kind: p.kind === 'supplier' ? 'supplier' : 'customer', opening: p.balance || '0', opening_date: od, phone: p.phone });
}

// ---------- context for the posting engine
export async function loadCtx(q, biz) {
  const rows = (await q(`SELECT a.id, a.name, a.kind, a.system_key, a.is_active, g.nature FROM rj_accounts a JOIN rj_account_groups g ON g.id=a.group_id WHERE a.business_id=$1`, [biz])).rows;
  const accounts = Object.fromEntries(rows.map((a) => [a.id, a]));
  const key = (k) => rows.find((a) => a.system_key === k)?.id;
  const banks = rows.filter((a) => a.kind === 'bank' && a.is_active);
  return { accounts, cashId: key('cash'), salesId: key('sales'), purchasesId: key('purchases'), capitalId: key('capital'), drawingsId: key('drawings'), cashShortId: key('cash_short'), cashExcessId: key('cash_excess'), defaultBankId: banks[0]?.id || null };
}
export const getBusiness = async (q, biz) => (await q('SELECT id, name, type, language, to_char(financial_year_start,\'YYYY-MM-DD\') AS financial_year_start, gst_enabled, approval_limit::text AS approval_limit, day_close_reminder_time, settings FROM rj_businesses WHERE id=$1', [biz])).rows[0];

export async function audit(q, biz, user, action, voucher, before, after, reason) {
  await q('INSERT INTO rj_audit_log (business_id, user_id, action, voucher_id, before, after, reason) VALUES ($1,$2,$3,$4,$5,$6,$7)', [biz, user, action, voucher || null, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, reason || null]);
}

// ---------- locks
export async function dayState(q, biz, date) {
  const r = (await q(`SELECT expected_cash::text AS expected_cash, counted_cash::text AS counted_cash, difference::text AS difference, reason, denominations, counted_by, to_char(counted_at,'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS counted_at,
      adjust_voucher, locked_by, to_char(locked_at,'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS locked_at, reopened_by, reopen_reason FROM rj_day_close WHERE business_id=$1 AND date=$2`, [biz, date])).rows[0] || null;
  const pl = (await q('SELECT 1 FROM rj_period_lock WHERE business_id=$1 AND period_end_date >= $2', [biz, date])).rows.length > 0;
  return { close: r, locked: !!(r && r.locked_at) || pl, periodLocked: pl, dayLocked: !!(r && r.locked_at) };
}
async function assertOpen(q, biz, date, actor, { internal = false } = {}) {
  const s = await dayState(q, biz, date);
  if (s.periodLocked) throw new HttpError(409, 'This period has been locked by the CA.', 'locked');
  if (s.dayLocked) throw new HttpError(409, 'This day is locked. The owner has to reopen it first.', 'locked');
  // counted but not locked yet: only the owner may still add or reverse entries
  if (!internal && s.close?.counted_by && actor && actor.role !== 'owner') throw new HttpError(409, 'The cash for this day has been counted. Only the owner can add or change entries now.', 'counted');
}
async function booksStart(q, biz) { const r = (await q(`SELECT to_char(MIN(opening_date),'YYYY-MM-DD') AS d FROM rj_accounts WHERE business_id=$1 AND kind='cash'`, [biz])).rows[0]; return r?.d || null; }

// ---------- posting
export async function postVoucher(q, biz, actor, input, { internal = false } = {}) {
  const def = TYPES[input.type];
  if (!def) throw new HttpError(400, 'Unknown entry type');
  if ((def.system && !internal)) throw new HttpError(400, 'This entry is made by the day close only');
  if (def.ca && actor.role !== 'ca') throw new HttpError(403, 'Only the CA can post journal entries');
  if (!internal && actor.role === 'ca' && !def.ca) throw new HttpError(403, 'The CA cannot add daily entries');
  const id = input.id || crypto.randomUUID();
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, 'Invalid entry id');
  const have = await q('SELECT 1 FROM rj_vouchers WHERE id=$1', [id]);
  if (have.rows.length) return { id, status: 'dup' };                 // the same entry sent twice (offline sync): nothing happens
  const ctx = await loadCtx(q, biz);
  let out;
  try { out = postEntry({ ...input, id }, ctx); } catch (e) { if (e instanceof RojmelError) throw new HttpError(400, e.message); throw e; }
  const v = out.voucher;
  const start = await booksStart(q, biz);
  if (start && v.date < start) throw new HttpError(400, 'This date is before your books start (' + start + ')');
  if (!internal && v.date > todayIST() && actor.role !== 'owner') throw new HttpError(400, 'Future dates are not allowed');
  await assertOpen(q, biz, v.date, actor, { internal });
  await q(`INSERT INTO rj_vouchers (id, business_id, date, kind, type, narration, mode, source, source_ref, bill_no, bill_date, photo_url, created_by, is_ca_entry)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [id, biz, v.date, v.kind, input.type, v.narration, v.mode, v.source, v.source_ref, v.bill_no, v.bill_date, v.photo_url, actor.user_id, v.is_ca_entry]);
  const vals = [], ph = [];
  out.entries.forEach((e, i) => { ph.push(`($${i * 4 + 1},$${i * 4 + 2},$${i * 4 + 3},$${i * 4 + 4})`); vals.push(id, e.account_id, e.debit, e.credit); });
  await q(`INSERT INTO rj_entries (voucher_id, account_id, debit, credit, business_id) SELECT x.v::uuid, x.a::int, x.d::numeric, x.c::numeric, ${Number(biz)} FROM (VALUES ${out.entries.map((e, i) => `($${i * 4 + 1}::text,$${i * 4 + 2}::text,$${i * 4 + 3}::text,$${i * 4 + 4}::text)`).join(',')}) AS x(v,a,d,c)`, vals);
  // above the approval limit: posted straight away (the books stay right) but flagged until a manager or the owner approves it
  const biz_ = await getBusiness(q, biz);
  const amount = Math.max(...out.entries.map((e) => P(e.debit)));
  const limit = biz_.approval_limit ? P(biz_.approval_limit) : 0;
  let pending = false;
  if (!internal && limit > 0 && amount > limit && (actor.role === 'staff' || actor.role === 'manager')) { pending = true; await q(`INSERT INTO rj_approvals (voucher_id, business_id, status) VALUES ($1,$2,'pending')`, [id, biz]); }
  await audit(q, biz, actor.user_id, 'create', id, null, { type: input.type, date: v.date, amount: fromPaise(amount) });
  return { id, status: 'ok', pending };
}

export async function reverseVoucher(q, biz, actor, voucherId, reason, { rejection = false, internal = false } = {}) {
  if (!reason && !rejection) throw new HttpError(400, 'Give a reason for the reversal');
  const v = (await q(`SELECT id, to_char(date,'YYYY-MM-DD') AS date, kind, type, narration, mode, reversed_of FROM rj_vouchers WHERE id=$1 AND business_id=$2`, [voucherId, biz])).rows[0];
  if (!v) throw new HttpError(404, 'Entry not found');
  if (v.reversed_of) throw new HttpError(400, 'A reversal cannot be reversed. Enter the entry again instead.');
  if ((await q('SELECT 1 FROM rj_vouchers WHERE reversed_of=$1', [voucherId])).rows.length) throw new HttpError(409, 'This entry is already reversed', 'reversed');
  await assertOpen(q, biz, v.date, actor, { internal: rejection || internal });
  const ents = (await q('SELECT account_id, debit::text AS debit, credit::text AS credit FROM rj_entries WHERE voucher_id=$1', [voucherId])).rows;
  const rid = crypto.randomUUID();
  await q(`INSERT INTO rj_vouchers (id, business_id, date, kind, type, narration, mode, source, created_by, reversed_of, reversal_reason) VALUES ($1,$2,$3,$4,'reversal',$5,$6,'manual',$7,$8,$9)`,
    [rid, biz, v.date, v.kind, 'Reversal: ' + (v.narration || v.type || ''), v.mode, actor.user_id, voucherId, clean(reason, 200) || 'Rejected']);
  await q(`INSERT INTO rj_entries (voucher_id, account_id, debit, credit, business_id) SELECT x.v::uuid, x.a::int, x.d::numeric, x.c::numeric, ${Number(biz)} FROM (VALUES ${ents.map((e, i) => `($${i * 4 + 1}::text,$${i * 4 + 2}::text,$${i * 4 + 3}::text,$${i * 4 + 4}::text)`).join(',')}) AS x(v,a,d,c)`,
    ents.flatMap((e) => [rid, e.account_id, e.credit, e.debit]));
  await audit(q, biz, actor.user_id, rejection ? 'reject' : 'reverse', voucherId, { date: v.date }, { reversal: rid }, reason);
  return { id: rid };
}

// A real delete (the owner asked for delete, not reverse). It needs the PIN, is refused on a locked day, and leaves a full snapshot in the audit log.
// `undo` = the person who just entered it taking it back within 90 seconds: no PIN.
export async function deleteVoucher(q, biz, actor, id, { pin, undo = false, reason } = {}) {
  const v = (await q(`SELECT id, to_char(date,'YYYY-MM-DD') AS date, kind, type, mode, narration, reversed_of, created_by, created_at > now() - interval '90 seconds' AS fresh FROM rj_vouchers WHERE id=$1 AND business_id=$2`, [id, biz])).rows[0];
  if (!v) throw new HttpError(404, 'Entry not found');
  if (v.reversed_of) throw new HttpError(400, 'This is a reversal. Delete the original entry instead.');
  if (['cash_short', 'cash_excess'].includes(v.type) || (await q('SELECT 1 FROM rj_day_close WHERE adjust_voucher=$1', [id])).rows.length) throw new HttpError(400, 'This entry was made by the day close. Count the cash again to change it.');
  if (undo) { if (!(v.created_by === actor.user_id && v.fresh)) throw new HttpError(403, 'Only the person who entered it can take it back, and only just after', 'forbidden'); }
  else {
    if (actor.role !== 'owner' && actor.role !== 'manager') throw new HttpError(403, 'Ask the manager or owner to delete this entry', 'forbidden');
    const biz_ = await getBusiness(q, biz); const hash = biz_.settings.delete_pin;
    if (!hash) throw new HttpError(409, actor.role === 'owner' ? 'Set a delete PIN first' : 'The owner has not set a delete PIN yet', 'no_pin');
    if (!/^\d{4,6}$/.test(String(pin || '')) || !checkPw(String(pin), hash)) throw new HttpError(403, 'Wrong PIN', 'pin');
  }
  await assertOpen(q, biz, v.date, actor, {});
  const snap = (await q(`SELECT a.name, a.kind, e.debit::text AS debit, e.credit::text AS credit FROM rj_entries e JOIN rj_accounts a ON a.id=e.account_id WHERE e.voucher_id=$1 ORDER BY e.id`, [id])).rows;
  const rev = (await q('SELECT id FROM rj_vouchers WHERE reversed_of=$1', [id])).rows.map((r) => r.id);
  await q("SELECT set_config('app.allow_delete', '1', true)");
  for (const rid of [...rev, id]) {
    await q('DELETE FROM rj_approvals WHERE voucher_id=$1', [rid]);
    await q('DELETE FROM rj_entries WHERE voucher_id=$1', [rid]);
    await q('DELETE FROM rj_comments WHERE voucher_id=$1', [rid]);
    await q('DELETE FROM rj_vouchers WHERE id=$1', [rid]);
  }
  await q("SELECT set_config('app.allow_delete', '', true)");
  await audit(q, biz, actor.user_id, undo ? 'undo_delete' : 'delete', id, { date: v.date, type: v.type, mode: v.mode, note: v.narration, entries: snap, reversals_removed: rev.length }, null, reason);
  return { ok: true };
}
export async function setDeletePin(q, biz, actor, { pin, current }) {
  if (!/^\d{4,6}$/.test(String(pin || ''))) throw new HttpError(400, 'The PIN is 4 to 6 digits');
  const cur = await getBusiness(q, biz);
  if (cur.settings.delete_pin && !checkPw(String(current || ''), cur.settings.delete_pin)) throw new HttpError(403, 'The current PIN is wrong', 'pin');
  await q('UPDATE rj_businesses SET settings=$2 WHERE id=$1', [biz, JSON.stringify({ ...cur.settings, delete_pin: hashPw(String(pin)) })]);
  await audit(q, biz, actor.user_id, 'delete_pin_set', null, null, null);
}

// ---------- reading
export async function cashBefore(q, biz, date) {
  const r = (await q(`SELECT COALESCE((SELECT SUM(a.opening_balance) FROM rj_accounts a WHERE a.business_id=$1 AND a.kind='cash' AND a.opening_date <= $2::date),0)::text AS o,
      COALESCE((SELECT SUM(e.debit - e.credit) FROM rj_entries e JOIN rj_vouchers v ON v.id=e.voucher_id JOIN rj_accounts a ON a.id=e.account_id WHERE e.business_id=$1 AND a.kind='cash' AND v.date < $2::date),0)::text AS m`, [biz, date])).rows[0];
  return P(r.o) + P(r.m);
}
export async function bankBefore(q, biz, date) {
  const r = (await q(`SELECT COALESCE((SELECT SUM(a.opening_balance) FROM rj_accounts a WHERE a.business_id=$1 AND a.kind='bank' AND a.opening_date <= $2::date),0)::text AS o,
      COALESCE((SELECT SUM(e.debit - e.credit) FROM rj_entries e JOIN rj_vouchers v ON v.id=e.voucher_id JOIN rj_accounts a ON a.id=e.account_id WHERE e.business_id=$1 AND a.kind='bank' AND v.date < $2::date),0)::text AS m`, [biz, date])).rows[0];
  return P(r.o) + P(r.m);
}

export async function dayView(q, biz, date, ctx) {
  const rows = (await q(`SELECT v.id, v.kind, v.type, v.mode, v.narration, v.bill_no, v.photo_url IS NOT NULL AS has_photo, v.reversed_of, v.reversal_reason, v.created_at, v.created_by, u.name AS by, ap.status AS approval,
      (SELECT r.id FROM rj_vouchers r WHERE r.reversed_of = v.id) AS reversed_by,
      json_agg(json_build_object('account_id', e.account_id, 'debit', e.debit::text, 'credit', e.credit::text) ORDER BY e.id) AS entries
    FROM rj_vouchers v JOIN rj_entries e ON e.voucher_id = v.id LEFT JOIN rj_users u ON u.id = v.created_by LEFT JOIN rj_approvals ap ON ap.voucher_id = v.id
    WHERE v.business_id=$1 AND v.date=$2 GROUP BY v.id, u.name, ap.status ORDER BY v.created_at, v.id`, [biz, date])).rows;
  const lines = rows.map((r) => {
    const ents = typeof r.entries === 'string' ? JSON.parse(r.entries) : r.entries;
    const lv = lineView(ents, ctx.accounts);
    const o = lv.others.find((x) => !x.system_key);                 // the sales / purchases / capital accounts are not "who": such a line is titled by its type
    return { id: r.id, kind: r.kind, type: r.type, mode: r.mode, note: r.narration, bill_no: r.bill_no, has_photo: r.has_photo, reversal_of: r.reversed_of, reversal_reason: r.reversal_reason, reversed_by: r.reversed_by,
      side: lv.side, amount: fromPaise(lv.amount), cash: fromPaise(lv.cash), bank: fromPaise(lv.bank), party_id: o?.id || null, party: o?.name || (lv.bank ? ctx.accounts[ents.find((e) => ctx.accounts[e.account_id].kind === 'bank')?.account_id]?.name : null) || null,
      party_kind: o?.kind || null, by: r.by, created_at: r.created_at, approval: r.approval };
  });
  const open = await cashBefore(q, biz, date), openBank = await bankBefore(q, biz, date);
  const net = lines.reduce((s, l) => s + P(l.cash), 0), netBank = lines.reduce((s, l) => s + P(l.bank), 0);
  const sum = (f) => lines.filter((l) => !l.reversed_by && !l.reversal_of).filter(f).reduce((s, l) => s + Math.abs(P(l.cash)), 0);   // a reversed entry and its reversal cancel out, so neither is counted
  const totals = { cash_in: fromPaise(sum((l) => P(l.cash) > 0)), cash_out: fromPaise(sum((l) => P(l.cash) < 0)) };
  const st = await dayState(q, biz, date);
  const prev = await prevDay(q, biz, date);
  const status = st.locked ? 'locked' : st.close?.counted_by ? 'counted' : 'open';
  return { date, status, prev_date: prev.date, prev_locked: prev.locked, opening: fromPaise(open), closing: fromPaise(open + net), bank_opening: fromPaise(openBank), bank_closing: fromPaise(openBank + netBank), totals, lines, locked: st.locked, period_locked: st.periodLocked,
    close: st.close, pending: lines.filter((l) => l.approval === 'pending').length };
}

// the day before `date` that has any activity, and whether it was locked (a first day, with nothing before it, counts as locked)
export async function prevDay(q, biz, date) {
  const r = (await q(`SELECT to_char(m.d,'YYYY-MM-DD') AS d,
      (EXISTS (SELECT 1 FROM rj_day_close c WHERE c.business_id=$1 AND c.date=m.d AND c.locked_at IS NOT NULL) OR EXISTS (SELECT 1 FROM rj_period_lock pl WHERE pl.business_id=$1 AND pl.period_end_date >= m.d)) AS locked
    FROM (SELECT MAX(x) AS d FROM (SELECT date AS x FROM rj_vouchers WHERE business_id=$1 AND date < $2::date UNION ALL SELECT date FROM rj_day_close WHERE business_id=$1 AND date < $2::date) t) m`, [biz, date])).rows[0];
  return r?.d ? { date: r.d, locked: !!r.locked } : { date: null, locked: true };
}

// The recent list: action + party combos learned from the last 7 days, most frequent first (ties broken by name so positions stay put). Pinned items come first.
export async function suggestions(q, biz, ctx, { pins = [], allowed, today }) {
  const from = new Date(new Date(today + 'T00:00:00Z').getTime() - 6 * 86400e3).toISOString().slice(0, 10);
  const rows = (await q(`SELECT v.id, v.type, v.mode, v.created_at, json_agg(json_build_object('account_id', e.account_id, 'debit', e.debit::text, 'credit', e.credit::text) ORDER BY e.id) AS entries
    FROM rj_vouchers v JOIN rj_entries e ON e.voucher_id=v.id
    WHERE v.business_id=$1 AND v.date >= $2::date AND v.reversed_of IS NULL AND v.type NOT IN ('cash_short','cash_excess','journal','reversal')
      AND NOT EXISTS (SELECT 1 FROM rj_vouchers r WHERE r.reversed_of = v.id) GROUP BY v.id`, [biz, from])).rows;
  const map = new Map();
  for (const r of rows) {
    const ents = typeof r.entries === 'string' ? JSON.parse(r.entries) : r.entries; const lv = lineView(ents, ctx.accounts);
    const o = lv.others.find((x) => !x.system_key); const dir = r.type === 'generic' ? (lv.side === 'in' ? 'in' : 'out') : null;
    const mode = r.type === 'bank_deposit' || r.type === 'bank_withdraw' ? 'bank' : (r.mode || 'cash');
    const item = { type: r.type, party_id: o?.id || null, mode, direction: dir };
    const key = [item.type, item.party_id || '', item.mode, item.direction || ''].join('|');
    const cur = map.get(key) || { ...item, key, count: 0, last_at: '', last_amount: null };
    cur.count++; if (String(r.created_at) >= cur.last_at) { cur.last_at = String(r.created_at); cur.last_amount = fromPaise(lv.amount); }
    map.set(key, cur);
  }
  const ok = (i) => i.type === 'generic' || allowed.includes(i.type);
  const label = (i) => ({ ...i, party: i.party_id ? ctx.accounts[i.party_id]?.name : null });
  const items = [...map.values()].filter(ok).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key)).map(label);
  const pinKeys = new Set(pins.map((p) => p.key));
  const pinned = pins.filter((p) => ok(p) && (!p.party_id || ctx.accounts[p.party_id]?.is_active !== false)).map((p) => label({ ...(map.get(p.key) || { count: 0, last_amount: null }), ...p, pinned: true }));
  const rest = items.filter((i) => !pinKeys.has(i.key));
  // a business with little history still gets its preset items
  const out = [...pinned, ...rest].slice(0, 12);
  for (const t of allowed) { if (out.length >= 8) break; const key = t + '||' + (t === 'bank_deposit' || t === 'bank_withdraw' ? 'bank' : 'cash') + '|'; if (!out.some((i) => i.type === t && !i.party_id)) out.push(label({ key, type: t, party_id: null, mode: t === 'bank_deposit' || t === 'bank_withdraw' ? 'bank' : 'cash', direction: null, count: 0, last_amount: null, preset: true })); }
  return out;
}

// one row per day of a period for the register (cash only; a reversed entry and its reversal cancel out)
export async function register(q, biz, from, to) {
  const rows = (await q(`SELECT to_char(v.date,'YYYY-MM-DD') AS d, COALESCE(SUM(e.debit),0)::text AS dr, COALESCE(SUM(e.credit),0)::text AS cr
    FROM rj_entries e JOIN rj_vouchers v ON v.id=e.voucher_id JOIN rj_accounts a ON a.id=e.account_id
    WHERE e.business_id=$1 AND a.kind='cash' AND v.date BETWEEN $2::date AND $3::date AND v.reversed_of IS NULL AND NOT EXISTS (SELECT 1 FROM rj_vouchers r WHERE r.reversed_of = v.id) GROUP BY v.date`, [biz, from, to])).rows;
  const closes = (await q(`SELECT to_char(date,'YYYY-MM-DD') AS d, counted_cash::text AS counted, locked_at IS NOT NULL AS locked, counted_by IS NOT NULL AS counted_flag FROM rj_day_close WHERE business_id=$1 AND date BETWEEN $2::date AND $3::date`, [biz, from, to])).rows;
  const by = Object.fromEntries(rows.map((r) => [r.d, r])), cl = Object.fromEntries(closes.map((r) => [r.d, r]));
  let bal = await cashBefore(q, biz, from); const days = [];
  for (let t = new Date(from + 'T00:00:00Z').getTime(), end = new Date(to + 'T00:00:00Z').getTime(); t <= end; t += 86400e3) {
    const d = new Date(t).toISOString().slice(0, 10), r = by[d]; const inn = r ? P(r.dr) : 0, out = r ? P(r.cr) : 0;
    days.push({ date: d, opening: fromPaise(bal), jama: fromPaise(inn), naam: fromPaise(out), closing: fromPaise(bal + inn - out), status: cl[d]?.locked ? 'locked' : cl[d]?.counted_flag ? 'counted' : (r ? 'open' : null) });
    bal += inn - out;
  }
  return { from, to, days, opening: days[0]?.opening || '0.00', closing: days.length ? days[days.length - 1].closing : '0.00', jama: fromPaise(days.reduce((s, d) => s + P(d.jama), 0)), naam: fromPaise(days.reduce((s, d) => s + P(d.naam), 0)) };
}

// a party's khata: every entry that touched the account, with the running balance
export async function statement(q, biz, id) {
  const a = (await q(`SELECT a.id, a.name, a.kind, a.phone, a.photo_url, a.note, a.opening_balance::text AS opening, g.nature FROM rj_accounts a JOIN rj_account_groups g ON g.id=a.group_id WHERE a.id=$1 AND a.business_id=$2`, [id, biz])).rows[0];
  if (!a || ['cash', 'bank'].includes(a.kind)) throw new HttpError(404, 'Party not found');
  const rows = (await q(`SELECT v.id, to_char(v.date,'YYYY-MM-DD') AS date, v.type, v.mode, v.narration, v.reversed_of, u.name AS by, e.debit::text AS dr, e.credit::text AS cr,
      EXISTS (SELECT 1 FROM rj_vouchers r WHERE r.reversed_of = v.id) AS reversed
    FROM rj_entries e JOIN rj_vouchers v ON v.id=e.voucher_id LEFT JOIN rj_users u ON u.id=v.created_by WHERE e.account_id=$1 AND e.business_id=$2 ORDER BY v.date, v.created_at, e.id`, [id, biz])).rows;
  let bal = P(a.opening);
  const out = rows.map((r) => { bal = DEBIT_NATURE.includes(a.nature) ? bal + P(r.dr) - P(r.cr) : bal + P(r.cr) - P(r.dr); return { id: r.id, date: r.date, type: r.type, mode: r.mode, note: r.narration, by: r.by, debit: r.dr, credit: r.cr, reversed: r.reversed, reversal: !!r.reversed_of, balance: fromPaise(bal) }; });
  return { party: { id: a.id, name: a.name, kind: a.kind, phone: a.phone, photo: a.photo_url, note: a.note, opening: a.opening }, balance: fromPaise(bal), direction: bal === 0 ? 'settled' : (DEBIT_NATURE.includes(a.nature) ? (bal > 0 ? 'to_get' : 'to_give') : (bal > 0 ? 'to_give' : 'to_get')), entries: out };
}

export async function accountList(q, biz, { balances }) {
  const rows = (await q(`SELECT a.id, a.name, a.kind, a.system_key, a.phone, a.is_active, a.opening_balance::text AS opening, a.credit_limit::text AS credit_limit, a.account_no, a.ifsc, a.branch, a.photo_url, a.note, g.nature, g.name AS grp,
      COALESCE(SUM(e.debit),0)::text AS dr, COALESCE(SUM(e.credit),0)::text AS cr
    FROM rj_accounts a JOIN rj_account_groups g ON g.id=a.group_id LEFT JOIN rj_entries e ON e.account_id=a.id WHERE a.business_id=$1 GROUP BY a.id, g.nature, g.name ORDER BY lower(a.name)`, [biz])).rows;
  const usage = (await q(`SELECT e.account_id, v.type, COUNT(*)::int AS n, to_char(MAX(v.created_at),'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS last_at,
      (array_agg(GREATEST(e.debit, e.credit)::text ORDER BY v.created_at DESC))[1] AS last_amount
    FROM rj_entries e JOIN rj_vouchers v ON v.id=e.voucher_id JOIN rj_accounts a ON a.id=e.account_id
    WHERE e.business_id=$1 AND a.kind NOT IN ('cash','bank') AND v.reversed_of IS NULL AND v.type <> 'reversal' GROUP BY e.account_id, v.type`, [biz])).rows;
  const byAcc = {}; for (const u of usage) (byAcc[u.account_id] ||= []).push({ type: u.type, n: u.n, last_at: u.last_at, last_amount: u.last_amount });
  return rows.map((a) => ({ id: a.id, name: a.name, kind: a.kind, system: !!a.system_key, key: a.system_key, phone: a.phone, active: a.is_active, group: a.grp, nature: a.nature, credit_limit: a.credit_limit,
    account_no: a.account_no, ifsc: a.ifsc, branch: a.branch, photo: a.photo_url, note: a.note, opening: a.opening, ...(balances ? { balance: fromPaise(balanceOf(P(a.opening), P(a.dr), P(a.cr), a.nature)) } : {}), usage: byAcc[a.id] || [] }));
}

// ---------- day close
export async function submitClose(q, biz, actor, { date, counted, denominations, reason }) {
  if (!isDate(date)) throw new HttpError(400, 'Pick a valid date');
  const st = await dayState(q, biz, date);
  if (st.locked) throw new HttpError(409, 'This day is already locked', 'locked');
  let countedP;
  try { countedP = denominations && Object.keys(denominations).length ? countDenoms(denominations) : toPaise(counted); } catch (e) { throw new HttpError(400, e.message); }
  if (countedP < 0) throw new HttpError(400, 'Counted cash cannot be negative');
  const prev = st.close;
  const ctx = await loadCtx(q, biz);
  // a re-count first cancels the earlier short/excess entry of this day
  let prevDiff = 0;
  if (prev?.adjust_voucher) { await reverseVoucher(q, biz, actor, prev.adjust_voucher, 'Day close counted again', { internal: true }); prevDiff = P(prev.difference); }
  const closing = (await cashBefore(q, biz, date)) + await dayNet(q, biz, date);
  const expected = closing;                                                          // the adjustment (if any) was just reversed, so this is the cash the books expect
  const d = dayCloseDiff(expected, countedP);
  if (d.diff !== 0 && !clean(reason, 200)) throw new HttpError(400, 'The count differs from the books. Write the reason.', 'reason');
  let adj = null;
  if (d.diff !== 0) adj = (await postVoucher(q, biz, actor, { type: d.type, amount: fromPaise(d.amount), date, note: 'Day close: ' + clean(reason, 150) }, { internal: true })).id;
  await q(`INSERT INTO rj_day_close (business_id, date, expected_cash, counted_cash, difference, reason, denominations, counted_by, counted_at, adjust_voucher) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now(),$9)
           ON CONFLICT (business_id, date) DO UPDATE SET expected_cash=$3, counted_cash=$4, difference=$5, reason=$6, denominations=$7, counted_by=$8, counted_at=now(), adjust_voucher=$9`,
    [biz, date, fromPaise(expected), fromPaise(countedP), fromPaise(d.diff), clean(reason, 200), denominations ? JSON.stringify(denominations) : null, actor.user_id, adj]);
  await audit(q, biz, actor.user_id, 'day_count', null, prev ? { counted: prev.counted_cash } : null, { date, expected: fromPaise(expected), counted: fromPaise(countedP), difference: fromPaise(d.diff) }, reason);
  void prevDiff; void ctx;
  return { expected: fromPaise(expected), counted: fromPaise(countedP), difference: fromPaise(d.diff) };
}
async function dayNet(q, biz, date) {
  const r = (await q(`SELECT COALESCE(SUM(e.debit - e.credit),0)::text AS n FROM rj_entries e JOIN rj_vouchers v ON v.id=e.voucher_id JOIN rj_accounts a ON a.id=e.account_id WHERE e.business_id=$1 AND a.kind='cash' AND v.date=$2`, [biz, date])).rows[0];
  return P(r.n);
}
export async function lockDay(q, biz, actor, date) {
  const st = await dayState(q, biz, date);
  if (st.locked) throw new HttpError(409, 'This day is already locked', 'locked');
  if (!st.close?.counted_by) throw new HttpError(400, 'The cash has not been counted yet', 'not_counted');
  const pending = (await q(`SELECT COUNT(*)::int AS n FROM rj_approvals ap JOIN rj_vouchers v ON v.id=ap.voucher_id WHERE ap.business_id=$1 AND v.date=$2 AND ap.status='pending'`, [biz, date])).rows[0].n;
  if (pending) throw new HttpError(409, pending + ' entr' + (pending === 1 ? 'y is' : 'ies are') + ' waiting for approval. Approve or reject them first.', 'pending');
  // the count must still match the books (an entry added after counting would break the tally)
  const closing = (await cashBefore(q, biz, date)) + await dayNet(q, biz, date);
  if (closing !== P(st.close.counted_cash)) throw new HttpError(409, 'The books changed after the count. Count the cash again.', 'recount');
  await q('UPDATE rj_day_close SET locked_by=$3, locked_at=now() WHERE business_id=$1 AND date=$2', [biz, date, actor.user_id]);
  await audit(q, biz, actor.user_id, 'day_lock', null, null, { date, closing: fromPaise(closing) });
  return { closing: fromPaise(closing) };
}
export async function reopenDay(q, biz, actor, date, reason) {
  if (!clean(reason, 200)) throw new HttpError(400, 'Write why the day is being reopened');
  const st = await dayState(q, biz, date);
  if (st.periodLocked) throw new HttpError(409, 'This day is inside a locked period', 'locked');
  if (!st.dayLocked) throw new HttpError(400, 'This day is not locked');
  await q('UPDATE rj_day_close SET locked_by=NULL, locked_at=NULL, reopened_by=$3, reopen_reason=$4 WHERE business_id=$1 AND date=$2', [biz, date, actor.user_id, clean(reason, 200)]);
  await audit(q, biz, actor.user_id, 'day_reopen', null, null, { date }, reason);
}

// ---------- approvals
export async function decide(q, biz, actor, voucherId, approve, note) {
  const ap = (await q('SELECT status FROM rj_approvals WHERE voucher_id=$1 AND business_id=$2', [voucherId, biz])).rows[0];
  if (!ap || ap.status !== 'pending') throw new HttpError(400, 'This entry is not waiting for approval');
  const own = (await q('SELECT created_by FROM rj_vouchers WHERE id=$1', [voucherId])).rows[0];
  if (actor.role === 'manager' && own.created_by === actor.user_id) throw new HttpError(403, 'You cannot approve your own entry. Ask the owner.');
  if (!approve) await reverseVoucher(q, biz, actor, voucherId, note || 'Rejected', { rejection: true });
  await q(`UPDATE rj_approvals SET status=$2, decided_by=$3, decided_at=now(), note=$4 WHERE voucher_id=$1`, [voucherId, approve ? 'approved' : 'rejected', actor.user_id, clean(note, 200)]);
  await audit(q, biz, actor.user_id, approve ? 'approve' : 'reject_entry', voucherId, null, null, note);
}

// ---------- people and parties
export async function addUser(q, biz, { name, phone, role, pin }) {
  if (!ROLES.includes(role)) throw new HttpError(400, 'Choose a role');
  const ph = String(phone || '').replace(/\D/g, '').slice(-10);
  if (ph.length !== 10) throw new HttpError(400, 'Enter a 10-digit phone number');
  if (!clean(name, 60)) throw new HttpError(400, 'Enter the name');
  if (pin && !/^\d{4,6}$/.test(String(pin))) throw new HttpError(400, 'The PIN is 4 to 6 digits');
  let u = (await q('SELECT id FROM rj_users WHERE phone=$1', [ph])).rows[0];
  if (!u) u = (await q('INSERT INTO rj_users (phone, name, pin_hash) VALUES ($1,$2,$3) RETURNING id', [ph, clean(name, 60), pin ? hashPw(pin) : null])).rows[0];
  else if (pin) await q('UPDATE rj_users SET pin_hash=$2 WHERE id=$1 AND pin_hash IS NULL', [u.id, hashPw(pin)]);
  await q(`INSERT INTO rj_memberships (user_id, business_id, role) VALUES ($1,$2,$3) ON CONFLICT (user_id, business_id) DO UPDATE SET role=$3, active=true`, [u.id, biz, role]);
  return u.id;
}

export async function createAccount(q, biz, b, force) {
  const kind = ['customer', 'supplier', 'staff', 'expense', 'bank', 'income', 'loan'].includes(b.kind) ? b.kind : null;
  if (!kind) throw new HttpError(400, 'Choose what this is: customer, supplier, staff, expense head or bank');
  const name = clean(b.name, 60); if (!name) throw new HttpError(400, 'Enter a name');
  const existing = (await q('SELECT name FROM rj_accounts WHERE business_id=$1', [biz])).rows.map((r) => r.name);
  if (existing.some((n) => n.toLowerCase() === name.toLowerCase())) throw new HttpError(409, 'An account named "' + name + '" already exists', 'duplicate');
  const sim = similarNames(name, existing);
  if (sim.length && !force) throw new HttpError(409, 'A similar name exists: ' + sim.join(', '), 'similar');
  let opening = '0'; try { opening = b.opening ? fromPaise(Math.abs(toPaise(b.opening))) : '0'; } catch { throw new HttpError(400, 'Opening balance must be a number'); }
  const start = await booksStart(q, biz);
  return addAccount(q, biz, { name, kind, opening, opening_date: start || todayIST(), phone: b.phone, credit_limit: b.credit_limit || null, account_no: b.account_no, ifsc: b.ifsc, branch: b.branch, photo_url: b.photo_url, note: b.note });
}

export { P, clean, DEBIT_NATURE };
