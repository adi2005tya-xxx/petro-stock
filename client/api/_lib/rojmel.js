import crypto from 'crypto';
import { query } from './db.js';
import { hashPw, checkPw } from './users.js';

// Rojmel = a daily cash book + party ledger. It is a separate product: its own accounts, its own tables (rojmel_*),
// its own sign-in and tokens. It shares nothing with the petrol-pump data. (Served from /api/health?rojmel=1 to stay within the function limit.)

const SCHEMA = `
CREATE TABLE IF NOT EXISTS rojmel_accounts (
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  name TEXT NOT NULL,
  business TEXT,
  pass TEXT NOT NULL,
  opening_cash NUMERIC(14,2) NOT NULL DEFAULT 0,
  opening_bank NUMERIC(14,2) NOT NULL DEFAULT 0,
  books_from DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS rojmel_accounts_user_idx ON rojmel_accounts (lower(username));
CREATE TABLE IF NOT EXISTS rojmel_parties (
  id SERIAL PRIMARY KEY,
  account_id INT NOT NULL REFERENCES rojmel_accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  kind TEXT NOT NULL DEFAULT 'customer',
  opening NUMERIC(14,2) NOT NULL DEFAULT 0,
  note TEXT,
  archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS rojmel_parties_name_idx ON rojmel_parties (account_id, lower(name));
CREATE TABLE IF NOT EXISTS rojmel_entries (
  id SERIAL PRIMARY KEY,
  account_id INT NOT NULL REFERENCES rojmel_accounts(id) ON DELETE CASCADE,
  entry_date DATE NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('in','out','given','taken')),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  mode TEXT NOT NULL DEFAULT 'cash',
  head TEXT,
  party_id INT REFERENCES rojmel_parties(id),
  note TEXT,
  voided BOOLEAN NOT NULL DEFAULT false,
  void_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS rojmel_entries_day_idx ON rojmel_entries (account_id, entry_date);
CREATE INDEX IF NOT EXISTS rojmel_entries_party_idx ON rojmel_entries (party_id);
`;
let ready;
const init = () => (ready ||= query(SCHEMA).catch((e) => { ready = null; throw e; }));

// kinds: in = money received (Jama), out = money paid (Naame), given = goods/credit given (party owes us), taken = credit taken (we owe party)
// a party's balance is positive when they owe us:  given and out-to-party raise it, in-from-party and taken lower it
// Sign-in is switched off for now: everybody opens the one shared book. Set ROJMEL_LOGIN=1 in Vercel to turn it back on.
const LOGIN_REQUIRED = () => process.env.ROJMEL_LOGIN === '1';
async function sharedBook() {
  const r = await query("SELECT id FROM rojmel_accounts WHERE username='_book'");
  if (r.rows.length) return r.rows[0].id;
  const n = await query("INSERT INTO rojmel_accounts (username, name, business, pass, books_from) VALUES ('_book','My book','Rojmel','-',$1) ON CONFLICT DO NOTHING RETURNING id", [today()]);
  return n.rows.length ? n.rows[0].id : (await query("SELECT id FROM rojmel_accounts WHERE username='_book'")).rows[0].id;
}
const KINDS = ['in', 'out', 'given', 'taken'], MODES = ['cash', 'bank'];
export const HEADS = ['Sales', 'Purchase', 'Expenses', 'Salary', 'Rent', 'Electricity', 'Transport', 'Bank deposit', 'Bank withdrawal', 'Personal', 'Loan', 'Other'];

const secret = () => (process.env.SESSION_SECRET || crypto.createHash('sha256').update(String(process.env.DATABASE_URL) + '|rojmel').digest('hex')) + '|rojmel';
const mac = (d) => crypto.createHmac('sha256', secret()).update(d).digest('base64url');
const signTok = (acc) => { const p = Buffer.from(JSON.stringify({ rj: acc, exp: Date.now() + 60 * 24 * 3600 * 1000 })).toString('base64url'); return p + '.' + mac(p); };
function readTok(req) {
  const [p, m] = String(req.headers.authorization || '').replace('Bearer ', '').split('.');
  if (!p || !m) return null; const g = mac(p); if (m.length !== g.length || !crypto.timingSafeEqual(Buffer.from(m), Buffer.from(g))) return null;
  try { const d = JSON.parse(Buffer.from(p, 'base64url').toString()); return d.exp > Date.now() && d.rj ? d.rj : null; } catch { return null; }
}

const num = (v) => Math.round(Number(v) * 100) / 100;
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !isNaN(new Date(d + 'T00:00:00Z'));
const clean = (t, n = 120) => String(t ?? '').trim().slice(0, n) || null;
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const cleanUser = (u) => String(u || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 30);

