import { PUMP_NAME } from './config.js';

const IST = 'Asia/Kolkata';
const dateOf = (t) => new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: IST });
const timeOf = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: IST });
const rs = (n) => 'Rs. ' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const rup = (n) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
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

// The link that opens a WhatsApp chat. Each phone can choose which app: the phone's own choice (wa.me), WhatsApp, or WhatsApp Business.
// (A web page cannot see which app is installed, so a phone that only has WhatsApp Business is set to "Business" once in Settings.)
const WA_KEY = 'wa-app-v1';
export const waApp = () => { try { const v = localStorage.getItem(WA_KEY); return ['personal', 'business'].includes(v) ? v : 'auto'; } catch { return 'auto'; } };
export const setWaApp = (v) => { try { if (v === 'auto') localStorage.removeItem(WA_KEY); else localStorage.setItem(WA_KEY, v); } catch { /* ignore */ } };
export function waUrl(num, text, { app = waApp(), ua = typeof navigator !== 'undefined' ? navigator.userAgent : '' } = {}) {
  const n = String(num || '').replace(/\D/g, ''), t = text ? encodeURIComponent(text) : '';
  const web = 'https://wa.me/' + n + (t ? '?text=' + t : '');
  if (app === 'auto') return web;
  const q = (n ? 'phone=' + n : '') + (t ? (n ? '&' : '') + 'text=' + t : '');
  if (/Android/i.test(ua)) return 'intent://send/?' + q + '#Intent;scheme=whatsapp;package=' + (app === 'business' ? 'com.whatsapp.w4b' : 'com.whatsapp') + ';S.browser_fallback_url=' + encodeURIComponent(web) + ';end';
  if (/iPhone|iPad|iPod/i.test(ua)) return (app === 'business' ? 'whatsapp-business://send?' : 'whatsapp://send?') + q;
  return web;                                                                                  // a computer: WhatsApp Web / Desktop takes both
}

// ---- message templates: the owner designs the wording; {name} placeholders are filled in for each customer.
// (The customer's total balance is not offered: the pump is still moving over from paper records, so old credit is not in the app.)
export const PLACEHOLDERS = {
  statement: [['customer', 'The customer’s name'], ['pump', 'Your pump’s name'], ['date', 'Today’s date'], ['entries', 'Every entry of the shift, one per line'], ['credit_total', 'Total credit in this message'], ['paid_total', 'Total payments in this message']],
  payment: [['customer', 'The customer’s name'], ['pump', 'Your pump’s name'], ['amount', 'Amount received, like ₹500'], ['method', 'cash or online'], ['date', 'Date of the payment'], ['time', 'Time of the payment'], ['note', 'The note typed with the payment, if any']],
};
export const fillTemplate = (body, vars) => String(body || '').replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? vars[k] : m));
const entryLine = (e) => (e.kind === 'debt'
  ? `• ${dateOf(e.created_at)}, ${timeOf(e.created_at)} – ${String(e.fuel || 'Fuel')}${e.litres ? ` ${lit(e.litres)} L` : ''} – ${rup(e.amount)} (credit)`
  : `• ${dateOf(e.created_at)}, ${timeOf(e.created_at)} – ${rup(e.amount)} received (${e.method})`);
const statementVars = (c, shop) => ({
  customer: c.name, pump: shop || PUMP_NAME, date: dateOf(Date.now()), entries: c.entries.map(entryLine).join('\n'),
  credit_total: rup(c.entries.filter((e) => e.kind === 'debt').reduce((a, e) => a + Number(e.amount), 0)), paid_total: rup(c.entries.filter((e) => e.kind !== 'debt').reduce((a, e) => a + Number(e.amount), 0)),
});
const paymentVars = (e, name, shop) => ({ customer: name, pump: shop || PUMP_NAME, amount: rup(e.amount), method: e.method === 'cash' ? 'cash' : 'online', date: dateOf(e.created_at), time: timeOf(e.created_at), note: e.note || '' });

