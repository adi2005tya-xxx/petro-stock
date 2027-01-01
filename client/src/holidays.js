import { useEffect, useState } from 'react';
import { api } from './api.js';
import { lang, tr } from './i18n.js';
export { bankReason, isBankClosed, suggestBankDay, isBankTopic, dayKind, itemsOn, addDays, hideOnClosedDay } from '../shared/holidays.js';

// the holiday list of a year as the pump sees it: { year, listed, items }
export function useHolidayYear(year) {
  const [d, setD] = useState(null);
  useEffect(() => { let stop = false; setD(null); if (!year) return undefined; api('rates?hol=' + year).then((x) => { if (!stop) setD(x); }).catch(() => { if (!stop) setD({ year, listed: true, items: [] }); }); return () => { stop = true; }; }, [year]);
  return d;
}
export const holName = (n) => (n && (n[lang()] || n.en)) || '';
// why banks are closed on a day, in words
export function whyClosed(r) {
  if (!r) return '';
  if (r.kind === 'sunday') return tr('hol.sunday'); if (r.kind === 'sat2') return tr('hol.sat2'); if (r.kind === 'sat4') return tr('hol.sat4');
  return r.names.map(holName).join(', ') + (r.may_change ? ' ' + tr('hol.mayChange') : '');
}