// +amount for cash/bank movement of an entry (credit entries do not touch cash)
const moves = (kind) => (kind === 'in' ? 1 : kind === 'out' ? -1 : 0);
const partyDelta = (kind) => (kind === 'given' || kind === 'out' ? 1 : -1);

async function balances(acc, before) {              // cash and bank in hand at the start of `before`
  const a = (await query('SELECT opening_cash::float8 AS c, opening_bank::float8 AS b, books_from FROM rojmel_accounts WHERE id=$1', [acc])).rows[0];
  const r = await query(
    `SELECT mode, COALESCE(SUM(CASE WHEN kind='in' THEN amount WHEN kind='out' THEN -amount ELSE 0 END),0)::float8 AS s
       FROM rojmel_entries WHERE account_id=$1 AND NOT voided AND kind IN ('in','out') AND entry_date < $2::date GROUP BY mode`, [acc, before]);
  const s = Object.fromEntries(r.rows.map((x) => [x.mode, x.s]));
  return { cash: num(a.c + (s.cash || 0)), bank: num(a.b + (s.bank || 0)) };
}

const ENTRY_SQL = `SELECT e.id, to_char(e.entry_date,'YYYY-MM-DD') AS date, e.kind, e.amount::float8 AS amount, e.mode, e.head, e.party_id, p.name AS party, e.note, e.voided, e.void_reason, e.created_at
                     FROM rojmel_entries e LEFT JOIN rojmel_parties p ON p.id = e.party_id`;

async function partyList(acc, archived = false) {
  const r = await query(
    `SELECT p.id, p.name, p.phone, p.kind, p.note, p.archived, p.opening::float8 AS opening,
            (p.opening + COALESCE(SUM(CASE WHEN e.voided THEN 0 WHEN e.kind IN ('given','out') THEN e.amount ELSE -e.amount END),0))::float8 AS balance,
            to_char(MAX(CASE WHEN e.voided THEN NULL ELSE e.entry_date END),'YYYY-MM-DD') AS last
       FROM rojmel_parties p LEFT JOIN rojmel_entries e ON e.party_id = p.id
      WHERE p.account_id=$1 AND ($2 OR NOT p.archived) GROUP BY p.id ORDER BY lower(p.name)`, [acc, archived]);
  return r.rows.map((p) => ({ ...p, balance: num(p.balance) }));
}

function checkEntry(b) {
  const kind = String(b.kind || ''), mode = String(b.mode || 'cash'), amount = num(b.amount);
  if (!KINDS.includes(kind)) return { error: 'Choose Received, Paid, Credit given or Credit taken' };
  if (!(amount > 0) || amount > 1e10) return { error: 'Enter an amount above zero' };
  if (!isDate(b.date)) return { error: 'Pick a valid date' };
  const m = kind === 'in' || kind === 'out' ? (MODES.includes(mode) ? mode : null) : 'cash';
  if (!m) return { error: 'Mode must be Cash or Bank' };
  const pid = b.party_id ? Number(b.party_id) : null;
  if ((kind === 'given' || kind === 'taken') && !pid) return { error: 'Credit entries need a party' };
  return { v: { kind, amount, mode: m, date: b.date, head: clean(b.head, 40), party_id: pid, note: clean(b.note, 200) } };
}

