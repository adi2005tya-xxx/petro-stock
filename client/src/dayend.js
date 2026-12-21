import { PUMP_NAME } from './config.js';

const IST = 'Asia/Kolkata';
const dateOf = (t) => new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: IST });
const timeOf = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: IST });
const rs = (n) => 'Rs. ' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const lit = (n) => (Math.round(Number(n) * 10) / 10).toString();
const MON = ['जानेवारी','फेब्रुवारी','मार्च','एप्रिल','मे','जून','जुलै','ऑगस्ट','सप्टेंबर','ऑक्टोबर','नोव्हेंबर','डिसेंबर'];
const FUEL = { petrol: 'पेट्रोल', diesel: 'डिझेल' };
const mrDate = (t) => { const p = new Date(new Date(t).toLocaleString('en-US', { timeZone: IST })); return `${p.getDate()} ${MON[p.getMonth()]} ${p.getFullYear()}`; };
const b = (t) => '*' + t + '*';                                   // bold in WhatsApp

// WhatsApp wants the number with country code and digits only; a 10-digit Indian number gets 91 in front.
export function waNumber(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = '91' + d;
  return d.length >= 11 ? d : null;
}

// The statement sent to a customer: Marathi (Devanagari) first, then English. The date and every amount are bold.
export function message(c, pump) {
  const shop = pump || PUMP_NAME;
  const mr = [], en = [];
  for (const e of c.entries) {
    const when = `${b(dateOf(e.created_at))} ${timeOf(e.created_at)}`, mwhen = `दिनांक ${b(mrDate(e.created_at))}, ${timeOf(e.created_at)} रोजी`;
    if (e.kind === 'debt') {
      const fuel = String(e.fuel || 'fuel').toLowerCase(), litres = e.litres ? ` (${lit(e.litres)} L)` : '';
      mr.push(`${mwhen} आपण ${b('₹' + Number(e.amount).toLocaleString('en-IN', { maximumFractionDigits: 2 }))} चे ${FUEL[fuel] || 'इंधन'}${e.litres ? ` (${lit(e.litres)} लिटर)` : ''} उधारीवर घेतले आहे.`);
      en.push(`On ${when} you took ${fuel} worth ${b(rs(e.amount))}${litres}.`);
    } else {
      mr.push(`${mwhen} आपण ${b('₹' + Number(e.amount).toLocaleString('en-IN', { maximumFractionDigits: 2 }))} जमा केले आहेत (${e.method === 'cash' ? 'रोख' : 'ऑनलाइन'}).`);
      en.push(`On ${when} we received your payment of ${b(rs(e.amount))} (${e.method}).`);
    }
  }
  const owes = c.balance > 0, adv = c.balance < 0, rup = (n) => b('₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }));
  const mrTotal = owes ? `आपली एकूण बाकी रक्कम ${rup(c.balance)} आहे.` : adv ? `आपले ${rup(-c.balance)} आगाऊ जमा आहेत.` : 'आपली कोणतीही रक्कम बाकी नाही.';
  const enTotal = owes ? `Your total balance is ${b(rs(c.balance))}.` : adv ? `You have an advance of ${b(rs(-c.balance))} with us.` : 'You have no balance due.';
  return [
    'नमस्कार,', ...mr, mrTotal, '', 'धन्यवाद.', shop, 'आपला दिवस शुभ जावो.',
    '', '-----', '',
    'Hello,', ...en, enTotal, '', 'Thank you.', shop, 'Have a great day.',
  ].join('\n');
}