// The text an owner pastes into an AI chat together with their own message: it comes back as a ready template.
export function aiPrompt(kind) {
  const list = PLACEHOLDERS[kind].map(([k, d]) => `{${k}}  = ${d}`).join('\n');
  const what = kind === 'payment' ? 'a WhatsApp message a petrol pump sends to a customer after receiving a payment from them' : 'a WhatsApp message a petrol pump sends to a customer listing the credit fuel they took (and payments they made)';
  return `I run a petrol pump. I want a template for ${what}.\n\nRewrite my message below as a ready template. Use ONLY these placeholders, exactly as written with curly brackets, wherever the customer's or pump's details should come in:\n${list}\n\nRules:\n- Keep any language I write in (Marathi, Hindi or English). Do not translate unless I ask.\n- Use *star* around words to make them bold in WhatsApp. No other formatting, no headings, no tables, no emojis unless my message has them.\n- Do not invent facts, amounts or placeholders that are not in the list.\n- Do not mention the customer's total balance.\n- Reply with only the finished template, nothing else.\n\nMy message:\n[paste your message here]`;
}
export const SAMPLE = {
  statement: { name: 'Ramesh Patil', entries: [{ kind: 'debt', fuel: 'Petrol', litres: 5.6, amount: 2000, created_at: '2026-12-21T13:15:00Z' }, { kind: 'payment', method: 'cash', amount: 500, created_at: '2026-12-21T14:05:00Z' }] },
  payment: { entry: { amount: 500, method: 'cash', note: '', created_at: '2026-12-21T14:05:00Z' }, name: 'Ramesh Patil' },
};

// The statement sent to a customer. With a template: the owner's wording. Without: Marathi (Devanagari) first, then English; the date and every amount are bold.
export function message(c, pump, tpl) {
  const shop = pump || PUMP_NAME;
  if (tpl) return fillTemplate(tpl, statementVars(c, shop));
  const mr = [], en = [];
  for (const e of c.entries) {
    const when = `${b(dateOf(e.created_at))} ${timeOf(e.created_at)}`, mwhen = `दिनांक ${b(mrDate(e.created_at))}, ${timeOf(e.created_at)} रोजी`;
    if (e.kind === 'debt') {
      const fuel = String(e.fuel || 'fuel').toLowerCase(), litres = e.litres ? ` (${lit(e.litres)} L)` : '';
      mr.push(`${mwhen} आपण ${b(rup(e.amount))} चे ${FUEL[fuel] || 'इंधन'}${e.litres ? ` (${lit(e.litres)} लिटर)` : ''} उधारीवर घेतले आहे.`);
      en.push(`On ${when} you took ${fuel} worth ${b(rs(e.amount))}${litres}.`);
    } else {
      mr.push(`${mwhen} आपण ${b(rup(e.amount))} जमा केले आहेत (${e.method === 'cash' ? 'रोख' : 'ऑनलाइन'}).`);
      en.push(`On ${when} we received your payment of ${b(rs(e.amount))} (${e.method}).`);
    }
  }
  return ['नमस्कार,', ...mr, '', 'धन्यवाद.', shop, 'आपला दिवस शुभ जावो.', '', '-----', '', 'Hello,', ...en, '', 'Thank you.', shop, 'Have a great day.'].join('\n');
}

// "Payment received" message, sent by the owner after recording cash from a customer
export function paymentMessage(e, name, pump, tpl) {
  const shop = pump || PUMP_NAME;
  if (tpl) return fillTemplate(tpl, paymentVars(e, name, shop));
  const when = `${b(dateOf(e.created_at))} ${timeOf(e.created_at)}`, mwhen = `दिनांक ${b(mrDate(e.created_at))}, ${timeOf(e.created_at)} रोजी`;
  return [`नमस्कार ${name},`, `${mwhen} आपण ${b(rup(e.amount))} जमा केले आहेत (${e.method === 'cash' ? 'रोख' : 'ऑनलाइन'}).`, '', 'धन्यवाद.', shop, '', '-----', '', `Hello ${name},`, `On ${when} we received your payment of ${b(rs(e.amount))} (${e.method}).`, '', 'Thank you.', shop].join('\n');
}
