import crypto from 'crypto';
import { tx } from './db.js';
import { checkPw, hashPw } from './users.js';
import { initRojmel } from './rojmel/schema.js';
import * as S from './rojmel/service.js';
import { HttpError } from './rojmel/service.js';
import { isDate, TYPES } from '../../shared/rojmelEngine.js';

// Rojmel: a daily cash book (rojmel) and party ledger (khata) on a double-entry book. A separate product with its own tables (rj_*) and sign-in.
// It is served from /api/health?rojmel=1 only because the Vercel project is at its function limit.

const LOGIN_REQUIRED = () => process.env.ROJMEL_LOGIN === '1';       // off for now: people pick who they are; on: phone + PIN
const secret = () => (process.env.SESSION_SECRET || crypto.createHash('sha256').update(String(process.env.DATABASE_URL) + '|rojmel2').digest('hex')) + '|rojmel2';
const mac = (d) => crypto.createHmac('sha256', secret()).update(d).digest('base64url');
const signTok = (u) => { const p = Buffer.from(JSON.stringify({ u, exp: Date.now() + 30 * 24 * 3600 * 1000 })).toString('base64url'); return p + '.' + mac(p); };
function readTok(req) {
  const [p, m] = String(req.headers.authorization || '').replace('Bearer ', '').split('.');
  if (!p || !m) return null; const g = mac(p); if (m.length !== g.length || !crypto.timingSafeEqual(Buffer.from(m), Buffer.from(g))) return null;
  try { const d = JSON.parse(Buffer.from(p, 'base64url').toString()); return d.exp > Date.now() && d.u ? d.u : null; } catch { return null; }
}
// best-effort brute-force guard (per server instance): 6 wrong PINs in 10 minutes lock that phone for 10 minutes
const fails = new Map();
const guard = (key) => { const f = fails.get(key); return f && f.n >= 6 && Date.now() - f.t < 600e3; };
const fail = (key) => { const f = fails.get(key); fails.set(key, { n: f && Date.now() - f.t < 600e3 ? f.n + 1 : 1, t: Date.now() }); };

const inAdmin = (fn) => tx(async (q) => { await q("SELECT set_config('app.admin', '1', true)"); return fn(q); });
const inBiz = (biz, fn) => tx(async (q) => { await q("SELECT set_config('app.biz', $1, true)", [String(biz)]); return fn(q); });
const hdr = (req, k) => String(req.headers[k] || req.headers[k.toLowerCase()] || '');

const ALL = ['owner', 'manager', 'staff', 'ca'], OM = ['owner', 'manager'], WRITERS = ['owner', 'manager', 'staff'];
// who may do what (checked on the server for every call)
const GET_ROLES = { me: ALL, day: ALL, accounts: ALL, voucher: ALL, suggest: WRITERS, register: OM, statement: OM, close: OM, audit: ['owner'], users: ['owner'] };
const POST_ROLES = { add: WRITERS, sync: WRITERS, reverse: WRITERS, decide: OM, day_submit: OM, day_lock: ['owner'], day_reopen: ['owner'], settings: ['owner'], user_add: ['owner'], user_update: ['owner'], account_add: WRITERS, account_edit: OM, pin_toggle: ['owner'], delete: WRITERS, set_delete_pin: ['owner'] };

async function who(req) {
  let uid = null;
  if (LOGIN_REQUIRED()) uid = readTok(req); else uid = Number(hdr(req, 'x-rojmel-user')) || null;
  const biz = Number(hdr(req, 'x-rojmel-business')) || null;
  if (!uid || !biz) throw new HttpError(401, LOGIN_REQUIRED() ? 'Please sign in' : 'Choose who is using the book', 'auth');
  const m = await inAdmin(async (q) => (await q(`SELECT m.role, u.name FROM rj_memberships m JOIN rj_users u ON u.id=m.user_id WHERE m.user_id=$1 AND m.business_id=$2 AND m.active`, [uid, biz])).rows[0]);
  if (!m) throw new HttpError(403, 'You do not belong to this book', 'auth');
  return { user_id: uid, biz, role: m.role, name: m.name };
}

export const rojmelWho = who;

