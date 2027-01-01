import { mergeReport, DEFAULT_REPORT } from './report.js';
// Pump types, their colour themes, and the per-pump settings the admin can change.
export const PUMP_TYPES = {
  IOCL:   { label: 'Indian Oil (IOCL)',        short: 'IndianOil', logo: '/logos/iocl.png', brand: '#e8590c', bar: ['#b4410a', '#f26f21'], accent: '#1b3f94' },
  BPCL:   { label: 'Bharat Petroleum (BPCL)',  short: 'BPCL',      logo: '/logos/bpcl.png', brand: '#0a7d3c', bar: ['#075c2b', '#0a9a49'], accent: '#fdb913' },
  HPCL:   { label: 'Hindustan Petroleum (HPCL)', short: 'HP',      logo: '/logos/hpcl.png', brand: '#0b3d91', bar: ['#082a66', '#1450c0'], accent: '#e11d2e' },
  JIOBP:  { label: 'Jio-bp',                   short: 'jio-bp',    brand: '#0b5ed7', bar: ['#083b8a', '#1d6fe0'], accent: '#facc15' },
  SHELL:  { label: 'Shell',                    short: 'Shell',     brand: '#c8102e', bar: ['#9b0d23', '#e5243b'], accent: '#fbce07' },
  NAYARA: { label: 'Nayara Energy',            short: 'Nayara',    brand: '#d9480f', bar: ['#9a3412', '#f97316'], accent: '#1d4ed8' },
  OTHER:  { label: 'Other / private',          short: '',          brand: '#0f7a3d', bar: ['#0b5f2f', '#13994d'], accent: '#18a857' },
};
export const FONTS = {
  system:  { label: 'Standard',  css: 'inherit' },
  serif:   { label: 'Serif',     css: 'Georgia, "Times New Roman", serif' },
  rounded: { label: 'Rounded',   css: '"Trebuchet MS", "Segoe UI", sans-serif' },
  mono:    { label: 'Typewriter', css: 'ui-monospace, Consolas, monospace' },
  bold:    { label: 'Heavy',     css: '"Arial Black", Impact, sans-serif' },
};
// The staff message: a short line shown in a fixed box at the bottom of the salesperson screen. At most 160 characters per language.
export const STAFF_MAX = 160;
export const DEFAULT_STAFF_TEXT = {
  en: 'I will be polite to every customer, give the correct quantity, and handle money honestly.',
  hi: 'हम हर ग्राहक से विनम्रता से बात करेंगे, सही मात्रा में ईंधन देंगे और पैसों का हिसाब ईमानदारी से रखेंगे।',
  mr: 'आम्ही प्रत्येक ग्राहकाशी नम्रपणे वागू, योग्य मापात इंधन देऊ आणि पैशांचा व्यवहार प्रामाणिकपणे करू.',
};
export function mergeStaffMessage(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}, t = r.text && typeof r.text === 'object' ? r.text : {};
  const one = (k) => { const v = typeof t[k] === 'string' ? t[k].replace(/\s+/g, ' ').trim() : ''; return v ? v.slice(0, STAFF_MAX) : DEFAULT_STAFF_TEXT[k]; };
  return { enabled: r.enabled !== false, language: ['en', 'mr', 'hi'].includes(r.language) ? r.language : 'mr', text: { en: one('en'), mr: one('mr'), hi: one('hi') } };
}
export const DEFAULT_SETTINGS = {
  type: 'OTHER',
  heading: '',               // centre of the top bar; empty = the pump's name
  heading_font: 'system',
  heading_color: '#ffffff',
  header_bg: '',             // empty = the type's colours
  logo_left: '',             // image (data URL); empty = the type's name as a badge
  logo_right: '',            // the firm's logo
  footer_text: '',
  footer_color: '#64748b',
  shift_hours: 12,                     // length of one shift: 6, 8, 12 or 24 hours (sets how many shifts a day)
  phone: '', email: '', address: '',   // printed at the top right of the PDF report (the letterhead)
  village: '', taluka: '', district: '', state: '',   // the place line under the pump's name in the top band
  features: { extras: true, whatsapp: true, pdf: true },
  calc: { big_jump: 3000 },
  report: DEFAULT_REPORT,     // layout of the PDF shift report
  staff_message: mergeStaffMessage(null),
};
// The left (oil company) logo: the one uploaded, else the company's own logo, else none (the name shows as a badge)
export const placeLine = (s) => [s.village, s.taluka, s.district].map((x) => String(x || '').trim()).filter(Boolean).join(', ');       // empty = the line is hidden
export const leftLogo = (s) => s.logo_left || (PUMP_TYPES[s.type] && PUMP_TYPES[s.type].logo) || '';
const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? v : d);
const str = (v, n) => String(v ?? '').slice(0, n);
const img = (v) => { const s = String(v || ''); return /^data:image\/(png|jpe?g|webp|svg\+xml);base64,[a-z0-9+/=]+$/i.test(s) && s.length <= 260000 ? s : ''; };
// Always returns a complete, safe settings object (bad or missing values fall back to the defaults).
export function mergeSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}, f = r.features || {}, c = r.calc || {}, D = DEFAULT_SETTINGS;
  const bj = Number(c.big_jump);
  return {
    type: PUMP_TYPES[r.type] ? r.type : D.type,
    heading: str(r.heading, 60), heading_font: FONTS[r.heading_font] ? r.heading_font : D.heading_font,
    heading_color: hex(r.heading_color, D.heading_color), header_bg: r.header_bg ? hex(r.header_bg, '') : '',
    logo_left: img(r.logo_left), logo_right: img(r.logo_right),
    footer_text: str(r.footer_text, 140), footer_color: hex(r.footer_color, D.footer_color),
    shift_hours: [6, 8, 12, 24].includes(Number(r.shift_hours)) ? Number(r.shift_hours) : D.shift_hours,
    phone: str(r.phone, 40), email: str(r.email, 80), address: str(r.address, 160),
    village: str(r.village, 40), taluka: str(r.taluka, 40), district: str(r.district, 40), state: str(r.state, 40),
    features: { extras: f.extras !== false, whatsapp: f.whatsapp !== false, pdf: f.pdf !== false },
    report: mergeReport(r.report),
    staff_message: mergeStaffMessage(r.staff_message),
    calc: { big_jump: Number.isFinite(bj) && bj >= 100 && bj <= 100000 ? Math.round(bj) : D.calc.big_jump },
  };
}
// CSS variables for the colour theme of a pump type
export function themeVars(s) {
  const t = PUMP_TYPES[s.type] || PUMP_TYPES.OTHER;
  const bg = s.header_bg || null;
  return { '--brand': t.brand, '--brand-2': t.bar[1], '--bar-1': bg || t.bar[0], '--bar-2': bg || t.bar[1],
    '--brand-700': `color-mix(in srgb, ${t.brand} 78%, black)`, '--brand-50': `color-mix(in srgb, ${t.brand} 11%, white)`, '--brand-100': `color-mix(in srgb, ${t.brand} 24%, white)`, '--accent': t.accent };
}
