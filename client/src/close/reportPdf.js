import { SHIFT_NAMES } from '../config.js';
import { dataUrl } from './pdf.js';
import { person } from './fmt.js';
import { installFonts } from './pdfFonts.js';

// The shift report as a PDF: A4 portrait, 15 mm left / right, 14 mm top, 12 mm bottom. Inter (the ₹ sign prints), no coloured fills, prints well in black and white.
// Order: header, summary box, tank readings, meters, credit beside cash to collect, signatures at the foot of the last page, a footer on every page.
const MM = 72 / 25.4;
const INK = [17, 17, 17], LABEL = [75, 85, 99], ROW = [209, 213, 219], BOX = [156, 163, 175];
const grp = (n, lo, hi) => Number(n).toLocaleString('en-IN', { minimumFractionDigits: lo, maximumFractionDigits: hi });
const money = (n) => (n == null || n === '' ? '' : grp(n, 2, 2));
const lit = (n) => (n == null ? '' : grp(n, 0, 3));
const lit1 = (n) => (n == null ? '' : grp(n, 0, 1));
const when = (t) => { if (!t) return ''; const d = new Date(t); return `${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })}`; };
const DEVA = /[ऀ-ॿ]/;

// Shifts closed by older versions of the app can lack some parts of the summary: fill in what is missing so the PDF can always be made
const zero = () => ({ litres: 0, amount: 0 });
function complete(s, meta) {
  const t = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  return { ...s, shift: s.shift || meta.shift || { date: t, no: '' }, totals: { sales: 0, debt: 0, fuel: 0, extras: 0, ...(s.totals || {}) },
    fuelTotals: { Petrol: zero(), Diesel: zero(), ...(s.fuelTotals || {}) }, stock: s.stock || [], meters: s.meters || [], workers: s.workers || [],
    extras: { items: [], total: 0, ...(s.extras || {}) }, debt: { customers: [], Petrol: zero(), Diesel: zero(), total: 0, ...(s.debt || {}) } };
}