export default async function rojmel(req, res) {
  try {
    await initRojmel();
    const get = req.method === 'GET', q0 = req.query || {}, b = req.body || {};
    const act = get ? String(q0.view || '') : String(b.action || '');

    // ---------- open (no identity yet)
    if (get && act === 'status') return res.json({ today: S.todayIST(), login_required: LOGIN_REQUIRED(), types: S.BUSINESS_TYPES });
    if (get && act === 'bootstrap') {
      if (LOGIN_REQUIRED()) return res.json({ businesses: [] });
      const rows = await inAdmin(async (q) => (await q(`SELECT b.id, b.name, b.type, b.language, m.role, m.user_id, u.name AS user FROM rj_businesses b JOIN rj_memberships m ON m.business_id=b.id AND m.active JOIN rj_users u ON u.id=m.user_id ORDER BY b.id, u.name`)).rows);
      const map = new Map(); for (const r of rows) { if (!map.has(r.id)) map.set(r.id, { id: r.id, name: r.name, type: r.type, language: r.language, users: [] }); map.get(r.id).users.push({ id: r.user_id, name: r.user, role: r.role }); }
      return res.json({ businesses: [...map.values()] });
    }
    if (act === 'create_business') return res.json(await createBusiness(b));
    if (act === 'login') {
      if (!LOGIN_REQUIRED()) throw new HttpError(400, 'Sign-in is switched off');
      const ph = String(b.phone || '').replace(/\D/g, '').slice(-10), key = ph + '|' + (req.headers['x-forwarded-for'] || '');
      if (guard(key)) throw new HttpError(429, 'Too many wrong PINs. Try again in 10 minutes.', 'rate');
      const out = await inAdmin(async (q) => {
        const u = (await q('SELECT id, name, pin_hash FROM rj_users WHERE phone=$1', [ph])).rows[0];
        if (!u || !u.pin_hash || !checkPw(String(b.pin || ''), u.pin_hash)) return null;
        const ms = (await q(`SELECT m.business_id AS id, bz.name, m.role FROM rj_memberships m JOIN rj_businesses bz ON bz.id=m.business_id WHERE m.user_id=$1 AND m.active`, [u.id])).rows;
        return { token: signTok(u.id), user: { id: u.id, name: u.name }, businesses: ms };
      });
      if (!out) { fail(key); throw new HttpError(401, 'Wrong phone number or PIN', 'auth'); }
      fails.delete(key); return res.json(out);
    }

    // ---------- everything else: who is asking, and may they
    const a = await who(req);
    const need = (get ? GET_ROLES : POST_ROLES)[act];
    if (!need) throw new HttpError(400, 'Unknown request');
    if (!need.includes(a.role)) throw new HttpError(403, 'Your role cannot do this', 'forbidden');
    const run = (fn) => inBiz(a.biz, (q) => fn(q));

    if (get) {
      if (act === 'me') return res.json(await run(async (q) => {
        const biz = await S.getBusiness(q, a.biz), accounts = await S.accountList(q, a.biz, { balances: a.role !== 'staff' });
        const all = biz.settings.quick && biz.settings.quick.length ? biz.settings.quick : S.quickFor(biz.type), quick = all.filter((x) => !x.roles || !x.roles.length || x.roles.includes(a.role));
        return { user: { id: a.user_id, name: a.name, role: a.role }, business: { ...biz, settings: undefined, has_delete_pin: !!biz.settings.delete_pin }, quick, quick_all: a.role === 'owner' ? all : undefined, accounts, books_start: biz.settings.books_start || null, start_page: biz.settings.start_page || 1, today: S.todayIST() };
      }));
      if (act === 'accounts') return res.json({ accounts: await run((q) => S.accountList(q, a.biz, { balances: a.role !== 'staff' })) });
      if (act === 'day') {
        const date = isDate(q0.date) ? q0.date : S.todayIST();
        if (a.role === 'staff' && date !== S.todayIST()) throw new HttpError(403, 'You can see today\'s rojmel only', 'forbidden');
        return res.json(await run(async (q) => S.dayView(q, a.biz, date, await S.loadCtx(q, a.biz))));
      }
      if (act === 'suggest') return res.json({ items: await run(async (q) => { const biz = await S.getBusiness(q, a.biz); const all = biz.settings.quick && biz.settings.quick.length ? biz.settings.quick : S.quickFor(biz.type);
        const allowed = all.filter((x) => !x.custom && (!x.roles || !x.roles.length || x.roles.includes(a.role))).map((x) => x.type);
        return S.suggestions(q, a.biz, await S.loadCtx(q, a.biz), { pins: biz.settings.pins || [], allowed, today: S.todayIST() }); }) });
      if (act === 'register') { const to = isDate(q0.to) ? q0.to : S.todayIST(); const from = isDate(q0.from) ? q0.from : to.slice(0, 8) + '01'; if (from > to || (new Date(to) - new Date(from)) / 86400e3 > 400) throw new HttpError(400, 'Choose a period of up to 13 months'); return res.json(await run((q) => S.register(q, a.biz, from, to))); }
      if (act === 'statement') return res.json(await run((q) => S.statement(q, a.biz, Number(q0.party))));
      if (act === 'voucher') return res.json(await run((q) => voucherDetail(q, a, String(q0.id || ''))));
      if (act === 'close') {
        const date = isDate(q0.date) ? q0.date : S.todayIST();
        return res.json(await run(async (q) => { const d = await S.dayView(q, a.biz, date, await S.loadCtx(q, a.biz)); return { date, opening: d.opening, expected: d.closing, cash_in: d.totals.cash_in, cash_out: d.totals.cash_out, locked: d.locked, close: d.close, pending: d.pending }; }));
      }
      if (act === 'audit') return res.json({ log: await run(async (q) => (await q(`SELECT l.id, l.action, l.voucher_id, l.reason, l.after, to_char(l.at,'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, u.name AS by FROM rj_audit_log l LEFT JOIN rj_users u ON u.id=l.user_id WHERE l.business_id=$1 ORDER BY l.id DESC LIMIT 200`, [a.biz])).rows) });
      if (act === 'users') return res.json({ users: await run(async (q) => (await q(`SELECT u.id, u.name, u.phone, m.role, m.active, (u.pin_hash IS NOT NULL) AS has_pin FROM rj_memberships m JOIN rj_users u ON u.id=m.user_id WHERE m.business_id=$1 ORDER BY m.role, u.name`, [a.biz])).rows) });
    }

    // ---------- writes
    if (act === 'add' || act === 'sync') {
      const items = act === 'add' ? [b] : (Array.isArray(b.items) ? b.items.slice(0, 200) : []);
      const quick = (await run(async (q) => (await S.getBusiness(q, a.biz)).settings.quick)) || [];
      const results = [];
      for (const it of items) {                           // each entry is its own transaction: one refused entry never blocks the others
        try {
          const btn = it.button_id && quick.find((x) => x.id === it.button_id);
          if (btn?.roles?.length && !btn.roles.includes(a.role)) throw new HttpError(403, 'Your role cannot use this button', 'forbidden');
          const r = await run((q) => S.postVoucher(q, a.biz, a, it));
          results.push({ client_id: it.id || null, ...r });
        } catch (e) {
          if (act === 'add') throw e;
          results.push({ client_id: it.id || null, id: it.id || null, status: 'refused', error: e.message, code: e.code || 'error' });
        }
      }
      return res.json(act === 'add' ? results[0] : { results });
    }
    if (act === 'reverse') return res.json(await run(async (q) => {
      const d = (await q("SELECT created_by, created_at > now() - interval '90 seconds' AS fresh FROM rj_vouchers WHERE id=$1", [String(b.id || '')])).rows[0]; if (!d) throw new HttpError(404, 'Entry not found');
      // staff may only take back their own entry in the first minute and a half ("Undo"); the owner and manager reverse any open entry
      if (a.role === 'staff' && !(d.created_by === a.user_id && d.fresh)) throw new HttpError(403, 'Ask the manager or owner to reverse this entry', 'forbidden');
      return S.reverseVoucher(q, a.biz, a, String(b.id), b.reason || (a.role === 'staff' ? 'Undo' : ''));
    }));
    if (act === 'delete') {
      const key = 'del|' + a.biz + '|' + a.user_id;
      if (!b.undo && guard(key)) throw new HttpError(429, 'Too many wrong PINs. Try again in 10 minutes.', 'rate');
      try { const r = await run((q) => S.deleteVoucher(q, a.biz, a, String(b.id || ''), { pin: b.pin, undo: !!b.undo, reason: b.reason })); fails.delete(key); return res.json(r); }
      catch (e) { if (e.code === 'pin') fail(key); throw e; }
    }
    if (act === 'set_delete_pin') { await run((q) => S.setDeletePin(q, a.biz, a, b)); return res.json({ ok: true }); }
    if (act === 'decide') return res.json(await run(async (q) => { await S.decide(q, a.biz, a, String(b.id || ''), !!b.approve, b.note); return { ok: true }; }));
    if (act === 'day_submit') return res.json(await run((q) => S.submitClose(q, a.biz, a, b)));
    if (act === 'day_lock') { if (!isDate(b.date)) throw new HttpError(400, 'Pick a valid date'); return res.json(await run((q) => S.lockDay(q, a.biz, a, b.date))); }
    if (act === 'day_reopen') { if (!isDate(b.date)) throw new HttpError(400, 'Pick a valid date'); await run((q) => S.reopenDay(q, a.biz, a, b.date, b.reason)); return res.json({ ok: true }); }
    if (act === 'account_add') return res.json({ id: await run((q) => S.createAccount(q, a.biz, b, !!b.force)) });
    if (act === 'account_edit') return res.json(await run((q) => editAccount(q, a, b)));
    if (act === 'pin_toggle') return res.json(await run(async (q) => {
      const cur = await S.getBusiness(q, a.biz); const pins = cur.settings.pins || [];
      const key = [b.type, b.party_id || '', b.mode || 'cash', b.direction || ''].join('|');
      if (!TYPES[b.type]) throw new HttpError(400, 'Unknown entry type');
      const next = pins.some((p) => p.key === key) ? pins.filter((p) => p.key !== key) : [...pins, { key, type: b.type, party_id: b.party_id ? Number(b.party_id) : null, mode: b.mode || 'cash', direction: b.direction || null }].slice(0, 10);
      await q('UPDATE rj_businesses SET settings=$2 WHERE id=$1', [a.biz, JSON.stringify({ ...cur.settings, pins: next })]);
      return { pinned: next.some((p) => p.key === key) };
    }));
    if (act === 'user_add') return res.json({ id: await run((q) => S.addUser(q, a.biz, b)) });
    if (act === 'user_update') return res.json(await run((q) => updateUser(q, a, b)));
    if (act === 'settings') return res.json(await run((q) => saveSettings(q, a, b)));
    throw new HttpError(400, 'Unknown request');
  } catch (e) {
    const status = e.status || 500;
    return res.status(status).json({ error: status === 500 ? String(e.message || e).slice(0, 300) : e.message, code: e.code || 'error' });
  }
}