export default async function rojmel(req, res) {
  try {
    await init();
    const q = req.query || {}, b = req.body || {};
    const act = req.method === 'GET' ? String(q.view || '') : String(b.action || '');

    // ---- open: is anybody registered, register, sign in
    if (req.method === 'GET' && act === 'status') return res.json({ heads: HEADS, today: today(), login_required: LOGIN_REQUIRED() });
    if ((act === 'register' || act === 'login') && !LOGIN_REQUIRED()) return bad(res, 'Sign-in is switched off');
    if (act === 'register') {
      const username = cleanUser(b.username), name = clean(b.name, 60), pw = String(b.password || '');
      if (!username || username.length < 3) return bad(res, 'Username needs at least 3 letters or digits');
      if (!name) return bad(res, 'Enter your name');
      if (pw.length < 6) return bad(res, 'Password needs at least 6 characters');
      const ex = await query('SELECT 1 FROM rojmel_accounts WHERE lower(username)=$1', [username]);
      if (ex.rows.length) return bad(res, 'That username is taken. Pick another one.', 409);
      const r = await query('INSERT INTO rojmel_accounts (username, name, business, pass, books_from) VALUES ($1,$2,$3,$4,$5) RETURNING id, name, business',
        [username, name, clean(b.business, 80), hashPw(pw), today()]);
      return res.json({ token: signTok(r.rows[0].id), name: r.rows[0].name, business: r.rows[0].business });
    }
    if (act === 'login') {
      const r = await query('SELECT id, name, business, pass FROM rojmel_accounts WHERE lower(username)=$1', [cleanUser(b.username)]);
      if (!r.rows.length || !checkPw(b.password, r.rows[0].pass)) return bad(res, 'Wrong username or password', 401);
      return res.json({ token: signTok(r.rows[0].id), name: r.rows[0].name, business: r.rows[0].business });
    }

    // ---- everything below needs the book owner's token
    const acc = LOGIN_REQUIRED() ? readTok(req) : await sharedBook();
    if (!acc) return bad(res, 'Please sign in', 401);
    const me = (await query('SELECT id, name, business, opening_cash::float8 AS opening_cash, opening_bank::float8 AS opening_bank, to_char(books_from,\'YYYY-MM-DD\') AS books_from FROM rojmel_accounts WHERE id=$1', [acc])).rows[0];
    if (!me) return bad(res, 'Please sign in', 401);

    if (req.method === 'GET') {
      if (act === 'me') return res.json({ me, heads: HEADS });

      // one day of the cash book: opening, the entries, closing
      if (act === 'day') {
        const date = isDate(q.date) ? q.date : today();
        const open = await balances(acc, date);
        const rows = (await query(ENTRY_SQL + ' WHERE e.account_id=$1 AND e.entry_date=$2::date ORDER BY e.id', [acc, date])).rows;
        const live = rows.filter((e) => !e.voided);
        const sum = (f) => num(live.filter(f).reduce((s, e) => s + e.amount, 0));
        const t = { in_cash: sum((e) => e.kind === 'in' && e.mode === 'cash'), out_cash: sum((e) => e.kind === 'out' && e.mode === 'cash'),
          in_bank: sum((e) => e.kind === 'in' && e.mode === 'bank'), out_bank: sum((e) => e.kind === 'out' && e.mode === 'bank'),
          given: sum((e) => e.kind === 'given'), taken: sum((e) => e.kind === 'taken') };
        return res.json({ date, opening: open, closing: { cash: num(open.cash + t.in_cash - t.out_cash), bank: num(open.bank + t.in_bank - t.out_bank) }, totals: t, entries: rows });
      }

      if (act === 'parties') return res.json({ parties: await partyList(acc, q.archived === '1') });

      // a party's statement: opening, each entry with the running balance
      if (act === 'statement') {
        const pid = Number(q.party);
        const p = (await query('SELECT id, name, phone, kind, note, opening::float8 AS opening, archived FROM rojmel_parties WHERE id=$1 AND account_id=$2', [pid, acc])).rows[0];
        if (!p) return bad(res, 'Party not found', 404);
        const rows = (await query(ENTRY_SQL + ' WHERE e.account_id=$1 AND e.party_id=$2 ORDER BY e.entry_date, e.id', [acc, pid])).rows;
        let bal = p.opening;
        const lines = rows.map((e) => { if (!e.voided) bal = num(bal + partyDelta(e.kind) * e.amount); return { ...e, balance: bal }; });
        return res.json({ party: p, opening: p.opening, balance: num(bal), entries: lines });
      }

      // totals for a period: by head, by day, and who owes what
      if (act === 'summary') {
        const to = isDate(q.to) ? q.to : today(), from = isDate(q.from) ? q.from : to.slice(0, 8) + '01';
        const open = await balances(acc, from), close = await balances(acc, new Date(new Date(to + 'T00:00:00Z').getTime() + 86400e3).toISOString().slice(0, 10));
        const byHead = (await query(
          `SELECT COALESCE(head,'No head') AS head, kind, SUM(amount)::float8 AS amount, count(*)::int AS n FROM rojmel_entries
            WHERE account_id=$1 AND NOT voided AND entry_date BETWEEN $2::date AND $3::date AND kind IN ('in','out') GROUP BY 1,2 ORDER BY 3 DESC`, [acc, from, to])).rows;
        const byDay = (await query(
          `SELECT to_char(entry_date,'YYYY-MM-DD') AS date, COALESCE(SUM(CASE WHEN kind='in' THEN amount END),0)::float8 AS received, COALESCE(SUM(CASE WHEN kind='out' THEN amount END),0)::float8 AS paid
             FROM rojmel_entries WHERE account_id=$1 AND NOT voided AND entry_date BETWEEN $2::date AND $3::date AND kind IN ('in','out') GROUP BY 1 ORDER BY 1`, [acc, from, to])).rows;
        const parties = await partyList(acc);
        const toGet = num(parties.filter((p) => p.balance > 0).reduce((s, p) => s + p.balance, 0)), toGive = num(-parties.filter((p) => p.balance < 0).reduce((s, p) => s + p.balance, 0));
        const received = num(byHead.filter((h) => h.kind === 'in').reduce((s, h) => s + h.amount, 0)), paid = num(byHead.filter((h) => h.kind === 'out').reduce((s, h) => s + h.amount, 0));
        return res.json({ from, to, opening: open, closing: close, received, paid, byHead, byDay, toGet, toGive });
      }

      // every entry of a period, for export
      if (act === 'export') {
        const to = isDate(q.to) ? q.to : today(), from = isDate(q.from) ? q.from : to.slice(0, 8) + '01';
        const rows = (await query(ENTRY_SQL + ' WHERE e.account_id=$1 AND e.entry_date BETWEEN $2::date AND $3::date ORDER BY e.entry_date, e.id', [acc, from, to])).rows;
        return res.json({ from, to, entries: rows });
      }
      return bad(res, 'Unknown request');
    }

    if (req.method !== 'POST') return bad(res, 'Method not allowed', 405);

    // ---- entries
    if (act === 'add' || act === 'edit') {
      const c = checkEntry(b); if (c.error) return bad(res, c.error);
      const v = c.v;
      if (v.party_id) { const ok = await query('SELECT 1 FROM rojmel_parties WHERE id=$1 AND account_id=$2', [v.party_id, acc]); if (!ok.rows.length) return bad(res, 'Party not found', 404); }
      if (act === 'add') {
        const r = await query('INSERT INTO rojmel_entries (account_id, entry_date, kind, amount, mode, head, party_id, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
          [acc, v.date, v.kind, v.amount, v.mode, v.head, v.party_id, v.note]);
        return res.json({ ok: true, id: r.rows[0].id });
      }
      const r = await query('UPDATE rojmel_entries SET entry_date=$3, kind=$4, amount=$5, mode=$6, head=$7, party_id=$8, note=$9, updated_at=now() WHERE id=$1 AND account_id=$2 AND NOT voided RETURNING id',
        [Number(b.id), acc, v.date, v.kind, v.amount, v.mode, v.head, v.party_id, v.note]);
      return r.rows.length ? res.json({ ok: true }) : bad(res, 'Entry not found or already cancelled', 404);
    }
    if (act === 'void') {                       // entries are never deleted: cancelling keeps the trail
      const r = await query('UPDATE rojmel_entries SET voided=true, void_reason=$3, updated_at=now() WHERE id=$1 AND account_id=$2 AND NOT voided RETURNING id', [Number(b.id), acc, clean(b.reason, 120)]);
      return r.rows.length ? res.json({ ok: true }) : bad(res, 'Entry not found or already cancelled', 404);
    }
    if (act === 'restore') {
      const r = await query('UPDATE rojmel_entries SET voided=false, void_reason=NULL, updated_at=now() WHERE id=$1 AND account_id=$2 AND voided RETURNING id', [Number(b.id), acc]);
      return r.rows.length ? res.json({ ok: true }) : bad(res, 'Entry not found', 404);
    }

    // ---- parties (the ledger accounts)
    if (act === 'party_add' || act === 'party_edit') {
      const name = clean(b.name, 60); if (!name) return bad(res, 'Enter the party name');
      const kind = ['customer', 'supplier', 'other'].includes(b.kind) ? b.kind : 'customer';
      const opening = b.opening === '' || b.opening == null ? 0 : num(b.opening); if (isNaN(opening)) return bad(res, 'Opening balance must be a number');
      try {
        if (act === 'party_add') {
          const r = await query('INSERT INTO rojmel_parties (account_id, name, phone, kind, opening, note) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [acc, name, clean(b.phone, 20), kind, opening, clean(b.note, 120)]);
          return res.json({ ok: true, id: r.rows[0].id });
        }
        const r = await query('UPDATE rojmel_parties SET name=$3, phone=$4, kind=$5, opening=$6, note=$7, archived=$8 WHERE id=$1 AND account_id=$2 RETURNING id',
          [Number(b.id), acc, name, clean(b.phone, 20), kind, opening, clean(b.note, 120), !!b.archived]);
        return r.rows.length ? res.json({ ok: true }) : bad(res, 'Party not found', 404);
      } catch (e) { if (/rojmel_parties_name_idx|duplicate/.test(String(e.message))) return bad(res, 'A party with this name already exists', 409); throw e; }
    }

    // ---- the book's own settings: name and the cash/bank you start with
    if (act === 'settings') {
      const oc = num(b.opening_cash ?? 0), ob = num(b.opening_bank ?? 0);
      if (isNaN(oc) || isNaN(ob)) return bad(res, 'Opening balances must be numbers');
      if (b.books_from && !isDate(b.books_from)) return bad(res, 'Pick a valid start date');
      await query('UPDATE rojmel_accounts SET business=$2, opening_cash=$3, opening_bank=$4, books_from=COALESCE($5::date, books_from) WHERE id=$1', [acc, clean(b.business, 80), oc, ob, b.books_from || null]);
      return res.json({ ok: true });
    }
    return bad(res, 'Unknown request');
  } catch (e) { return res.status(500).json({ error: String(e.message || e).slice(0, 300) }); }
}
