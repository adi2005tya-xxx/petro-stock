// Rojmel posting engine: PURE functions, no database, no browser. Used by the API (to post) and by the app (to preview an offline entry).
// Money is handled as integer paise everywhere inside; amounts leave as strings with 2 decimals. Floats are never used for money.

export class RojmelError extends Error { constructor(msg, code = 'invalid') { super(msg); this.code = code; } }
const bad = (m) => { throw new RojmelError(m); };

// ---- money
export function toPaise(v) {
  if (typeof v === 'number') { if (!Number.isFinite(v)) bad('Enter a valid amount'); v = String(v); }
  const s = String(v ?? '').trim().replace(/,/g, '');
  const m = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) bad('Enter a valid amount (up to 2 decimals)');
  const p = Number(m[2]) * 100 + Number((m[3] || '').padEnd(2, '0') || 0);
  if (!Number.isSafeInteger(p)) bad('Amount is too large');
  return m[1] ? -p : p;
}
export const fromPaise = (p) => { const n = Math.abs(p), s = (p < 0 ? '-' : '') + Math.floor(n / 100) + '.' + String(n % 100).padStart(2, '0'); return s; };
// Indian digit grouping: 1,23,456.00
export function fmtINR(v, { symbol = true, decimals = true } = {}) {
  const s = String(v); const neg = s.startsWith('-'); const [i, d = '00'] = s.replace('-', '').split('.');
  const last3 = i.slice(-3), rest = i.slice(0, -3);
  const g = (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + last3;
  return (neg ? '-' : '') + (symbol ? '₹' : '') + g + (decimals ? '.' + d.padEnd(2, '0') : '');
}
export const fmtPaise = (p, o) => fmtINR(fromPaise(p), o);

export const MAX_PAISE = 999999999999;     // ₹9,999,999,999.99
export const MODES = ['cash', 'bank', 'upi', 'cheque'];
export const isCashMode = (m) => m === 'cash';

// ---- entry types the UI offers. dir: the money direction as the shopkeeper sees it (in = Aaya, out = Gaya, none = no cash/bank moves)
export const TYPES = {
  sale:           { kind: 'sales',    dir: 'in',   party: null,       label: 'sale' },
  credit_sale:    { kind: 'sales',    dir: 'none', party: 'customer', label: 'credit_sale' },
  collect:        { kind: 'receipt',  dir: 'in',   party: 'party',    label: 'collect' },
  credit_purchase:{ kind: 'purchase', dir: 'none', party: 'supplier', label: 'credit_purchase' },
  supplier_pay:   { kind: 'payment',  dir: 'out',  party: 'party',    label: 'supplier_pay' },
  expense:        { kind: 'payment',  dir: 'out',  party: 'expense',  label: 'expense' },
  bank_deposit:   { kind: 'contra',   dir: 'out',  party: null,       label: 'bank_deposit', needsBank: true },
  bank_withdraw:  { kind: 'contra',   dir: 'in',   party: null,       label: 'bank_withdraw', needsBank: true },
  drawings:       { kind: 'payment',  dir: 'out',  party: null,       label: 'drawings' },
  capital_in:     { kind: 'receipt',  dir: 'in',   party: null,       label: 'capital_in' },
  staff_advance:  { kind: 'payment',  dir: 'out',  party: 'staff',    label: 'staff_advance', cashOnly: true },
  generic:        { kind: null,       dir: null,   party: 'any',      label: 'generic' },       // Aaya: Dr cash/bank Cr account. Gaya: Dr account Cr cash/bank
  cash_short:     { kind: 'journal',  dir: 'out',  party: null,       label: 'cash_short', system: true },
  cash_excess:    { kind: 'journal',  dir: 'in',   party: null,       label: 'cash_excess', system: true },
  journal:        { kind: 'journal',  dir: 'none', party: null,       label: 'journal', ca: true },
};
export const PARTY_KINDS = { party: ['customer', 'supplier', 'staff', 'loan'], customer: ['customer'], supplier: ['supplier'], staff: ['staff'], expense: ['expense'] };
export const NOT_MONEY = ['customer', 'supplier', 'staff', 'expense', 'income', 'owner', 'loan'];

const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !isNaN(new Date(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
export { isDate };

// ctx = { accounts: { [id]: { id, kind, name } }, cashId, defaultBankId, salesId, purchasesId, capitalId, drawingsId, cashShortId, cashExcessId }
export function postEntry(input, ctx) {
  const def = TYPES[input.type];
  if (!def) bad('Unknown entry type');
  if (!isDate(input.date)) bad('Pick a valid date');
  const acc = (id, what) => { const a = ctx.accounts[Number(id)]; if (!a) bad(what + ' not found'); return a; };
  const line = (id, d, c) => ({ account_id: Number(id), debit: fromPaise(d), credit: fromPaise(c) });
  let voucher = { id: input.id || null, kind: def.kind, date: input.date, narration: clean(input.note, 200), mode: null, source: input.source || 'manual', source_ref: input.source_ref || null,
    bill_no: clean(input.bill_no, 40), bill_date: input.bill_date && isDate(input.bill_date) ? input.bill_date : null, photo_url: input.photo_url || null, is_ca_entry: false };

  // CA / manual journal: lines are given, must balance
  if (input.type === 'journal') {
    const L = Array.isArray(input.lines) ? input.lines : [];
    if (L.length < 2) bad('A journal needs at least two lines');
    let dr = 0, cr = 0; const entries = [];
    for (const l of L) {
      acc(l.account_id, 'Account'); const d = l.debit ? toPaise(l.debit) : 0, c = l.credit ? toPaise(l.credit) : 0;
      if ((d > 0) === (c > 0)) bad('Each journal line needs either a debit or a credit');
      if (d < 0 || c < 0) bad('Amounts cannot be negative');
      dr += d; cr += c; entries.push(line(l.account_id, d, c));
    }
    if (dr !== cr) bad('Debit and credit must be equal');
    return { voucher: { ...voucher, is_ca_entry: !!input.is_ca_entry }, entries };
  }

  const amt = toPaise(input.amount);
  if (amt <= 0) bad('Enter an amount above zero');
  if (amt > MAX_PAISE) bad('Amount is too large');
  const mode = input.mode || 'cash';
  if (!MODES.includes(mode)) bad('Choose cash, bank, UPI or cheque');

  const bankId = () => {
    const id = input.bank_id || ctx.defaultBankId; if (!id) bad('Add a bank account first');
    const a = acc(id, 'Bank account'); if (a.kind !== 'bank') bad('Choose a bank account'); return a.id;
  };
  const moneyId = (m) => (isCashMode(m) ? ctx.cashId : bankId());
  const needParty = () => {
    if (!input.party_id) bad(def.party === 'expense' ? 'Choose the expense head' : 'Choose the party');
    const a = acc(input.party_id, 'Party');
    if (def.party !== 'any' && !PARTY_KINDS[def.party].includes(a.kind)) bad(a.name + ' cannot be used for this entry');
    if (def.party === 'any' && !NOT_MONEY.includes(a.kind)) bad('Choose a party or head, not cash or bank');
    return a.id;
  };
  let dr, cr;
  switch (input.type) {
    case 'sale': voucher.mode = mode; dr = moneyId(mode); cr = ctx.salesId; break;
    case 'credit_sale': dr = needParty(); cr = ctx.salesId; break;
    case 'collect': voucher.mode = mode; dr = moneyId(mode); cr = needParty(); break;
    case 'credit_purchase': dr = ctx.purchasesId; cr = needParty(); break;
    case 'supplier_pay': voucher.mode = mode; dr = needParty(); cr = moneyId(mode); break;
    case 'expense': voucher.mode = mode; dr = needParty(); cr = moneyId(mode); break;
    case 'bank_deposit': voucher.mode = 'bank'; dr = bankId(); cr = ctx.cashId; break;
    case 'bank_withdraw': voucher.mode = 'cash'; dr = ctx.cashId; cr = bankId(); break;
    case 'drawings': voucher.mode = mode; dr = ctx.drawingsId; cr = moneyId(mode); break;
    case 'capital_in': voucher.mode = mode; dr = moneyId(mode); cr = ctx.capitalId; break;
    case 'staff_advance': voucher.mode = 'cash'; dr = needParty(); cr = ctx.cashId; break;
    case 'cash_short': dr = ctx.cashShortId; cr = ctx.cashId; voucher.mode = 'cash'; break;
    case 'cash_excess': dr = ctx.cashId; cr = ctx.cashExcessId; voucher.mode = 'cash'; break;
    case 'generic': {
      const dir = input.direction; if (dir !== 'in' && dir !== 'out') bad('Choose Aaya (in) or Gaya (out)');
      const other = needParty(); voucher.mode = mode; voucher.kind = dir === 'in' ? 'receipt' : 'payment';
      if (dir === 'in') { dr = moneyId(mode); cr = other; } else { dr = other; cr = moneyId(mode); } break;
    }
    default: bad('Unknown entry type');
  }
  if (!dr || !cr) bad('A required account is missing for this entry');
  if (dr === cr) bad('Both sides of the entry are the same account');
  return { voucher, entries: [line(dr, amt, 0), line(cr, 0, amt)] };
}

const clean = (t, n) => { const s = String(t ?? '').trim().slice(0, n); return s || null; };

// How one voucher looks in the rojmel: which column, how much cash and bank moved, and the other side's account.
// vEntries: [{account_id, debit, credit}], accounts: { [id]: { kind, name } }
export function lineView(vEntries, accounts) {
  let cash = 0, bank = 0; const others = [];
  for (const e of vEntries) {
    const a = accounts[e.account_id]; const net = toPaise(e.debit) - toPaise(e.credit);
    if (a.kind === 'cash') cash += net; else if (a.kind === 'bank') bank += net; else others.push({ ...a, id: e.account_id, net });
  }
  const move = cash !== 0 ? cash : bank;
  const side = move > 0 ? 'in' : move < 0 ? 'out' : (bank !== 0 ? (bank > 0 ? 'in' : 'out') : 'credit');
  const amount = cash !== 0 || bank !== 0 ? Math.max(Math.abs(cash), Math.abs(bank)) : Math.max(...vEntries.map((e) => toPaise(e.debit)));
  return { side, cash, bank, amount, others };
}

// Signed balance of an account from its entries; `natural` debit-normal accounts (assets, expenses) show debit − credit, the others credit − debit.
export const DEBIT_NATURE = ['asset', 'expense'];
export const balanceOf = (openingPaise, debitPaise, creditPaise, nature) => (DEBIT_NATURE.includes(nature) ? openingPaise + debitPaise - creditPaise : openingPaise + creditPaise - debitPaise);

// Day-close arithmetic
export function dayCloseDiff(expectedP, countedP) { const diff = countedP - expectedP; return { diff, type: diff === 0 ? null : diff > 0 ? 'cash_excess' : 'cash_short', amount: Math.abs(diff) }; }
export const DENOMS = [500, 200, 100, 50, 20, 10, 5, 2, 1];
export function countDenoms(d) { let t = 0; for (const k of DENOMS) { const n = Number(d?.[k] || 0); if (!Number.isInteger(n) || n < 0) bad('Counts must be whole numbers'); t += n * k * 100; } return t; }
