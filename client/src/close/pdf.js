import { PUMP_NAME } from '../config.js';

const rs = (n) => (n === null || n === undefined ? '-' : 'Rs. ' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const lt = (n) => (n === null || n === undefined ? '-' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 3 }));

const cellText = (c) => (c !== null && typeof c === 'object' ? String(c.content ?? '') : String(c ?? ''));
const cellSpan = (c) => (c !== null && typeof c === 'object' && c.colSpan ? c.colSpan : 1);
const isMoney = (t) => /^[\s\-+]*(Rs\.)?[\s\-+]*[\d,]*\d(\.\d+)?\s*(L)?$/.test(t) || t === '-';

// Pick the biggest font size (down to `min`) at which every number fits on ONE line and every word fits in its column.
// Only text columns (names) may wrap, and only at spaces. Returns the font size and the minimum width each column needs.
function autofit(doc, { head, body, avail, max = 8.5, min = 4.75, pad = 3 }) {
  const rows = [...(head || []), ...body];
  const cols = Math.max(...rows.map((r) => r.reduce((n, c) => n + cellSpan(c), 0)));
  const numeric = Array.from({ length: cols }, (_, ci) => {
    let n = 0, m = 0; for (const r of body) { let k = 0; for (const c of r) { if (k === ci && cellSpan(c) === 1) { n++; if (isMoney(cellText(c).trim())) m++; } k += cellSpan(c); } }
    return n > 0 && m / n > 0.6;
  });
  let f = max, need = [];
  for (; f >= min; f -= 0.25) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(f);
    need = new Array(cols).fill(2 * pad);
    for (const r of rows) { let k = 0; for (const c of r) { const sp = cellSpan(c);
      if (sp === 1) { const t = cellText(c); const w = numeric[k] ? doc.getTextWidth(t) : Math.max(0, ...t.split(/\s+/).map((x) => doc.getTextWidth(x))); need[k] = Math.max(need[k], w + 2 * pad + 1); }
      k += sp; } }
    if (need.reduce((a, b) => a + b, 0) <= avail) break;
  }
  return { fontSize: Math.max(f, min), columnStyles: Object.fromEntries(need.map((w, i) => [i, { minCellWidth: w, halign: numeric[i] && i > 0 ? 'right' : 'left' }])) };
}

// Largest font size (down to `min`) at which a single line of text fits in `width`.
const fitFont = (doc, text, width, size, min = 8) => { for (let f = size; f > min; f -= 0.5) { doc.setFontSize(f); if (doc.getTextWidth(text) <= width) return f; } return min; };

