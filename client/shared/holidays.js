// Bank closing days and festivals. The list itself is DATA (by state and year, kept in the database and edited by the admin and the owner);
// this file only holds the rules that work on it. Sundays and the 2nd and 4th Saturdays are bank closed by themselves.
export const nthOfMonth = (date) => Math.ceil(Number(date.slice(8)) / 7);                              // 1..5: the 2nd Saturday is the Saturday with nth = 2
export const dowOf = (date) => new Date(date + 'T00:00:00Z').getUTCDay();
export const addDays = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);

// items: [{ date, name: { en, hi, mr }, bank, festival, may_change }]
export const itemsOn = (date, items) => (items || []).filter((h) => h.date === date);
export function bankReason(date, items) {
  const dow = dowOf(date), nth = nthOfMonth(date);
  const listed = itemsOn(date, items).filter((h) => h.bank);
  if (listed.length) return { kind: 'holiday', names: listed.map((h) => h.name), may_change: listed.some((h) => h.may_change) };
  if (dow === 0) return { kind: 'sunday' };
  if (dow === 6 && (nth === 2 || nth === 4)) return { kind: nth === 2 ? 'sat2' : 'sat4' };
  return null;
}
export const isBankClosed = (date, items) => !!bankReason(date, items);
export const dayKind = (date, items) => ({ bank: isBankClosed(date, items), named: itemsOn(date, items).some((h) => h.bank), festival: itemsOn(date, items).some((h) => h.festival && !h.bank) || itemsOn(date, items).some((h) => h.festival) });

// A reminder about the bank: deposit, cheque, bank (English, Hindi, Marathi)
const BANK = /(\bbank|deposit|cheque|check\b|\bcash in\b|बैंक|बँक|जमा|भरणा|चेक|धनादेश)/i;
export const isBankTopic = (...texts) => BANK.test(texts.filter(Boolean).join(' '));
// When the chosen day is bank closed: the previous open bank day; if that is already past, the next open one. Never applied by itself.
export function suggestBankDay(date, items, today) {
  if (!isBankClosed(date, items)) return null;
  for (let i = 1; i < 15; i++) { const d = addDays(date, -i); if (d >= today && !isBankClosed(d, items)) return d; if (d < today) break; }
  for (let i = 1; i < 15; i++) { const d = addDays(date, i); if (d >= today && !isBankClosed(d, items)) return d; }
  return null;
}

// A daily bank reminder ("Deposit cash in bank") is not shown on a bank closed day; it shows again on the next open day.
export const hideOnClosedDay = (r, today, items) => r.repeat === 'daily' && isBankTopic(r.title, r.note) && isBankClosed(today, items) && r.due_date <= today;