const fyStart = (d) => { const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)); return (m >= 4 ? y : y - 1) + '-04-01'; };
async function createBusiness(b) {
  const name = S.clean(b.name, 80); if (!name) throw new HttpError(400, 'Enter the business name');
  const type = S.BUSINESS_TYPES.includes(b.type) ? b.type : 'other';
  const language = ['en', 'hi', 'mr', 'gu'].includes(b.language) ? b.language : 'en';
  const start = isDate(b.start_date) ? b.start_date : S.todayIST();
  const o = b.owner || {}, ph = String(o.phone || '').replace(/\D/g, '').slice(-10);
  if (!S.clean(o.name, 60)) throw new HttpError(400, 'Enter the owner\'s name');
  if (LOGIN_REQUIRED() && ph.length !== 10) throw new HttpError(400, 'Enter the owner\'s 10-digit phone number');
  if (LOGIN_REQUIRED() && !/^\d{4,6}$/.test(String(o.pin || ''))) throw new HttpError(400, 'The PIN is 4 to 6 digits');
  const money = (v, what) => { try { const s = String(v ?? '').trim(); if (!s) return '0'; const p = S.P(s); if (p < 0) throw 0; return (p / 100).toFixed(2); } catch { throw new HttpError(400, what + ' must be a number'); } };
  const banks = (Array.isArray(b.banks) ? b.banks : []).filter((x) => S.clean(x.name, 60)).map((x) => ({ name: S.clean(x.name, 60), balance: money(x.balance, 'Bank balance'), account_no: x.account_no, ifsc: x.ifsc, branch: x.branch }));
  const parties = (Array.isArray(b.parties) ? b.parties : []).filter((x) => S.clean(x.name, 60)).map((x) => ({ name: S.clean(x.name, 60), kind: x.kind, balance: money(x.balance, 'Party balance'), phone: x.phone }));
  const cash = money(b.cash, 'Cash in hand');
  const names = [...banks, ...parties].map((x) => x.name.toLowerCase()); if (new Set(names).size !== names.length) throw new HttpError(400, 'Two accounts have the same name');
  return inAdmin(async (q) => {
    const bz = (await q(`INSERT INTO rj_businesses (name, type, language, financial_year_start, settings) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [name, type, language, fyStart(start), JSON.stringify({ books_start: start })])).rows[0].id;
    await S.seedBusiness(q, bz, { type, start_date: start, cash, banks, parties });
    const uid = await S.addUser(q, bz, { name: o.name, phone: ph || ('9' + String(Date.now()).slice(-9)), role: 'owner', pin: o.pin });
    if (/^\d{4,6}$/.test(String(o.pin || ''))) await q('UPDATE rj_businesses SET settings = settings || $2::jsonb WHERE id=$1', [bz, JSON.stringify({ delete_pin: hashPw(String(o.pin)) })]);
    await S.audit(q, bz, uid, 'business_created', null, null, { name, type });
    return { business_id: bz, user_id: uid, token: LOGIN_REQUIRED() ? signTok(uid) : null };
  });
}

async function voucherDetail(q, a, id) {
  const v = (await q(`SELECT v.id, to_char(v.date,'YYYY-MM-DD') AS date, v.kind, v.type, v.narration, v.mode, v.bill_no, v.photo_url, v.reversed_of, v.reversal_reason, v.created_at, u.name AS by, ap.status AS approval,
      (SELECT r.id FROM rj_vouchers r WHERE r.reversed_of = v.id) AS reversed_by FROM rj_vouchers v LEFT JOIN rj_users u ON u.id=v.created_by LEFT JOIN rj_approvals ap ON ap.voucher_id=v.id WHERE v.id=$1 AND v.business_id=$2`, [id, a.biz])).rows[0];
  if (!v) throw new HttpError(404, 'Entry not found');
  if (a.role === 'staff' && v.date !== S.todayIST()) throw new HttpError(403, 'You can see today\'s entries only', 'forbidden');
  const entries = (await q(`SELECT a.name, a.kind, e.debit::text AS debit, e.credit::text AS credit FROM rj_entries e JOIN rj_accounts a ON a.id=e.account_id WHERE e.voucher_id=$1 ORDER BY e.id`, [id])).rows;
  const history = (await q(`SELECT l.action, l.reason, to_char(l.at,'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, u.name AS by FROM rj_audit_log l LEFT JOIN rj_users u ON u.id=l.user_id WHERE l.business_id=$1 AND l.voucher_id=$2 ORDER BY l.id`, [a.biz, id])).rows;
  const st = await S.dayState(q, a.biz, v.date);
  return { voucher: v, entries, history, locked: st.locked };
}

async function editAccount(q, a, b) {
  const id = Number(b.id); const cur = (await q('SELECT id, system_key, kind FROM rj_accounts WHERE id=$1 AND business_id=$2', [id, a.biz])).rows[0];
  if (!cur) throw new HttpError(404, 'Account not found');
  const name = S.clean(b.name, 60); if (!name) throw new HttpError(400, 'Enter a name');
  if (cur.system_key && b.active === false) throw new HttpError(400, 'This account is needed by the book and cannot be hidden');
  const photo = b.photo_url === undefined ? null : b.photo_url === '' ? '' : (S.cleanPhoto(b.photo_url) || null); const note = b.note === undefined ? null : S.clean(b.note, 300) || '';
  try { await q(`UPDATE rj_accounts SET name=$3, phone=$4, credit_limit=$5, is_active=$6,
      photo_url = CASE WHEN $7::text IS NULL THEN photo_url ELSE NULLIF($7::text, '') END, note = CASE WHEN $8::text IS NULL THEN note ELSE NULLIF($8::text, '') END WHERE id=$1 AND business_id=$2`, [id, a.biz, name, S.clean(b.phone, 20), b.credit_limit || null, b.active !== false, photo, note]); }
  catch (e) { if (/rj_accounts_name_idx|duplicate/.test(String(e.message))) throw new HttpError(409, 'An account with this name already exists', 'duplicate'); throw e; }
  await S.audit(q, a.biz, a.user_id, 'account_edit', null, null, { id, name, active: b.active !== false });
  return { ok: true };
}
async function updateUser(q, a, b) {
  const uid = Number(b.user_id), m = (await q('SELECT role, active FROM rj_memberships WHERE user_id=$1 AND business_id=$2', [uid, a.biz])).rows[0];
  if (!m) throw new HttpError(404, 'User not found');
  const role = b.role || m.role, active = b.active === undefined ? m.active : !!b.active;
  if (!S.ROLES.includes(role)) throw new HttpError(400, 'Choose a role');
  const owners = (await q(`SELECT COUNT(*)::int AS n FROM rj_memberships WHERE business_id=$1 AND role='owner' AND active AND user_id<>$2`, [a.biz, uid])).rows[0].n;
  if (!owners && (role !== 'owner' || !active)) throw new HttpError(400, 'The book needs at least one active owner');
  await q('UPDATE rj_memberships SET role=$3, active=$4 WHERE user_id=$1 AND business_id=$2', [uid, a.biz, role, active]);
  if (b.pin) { if (!/^\d{4,6}$/.test(String(b.pin))) throw new HttpError(400, 'The PIN is 4 to 6 digits'); await q('UPDATE rj_users SET pin_hash=$2 WHERE id=$1', [uid, hashPw(b.pin)]); }
  await S.audit(q, a.biz, a.user_id, 'user_update', null, { role: m.role, active: m.active }, { user: uid, role, active });
  return { ok: true };
}
async function saveSettings(q, a, b) {
  const cur = await S.getBusiness(q, a.biz);
  const lang = ['en', 'hi', 'mr', 'gu'].includes(b.language) ? b.language : cur.language;
  let limit = null; if (b.approval_limit !== undefined && b.approval_limit !== '' && b.approval_limit !== null) { try { const p = S.P(b.approval_limit); if (p < 0) throw 0; limit = (p / 100).toFixed(2); } catch { throw new HttpError(400, 'The approval limit must be a number'); } }
  const quick = Array.isArray(b.quick) ? b.quick.slice(0, 20).map((x, i) => {
    if (!x || typeof x !== 'object') throw new HttpError(400, 'Bad quick button');
    if (!x.custom) { if (!TYPES[x.type] || TYPES[x.type].system || TYPES[x.type].ca) throw new HttpError(400, 'Unknown quick button'); return { id: x.type, type: x.type, roles: Array.isArray(x.roles) ? x.roles.filter((r) => S.ROLES.includes(r)) : [] }; }
    const name = S.clean(x.name, 24); if (!name) throw new HttpError(400, 'Name the quick button');
    if (!['in', 'out'].includes(x.direction)) throw new HttpError(400, 'Choose Aaya or Gaya for the button');
    return { id: x.id && /^c_/.test(x.id) ? x.id : 'c_' + Date.now().toString(36) + i, custom: true, type: 'generic', name, icon: S.clean(x.icon, 4) || '＋', direction: x.direction, account_id: x.account_id ? Number(x.account_id) : null, roles: Array.isArray(x.roles) ? x.roles.filter((r) => S.ROLES.includes(r)) : [] };
  }) : cur.settings.quick;
  const sp = Number.parseInt(b.start_page, 10);
  const settings = { ...cur.settings, ...(quick ? { quick } : {}), ...(Number.isInteger(sp) && sp >= 1 && sp <= 99999 ? { start_page: sp } : {}) };
  await q(`UPDATE rj_businesses SET name=$2, language=$3, approval_limit=$4, gst_enabled=$5, day_close_reminder_time=$6, settings=$7 WHERE id=$1`,
    [a.biz, S.clean(b.name, 80) || cur.name, lang, limit, !!b.gst_enabled, S.clean(b.day_close_reminder_time, 5), JSON.stringify(settings)]);
  await S.audit(q, a.biz, a.user_id, 'settings', null, { approval_limit: cur.approval_limit }, { approval_limit: limit, language: lang });
  return { ok: true };
}