// Builds the shift report as a PDF (jsPDF is loaded only when the button is pressed). Same layout as the on-screen report.
export async function makeShiftPdf(s, meta = {}) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), M = 36, HALF = W / 2;
  const dt = new Date(s.shift.date + 'T00:00:00');
  let y = 44;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(fitFont(doc, (meta.pumpName || PUMP_NAME) + ' - Shift Report', W - 2 * M, 16)); doc.text((meta.pumpName || PUMP_NAME) + ' - Shift Report', M, y);
  y += 20;
  const dateLine = `${dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} - ${dt.toLocaleDateString('en-IN', { weekday: 'long' })} - Shift ${s.shift.no}`;
  doc.setFontSize(fitFont(doc, dateLine, W - 2 * M, 12)); doc.text(dateLine, M, y);
  doc.setFont('helvetica', 'normal');
  if (meta.lockedBy || meta.lockedAt) { y += 13; doc.setFontSize(9); doc.setTextColor(110); doc.text(`Closed by ${meta.lockedBy || ''} ${meta.lockedAt ? 'on ' + new Date(meta.lockedAt).toLocaleString('en-IN') : ''}`, M, y); doc.setTextColor(0); }
  y += 8;
  const head = { fillColor: [15, 122, 61], textColor: 255, fontSize: 9 };
  const section = (title, x = M) => { y = (doc.lastAutoTable ? doc.lastAutoTable.finalY : y) + 14; if (y > 770) { doc.addPage(); y = 44; } doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(title, x, y); y += 5; };
  const table = (o) => {
    const fit = autofit(doc, { head: o.head, body: o.body, avail: W - 2 * M });
    autoTable(doc, { startY: y, margin: { left: M, right: M }, styles: { fontSize: fit.fontSize, cellPadding: 3, overflow: 'linebreak' }, headStyles: { ...head, fontSize: fit.fontSize }, columnStyles: fit.columnStyles, didParseCell: (d) => { if (d.section === 'head') d.cell.styles.halign = (fit.columnStyles[d.column.index] || {}).halign || 'left'; }, ...o });
    y = doc.lastAutoTable.finalY;
  };
  const meters = [...s.meters].sort((a, b) => (a.fuel === b.fuel ? a.nozzle_id - b.nozzle_id : a.fuel === 'Petrol' ? -1 : 1));

  const TINT = { Petrol: [255, 241, 230], Diesel: [232, 238, 252] };
  const cell = (content, fuel, extra = {}) => ({ content, styles: { fillColor: TINT[fuel], ...extra } });
  doc.lastAutoTable = null;
  section('Dip & stock');
  table({ head: [['Fuel', 'Dip', 'Stock (L)']], body: s.stock.map((t) => [cell(t.fuel, t.fuel), cell(t.dip != null ? lt(t.dip) : '-', t.fuel), cell(lt(t.litres), t.fuel, { fontStyle: 'bold' })]) });
  section('Machines');
  const mbody = [];
  for (const f of ['Petrol', 'Diesel']) {
    mbody.push([{ content: f, colSpan: 6, styles: { fillColor: TINT[f], fontStyle: 'bold' } }]);
    for (const m of meters.filter((x) => x.fuel === f)) mbody.push([cell(m.label, f), cell(lt(m.closing), f), cell(lt(m.opening), f), cell(lt(m.litres), f, { fontStyle: 'bold' }), cell(lt(m.rate), f), cell(rs(m.amount), f)]);
    mbody.push([{ content: 'Net sale', colSpan: 3, styles: { fillColor: TINT[f], fontStyle: 'bold' } }, { content: lt(s.fuelTotals[f].litres), styles: { fillColor: TINT[f], fontStyle: 'bold' } }, { content: '', styles: { fillColor: TINT[f] } }, { content: rs(s.fuelTotals[f].amount), styles: { fillColor: TINT[f], fontStyle: 'bold' } }]);
  }
  table({ head: [['Name', 'Open', 'Close', 'Diff (L)', 'Rate', 'Total']], body: mbody });
  if (s.extras.items.length) { section('Additional sales'); table({ head: [['Item', 'Sold by', 'Amount']], body: [...s.extras.items.map((x) => [x.item, x.worker || '-', rs(x.amount)]), ['Total', '', rs(s.extras.total)]] }); }

  // credit on the left half, worker-wise collection on the right half (stacked instead when the credit list is long)
  const creditBody = s.debt.customers.length ? [...s.debt.customers.map((c) => [c.name, cell(c.Petrol.amount ? lt(c.Petrol.amount) : '-', 'Petrol'), cell(c.Diesel.amount ? lt(c.Diesel.amount) : '-', 'Diesel')]),
    [{ content: 'Total', styles: { fontStyle: 'bold' } }, cell(lt(s.debt.Petrol.amount), 'Petrol', { fontStyle: 'bold' }), cell(lt(s.debt.Diesel.amount), 'Diesel', { fontStyle: 'bold' })],
    [{ content: 'Net Total', styles: { fontStyle: 'bold' } }, { content: lt(s.debt.total), colSpan: 2, styles: { fontStyle: 'bold', halign: 'right' } }]] : [['None', '', '']];
  const workerBody = (s.workers || []).map((w) => [w.name, rs(w.sales), rs(w.credit), rs(w.collection)]);
  const tight = (h, b) => autofit(doc, { head: [h], body: b, avail: HALF - M - 8 }).fontSize < 6.75;      // would be hard to read in half the width
  const stacked = s.debt.customers.length > 22 || workerBody.length > 22 || tight(['Name', 'Petrol', 'Diesel'], creditBody) || tight(['Worker', 'Sales', 'Credit', 'Needed'], workerBody);
  const half = (title, x, head2, body2, left, right) => {
    const fit = autofit(doc, { head: [head2], body: body2, avail: HALF - M - 8 });
    autoTable(doc, { startY: top, margin: { left, right }, styles: { fontSize: fit.fontSize, cellPadding: 3, overflow: 'linebreak' }, headStyles: { ...head, fontSize: fit.fontSize }, columnStyles: fit.columnStyles, head: [head2], body: body2,
      didParseCell: (d) => { if (d.section === 'head') d.cell.styles.halign = (fit.columnStyles[d.column.index] || {}).halign || 'left'; } });
  };
  y = doc.lastAutoTable.finalY + 14; if (y > 690) { doc.addPage(); y = 44; }
  let top = 0;
  if (!stacked) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('Credit', M, y); doc.text('Collection', HALF + 6, y); top = y + 5;
    half('Credit', M, ['Name', 'Petrol', 'Diesel'], creditBody, M, HALF + 6);
    const leftEnd = doc.lastAutoTable.finalY;
    half('Collection', HALF + 6, ['Worker', 'Sales', 'Credit', 'Needed'], workerBody, HALF + 6, M);
    doc.lastAutoTable.finalY = Math.max(leftEnd, doc.lastAutoTable.finalY);
  } else {
    section('Credit'); table({ head: [['Name', 'Petrol', 'Diesel']], body: creditBody });
    section('Collection'); table({ head: [['Worker', 'Sales', 'Credit', 'Needed']], body: workerBody });
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(130); doc.text(`Page ${i} of ${pages}`, W - M, 820, { align: 'right' }); if (meta.footer) { doc.setFontSize(fitFont(doc, meta.footer, W - 2 * M - 70, 8, 5)); doc.text(meta.footer, M, 820); } }
  return doc;
}
export async function downloadShiftPdf(s, meta) {
  const doc = await makeShiftPdf(s, meta);
  doc.save(`shift-report-${s.shift.date}-shift${s.shift.no}.pdf`);
}
