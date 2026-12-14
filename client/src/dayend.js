import { inr } from './api.js';
import { PUMP_NAME } from './config.js';

const time = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

// WhatsApp wants the number with country code and digits only; a 10-digit Indian number gets 91 in front.
export function waNumber(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = '91' + d;
  return d.length >= 11 ? d : null;
}

export function message(c) {
  const lines = c.entries.map((e) => e.kind === 'debt'
    ? `• ${time(e.created_at)}  ${e.fuel || 'Fuel'} ${e.litres ? e.litres + ' L ' : ''}= ${inr(e.amount)} (credit)${e.note ? ' - ' + e.note : ''}`
    : `• ${time(e.created_at)}  Payment received ${inr(e.amount)} (${e.method})${e.note ? ' - ' + e.note : ''}`);
  return [`Hello ${c.name},`, `Your transactions at ${PUMP_NAME} today:`, ...lines, '',
    `Today's credit: ${inr(c.debt)}`, c.paid ? `Today's payments: ${inr(c.paid)}` : null,
    c.balance > 0 ? `*Total due: ${inr(c.balance)}*` : c.balance < 0 ? `Advance with us: ${inr(-c.balance)}` : 'No balance due.', '', 'Thank you.']
    .filter((l) => l !== null).join('\n');
}