import { assignRows } from './assign.js';
export async function makeCleanPdf(s0, meta = {}) {
  const s = complete(s0, meta);
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  // meta.into = { doc } builds several shifts into ONE file: the next shift starts on a new page of the same document
  let doc = meta.into && meta.into.doc; if (doc) doc.addPage(); else { doc = new jsPDF({ unit: 'pt', format: 'a4' }); if (meta.into) meta.into.doc = doc; }
  const startPage = doc.getNumberOfPages();
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const ML = 15 * MM, MT = 14 * MM, MB = 12 * MM, CW = W - 2 * ML, GAP = 5 * MM, LIMIT = H - MB - 24;
  const entries = s.debt.entries || s.debt.customers.flatMap((c) => ['Petrol', 'Diesel'].filter((f) => c[f] && c[f].amount).map((f) => ({ name: c.name, fuel: f, litres: c[f].litres, amount: c[f].amount })));
  const names = [meta.pumpName, ...s.meters.map((m) => m.worker), ...s.workers.map((w) => w.name), ...entries.map((e) => e.name), person(meta.lockedBy), meta.confirmedBy];
  const hasDeva = names.some((n) => n && DEVA.test(String(n)));
  const fonts = await installFonts(doc, hasDeva);
  const F = fonts ? 'Inter' : 'helvetica', R = fonts ? '₹' : 'INR ';
  const fontFor = (t) => (fonts && hasDeva && DEVA.test(String(t)) ? 'NotoDeva' : F);
  const text = (t, x, y, { size = 9.5, bold = false, color = INK, align = 'left' } = {}) => { doc.setFont(fontFor(t), bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(...color); doc.text(String(t), x, y, { align }); };
  const line = (x1, y, x2, w, c) => { doc.setDrawColor(...c); doc.setLineWidth(w); doc.line(x1, y, x2, y); };
  let y = MT;
  const newPage = () => { doc.addPage(); y = MT; };
  const ensure = (h) => { if (y + h > LIMIT) newPage(); };

  // ---- 1. header: logo and pump name on the left, date and shift on the right, one black line under it
  const logo = await dataUrl(meta.logos && meta.logos.left);
  let tx = ML; const LOGO = 12 * MM;
  if (logo) { try { const p = doc.getImageProperties(logo), k = Math.min(LOGO / p.width, LOGO / p.height); doc.addImage(logo, /png/i.test(logo.slice(0, 20)) ? 'PNG' : 'JPEG', ML, y + (LOGO - p.height * k) / 2, p.width * k, p.height * k); tx = ML + LOGO + 9; } catch { /* no logo */ } }
  const sn = SHIFT_NAMES && SHIFT_NAMES[s.shift.no] ? ` · ${SHIFT_NAMES[s.shift.no]}` : '';
  const d = new Date(s.shift.date + 'T00:00:00');
  const dateText = `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })} ${d.getFullYear()}`;
  text(meta.pumpName || 'Petrol pump', tx, y + 13, { size: 15, bold: true });
  text('Shift report', tx, y + 26, { size: 9.5, color: LABEL });
  const c = meta.contact || {}, contact = [c.phone, c.email, c.address].filter(Boolean).join('  ·  ');
  if (contact) text(contact, tx, y + 38, { size: 8.5, color: LABEL });
  text(dateText, W - ML, y + 13, { size: 11, bold: true, align: 'right' });
  text(`Shift ${s.shift.no}${sn}`, W - ML, y + 26, { size: 9.5, color: LABEL, align: 'right' });
  y += Math.max(LOGO, contact ? 44 : 30) + 8; line(ML, y, W - ML, 1, INK); y += GAP;

  // ---- 2. summary box: five equal columns
  const cash = s.workers.reduce((a, w) => a + (w.collection || 0), 0);
  const stats = [['Total sales', R + money(s.totals.sales)], ['Credit given', R + money(s.totals.debt)], ['Cash to collect', R + money(cash)], ['Petrol sold', lit(s.fuelTotals.Petrol.litres) + ' L'], ['Diesel sold', lit(s.fuelTotals.Diesel.litres) + ' L']];
  const PAD = 3 * MM, boxH = PAD * 2 + 25, cw = CW / stats.length;
  doc.setDrawColor(...BOX); doc.setLineWidth(0.5); doc.rect(ML, y, CW, boxH);
  stats.forEach(([l, v], i) => { text(l, ML + i * cw + PAD, y + PAD + 7, { size: 8.5, color: LABEL }); text(v, ML + i * cw + PAD, y + PAD + 22, { size: 11.5, bold: true }); });
  y += boxH + GAP;

  // ---- tables: a header row, 0.5 pt grey lines between rows, a black line above a total
  function table({ head, body, right = [], widths, totals = [], subs = [], greyRows = [], nozzleSize, left = ML, rightMargin = ML, width }) {
    autoTable(doc, {
      startY: y, head: [head], body, theme: 'plain', margin: { left, right: rightMargin, top: MT, bottom: H - LIMIT }, tableWidth: width || CW,
      styles: { font: F, fontSize: 9.5, textColor: INK, cellPadding: { top: 3.6, bottom: 3.6, left: 3, right: 3 }, lineWidth: 0, overflow: 'linebreak', valign: 'middle' },
      headStyles: { font: F, fontStyle: 'bold', fontSize: 9, textColor: LABEL, fillColor: false },
      columnStyles: Object.fromEntries(head.map((_, i) => [i, { halign: right.includes(i) ? 'right' : 'left', ...(widths && widths[i] ? { cellWidth: widths[i] } : {}) }])),
      showHead: 'everyPage', rowPageBreak: 'avoid',
      didParseCell: (h) => {
        if (h.section === 'body' && (totals.includes(h.row.index) || subs.includes(h.row.index))) h.cell.styles.fontStyle = 'bold';
        if (h.section === 'head') h.cell.styles.halign = right.includes(h.column.index) ? 'right' : 'left';
        if (h.section === 'body' && greyRows.includes(h.row.index)) h.cell.styles.textColor = LABEL;
        if (nozzleSize && h.section === 'body' && h.column.index === 0) h.cell.styles.fontSize = nozzleSize;
        if (fonts && hasDeva && DEVA.test(h.cell.text.join(''))) h.cell.styles.font = 'NotoDeva';
      },
      didDrawCell: (h) => {
        const k = h.cell;
        if (h.section === 'head') line(k.x, k.y + k.height, k.x + k.width, 0.75, INK);
        else { line(k.x, k.y + k.height, k.x + k.width, 0.5, ROW); if (totals.includes(h.row.index)) line(k.x, k.y, k.x + k.width, 0.75, INK); }
      },
    });
    return doc.lastAutoTable.finalY;
  }
  // a heading always sits directly above its own table (2 mm), never alone at the foot of a page
  const heading = (title, extra) => {
    ensure(80);
    text(title, ML, y + 10.5, { size: 10.5, bold: true });
    if (extra) { doc.setFont(F, 'bold'); doc.setFontSize(10.5); text(extra, ML + doc.getTextWidth(title) + 4, y + 10.5, { size: 9, color: LABEL }); }
    y += 10.5 + 2 * MM;
  };

  // ---- 3. tank readings
  const asg = assignRows(s);
  const tankW = asg.rows.length ? Math.round(CW * 0.75) - 8 : CW;                          // tank readings 75%, the workers 25% beside them
  const y0 = y; heading('Tank readings'); const yh = y;
  const yt = table({ head: ['Tank', 'Reading', 'Stock'], right: [1, 2], widths: [tankW - 200, 100, 100], width: tankW, rightMargin: W - ML - tankW,
    body: s.stock.map((t) => [t.label || t.fuel, t.dip != null ? Number(t.dip).toFixed(1) + ' cm' : '', t.litres != null ? lit1(t.litres) + ' L' : '']) });
  let yEnd = yt;
  if (asg.rows.length) {
    const wx = ML + Math.round(CW * 0.75) + 8, ww = CW - Math.round(CW * 0.75) - 8;
    text('Workers', wx, y0 + 10.5, { size: 10.5, bold: true }); y = yh;
    yEnd = Math.max(yt, table({ head: asg.mode === 'machine' ? ['Machine', 'Worker'] : ['Name', 'Product'], widths: [Math.round(ww * 0.5), Math.round(ww * 0.5)], width: ww, left: wx, rightMargin: ML, body: asg.rows }));
  }
  y = yEnd + GAP;

  // ---- 4. meters (a "Total <fuel>" row when a fuel has two or more nozzles)
  // each salesperson gets a short code (two letters, longer only if two codes would be the same); the codes are explained under the table
  const people = [...new Set(s.meters.flatMap((m) => (m.segments && m.segments.length > 1 ? m.segments.map((g) => g.name) : [m.worker])).filter(Boolean))];
  const short = {}, used = new Set();
  for (const nm of people) {
    const words = String(nm).trim().split(/s+/), flat = words.join('');
    let n = 2, c = words.length > 1 ? words.map((w) => w[0]).join('').slice(0, 3) : flat.slice(0, 2);
    if (c.length < 2) c = flat.slice(0, 2);
    while (used.has(c.toLowerCase()) && n < flat.length) { n += 1; c = words.length > 1 ? words[0].slice(0, n - 1) + words.slice(1).map((w) => w[0]).join('') : flat.slice(0, n); }
    used.add(c.toLowerCase()); short[nm] = c.charAt(0).toUpperCase() + c.slice(1);
  }
  const mrows = [], subs = [], unusedRows = []; let sum = 0;
  for (const f of [...new Set(s.meters.map((m) => m.fuel))]) {
    const rows = s.meters.filter((m) => m.fuel === f);
    for (const m of rows) {
      if (m.unused) { unusedRows.push(mrows.length); mrows.push([(m.machine_name ? m.machine_name + ' · ' : '') + m.label, 'Not in use', '—', '—', '—', '—', '—', '—']); continue; }
      const bad = m.opening != null && m.closing != null && m.closing < m.opening && !m.reset;
      const who = m.segments && m.segments.length > 1 ? m.segments.map((g) => short[g.name] || g.name).join('→') : (short[m.worker] || m.worker || '–');
      mrows.push([(m.machine_name ? m.machine_name + ' · ' : '') + m.label + (m.reset ? ' (meter reset)' : '') + (bad ? ' (closing lower than opening)' : ''), who, lit(m.opening), lit(m.closing), m.test ? lit(m.test) : '—', lit(m.litres), money(m.rate), money(m.amount)]);
    }
    const ft = s.fuelTotals[f] || zero(); sum += Number(ft.amount) || 0;
    if (rows.length >= 2) { subs.push(mrows.length); mrows.push([`Total ${f}`, '', '', '', rows.reduce((a, m) => a + (m.test || 0), 0) ? lit(rows.reduce((a, m) => a + (m.test || 0), 0)) : '—', lit(ft.litres), '', money(ft.amount)]); }
  }
  mrows.push(['Total', '', '', '', '', '', '', R + money(sum)]);
  heading('Meters');
  y = table({ head: ['Nozzle', 'By', 'Opening', 'Closing', 'Testing (L)', 'Sold (L)', 'Rate', 'Amount'], right: [2, 3, 4, 5, 6, 7], widths: [88, 34, 76, 76, 54, 50, 40, CW - 418], totals: [mrows.length - 1], subs, greyRows: unusedRows, nozzleSize: 8.5, body: mrows }) + 6;
  if (people.length) { doc.setFontSize(8.5); const note = doc.splitTextToSize(people.map((nm) => `${short[nm]} = ${nm}`).join('   ·   '), CW); note.forEach((ln, i) => text(ln, ML, y + 8 + i * 10.5, { size: 8.5, color: LABEL })); y += 4 + note.length * 10.5; }
  const testTot = ['Petrol', 'Diesel'].map((f) => [f, s.meters.filter((m) => m.fuel === f).reduce((a, m) => a + (m.test || 0), 0)]).filter((x) => x[1] > 0);
  if (testTot.length) { text('Testing: ' + testTot.map(([f, l]) => `${f} ${lit(l)} L`).join('  ·  '), ML, y + 8, { size: 8.5, color: LABEL }); y += 12; }
  y += GAP - 6;

  // ---- 5. credit (left) beside cash to collect (right)
  const gap = 8 * MM, LW = (CW - gap) * 0.43, RW = CW - gap - LW, RX = ML + LW + gap;
  const real = entries.filter((e) => !e.testing), by = [...new Set(entries.map((e) => e.by).filter(Boolean))];
  ensure(60 + Math.max((entries.length + 3) * 20, (s.workers.length + 2) * 20 + 50));
  const top = y;
  text('Credit', ML, y + 10.5, { size: 10.5, bold: true });
  if (real.length) { doc.setFont(F, 'bold'); doc.setFontSize(10.5); text(`· ${real.length} entr${real.length === 1 ? 'y' : 'ies'}${by.length ? ' by ' + by.join(', ') : ''}`, ML + doc.getTextWidth('Credit') + 4, y + 10.5, { size: 9, color: LABEL }); }
  text('Cash to collect', RX, y + 10.5, { size: 10.5, bold: true });
  y = top + 10.5 + 2 * MM;
  let leftEnd;
  if (entries.length) {
    leftEnd = table({ head: ['Customer', 'Fuel', 'Amount'], right: [2], widths: [LW - 112, 50, 62], width: LW, rightMargin: W - ML - LW, totals: [entries.length],
      body: [...entries.map((e) => [e.name, e.fuel || '', money(e.amount)]), ['Total', '', R + money(s.debt.total)]] });
    const fuels = ['Petrol', 'Diesel'].filter((f) => s.debt[f] && s.debt[f].amount); leftEnd += 11;
    if (fuels.length) { text(fuels.map((f) => `${f} ${R}${money(s.debt[f].amount)}`).join('  ·  '), ML, leftEnd, { size: 8.5, color: LABEL }); leftEnd += 6; }
  } else { text('No credit given this shift.', ML, y + 10, { size: 9.5, color: LABEL }); leftEnd = y + 18; }
  const credTotal = s.workers.reduce((a, w) => a + (w.credit || 0), 0), minus = (v) => ((v || 0) > 0 ? '−' + money(v) : money(0));
  const wr = s.workers.map((w) => [w.name, money(w.sales), minus(w.credit), money(w.collection)]);
  wr.push(['Total', money(s.workers.reduce((a, w) => a + (w.sales || 0), 0)), minus(credTotal), R + money(cash)]);
  let rightEnd = table({ head: ['Salesperson', 'Sales', 'Credit', 'Collect'], right: [1, 2, 3], widths: [RW - 192, 62, 62, 68], width: RW, left: RX, totals: [wr.length - 1], body: wr });
  rightEnd += 4 * MM;
  doc.setDrawColor(...BOX); doc.setLineWidth(0.5); doc.rect(RX, rightEnd, RW, 26);
  text('Cash received', RX + 8, rightEnd + 16.5, { size: 9.5, color: LABEL }); text(R + ' ____________', RX + RW - 8, rightEnd + 16.5, { size: 9.5, align: 'right' });
  y = Math.max(leftEnd, rightEnd + 26) + GAP;

  // ---- remarks: anything unusual found when the shift was closed, in red
  if (s.remarks && s.remarks.length) {
    const RED = [185, 28, 28], lines = s.remarks.flatMap((r) => doc.splitTextToSize('• ' + r, CW));
    ensure(18 + lines.length * 11 + 70); text('Remarks', ML, y + 10, { size: 9.5, bold: true, color: RED });
    lines.forEach((ln, i) => text(ln, ML, y + 23 + i * 11, { size: 8.5, color: RED })); y += 26 + lines.length * 11;
  }

  // ---- 6. signatures: together, at the foot of the last page
  const SIG = 52, sigY = LIMIT - SIG;
  if (y + 8 > sigY) newPage();
  const sy = LIMIT - SIG + 22, half = (CW - 28) / 2, tally = meta.tally && meta.tally.rows ? meta.tally : null;
  const sigImg = meta.signature || (tally && tally.signature) || null, approved = meta.confirmedAt || (tally && tally.tallied_at) || null;
  const owner = meta.confirmedBy || (tally && tally.tallied_by) || '';
  if (sigImg) { try { doc.addImage(sigImg, 'PNG', ML + CW - half, sy - 34, 110, 30); } catch { /* no signature */ } }
  line(ML, sy, ML + half, 0.75, INK); line(ML + CW - half, sy, ML + CW, 0.75, INK);
  text(`${(meta.lockedBy && person(meta.lockedBy)) || 'Manager'} · signature`, ML, sy + 12, { size: 9.5 });
  text(`Closed ${when(meta.lockedAt)}${meta.lockedBy ? ' by ' + person(meta.lockedBy) : ''}`.trim(), ML, sy + 24, { size: 8, color: LABEL });
  text(`${owner || 'Owner'} · signature`, ML + CW - half, sy + 12, { size: 9.5 });
  text(approved ? `Approved ${when(approved)}${owner ? ' by ' + owner : ''}` : 'Not yet approved', ML + CW - half, sy + 24, { size: 8, color: LABEL });

  // ---- 7. footer on every page
  const pages = doc.getNumberOfPages(), printed = when(new Date());
  for (let i = startPage; i <= pages; i++) {
    doc.setPage(i);
    line(ML, H - MB - 12, W - ML, 0.5, ROW);
    text(`Printed ${printed} · Petro Stock`, ML, H - MB, { size: 8, color: LABEL });
    text(`Page ${i - startPage + 1} of ${pages - startPage + 1}`, W - ML, H - MB, { size: 8, color: LABEL, align: 'right' });
  }
  return doc;
}
