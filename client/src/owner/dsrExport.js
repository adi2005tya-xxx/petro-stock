import { getAuth } from '../api.js';
import { tr, lang } from '../i18n.js';
import { installFonts } from '../close/pdfFonts.js';
import { columnsFor, arrange, cellOf, monthName } from './dsrCols.js';

// Downloads of the Daily Sales Report: the same columns, order and widths as on the screen (or the default Register format).
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const pumpName = () => { const a = getAuth(); return (a && a.pump && a.pump.name) || 'Petrol Pump'; };
const rowsFor = (p, range) => p.rows.filter((r) => (range === 'full' ? true : r.date <= today()));
const shownFor = (p, layouts) => arrange(columnsFor(p), layouts[p.fuel]).shown;
const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
const fileName = (data, ext) => `Daily-Sales-Report-${pumpName().replace(/[^A-Za-z0-9]+/g, '-')}-${data.year}-${String(data.month).padStart(2, '0')}.${ext}`;
const colLetter = (n) => { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };

/* ---------------- Excel: real numbers, merged headers, frozen panes, formulas for Total stock, Cumulative and the totals ---------------- */
export async function exportXlsx(data, { range, products, layouts }) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook(); wb.creator = 'Petro Stock';
  for (const p of products) {
    const cols = shownFor(p, layouts), rows = rowsFor(p, range);
    const ws = wb.addWorksheet(p.fuel.slice(0, 31), { views: [{ state: 'frozen', xSplit: 1, ySplit: 4 }] });
    const title = `${pumpName()} · ${p.fuel} · ${monthName(data.month)} ${data.year}`;
    const n = Math.max(3, cols.length), third = Math.max(1, Math.floor(n / 3));
    ws.getRow(1).height = 26; ws.mergeCells(1, 1, 1, third); ws.getCell(1, 1).value = ''; ws.mergeCells(1, third + 1, 1, n - third); ws.getCell(1, third + 1).value = pumpName(); ws.mergeCells(1, n - third + 1, 1, n); ws.getCell(1, n - third + 1).value = `${monthName(data.month)} ${data.year} · ${p.fuel}`;
    ws.getCell(1, third + 1).font = { bold: true, size: 14 }; ws.getCell(1, third + 1).alignment = { horizontal: 'center', vertical: 'middle' }; ws.getCell(1, n - third + 1).font = { bold: true, size: 12 }; ws.getCell(1, n - third + 1).alignment = { horizontal: 'right', vertical: 'middle' };
    ws.getCell(2, 1).value = tr('dsr.title'); ws.getCell(2, 1).font = { size: 9, color: { argb: 'FF666666' } };
    const idx = Object.fromEntries(cols.map((c, i) => [c.id, i + 1]));
    // headers: grouped columns share a merged cell on top, the others are merged over both header rows
    let i = 0;
    while (i < cols.length) {
      const c = cols[i];
      if (c.groupLabel) { let j = i; while (j + 1 < cols.length && cols[j + 1].group === c.group) j++; ws.mergeCells(3, i + 1, 3, j + 1); ws.getCell(3, i + 1).value = c.groupLabel; for (let k = i; k <= j; k++) ws.getCell(4, k + 1).value = cols[k].label; i = j + 1; }
      else { ws.mergeCells(3, i + 1, 4, i + 1); ws.getCell(3, i + 1).value = c.label; i++; }
    }
    for (let r = 3; r <= 4; r++) for (let k = 1; k <= cols.length; k++) { const cell = ws.getCell(r, k); cell.font = { bold: true }; cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF0' } }; cell.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } }; }
    cols.forEach((c, k) => { ws.getColumn(k + 1).width = Math.max(8, Math.round(c.width / 6.5)); });
    const first = 5, fmtOf = (c) => (c.kind === 'dec3' ? '#,##0.000' : c.kind === 'dec1' ? '0.0#' : '#,##0.###');
    const L = (id) => (idx[id] ? colLetter(idx[id]) : null);
    rows.forEach((r, n) => {
      const rr = first + n;
      cols.forEach((c, k) => {
        const cell = ws.getCell(rr, k + 1); cell.border = { bottom: { style: 'hair' } };
        if (c.kind === 'date') { cell.value = new Date(Date.UTC(data.year, data.month - 1, r.day, 12)); cell.numFmt = 'dd-mmm'; cell.alignment = { horizontal: 'left' }; return; }
        if (r.future || !r.has) return;
        const v = c.get(r); cell.numFmt = fmtOf(c);
        if (c.id === 'totalStock' && L('openStock') && L('receipt') && r.openStock !== null) { cell.value = { formula: `${L('openStock')}${rr}+${L('receipt')}${rr}`, result: v }; return; }
        if (c.id === 'cum' && L('sales') && r.sales !== null && r.sales !== undefined) { cell.value = { formula: `SUM(${L('sales')}$${first}:${L('sales')}${rr})`, result: v }; return; }
        if (v === null || v === undefined || (c.zeroBlank && Number(v) === 0 && false)) return;                            // a missing figure stays an empty cell, never a 0
        cell.value = Number(v);
      });
    });
    const last = first + rows.length - 1, tr1 = last + 1, tr2 = last + 2;
    ws.getCell(tr1, 1).value = tr('dsr.monthTotal'); ws.getCell(tr2, 1).value = tr('dsr.lastYear');
    for (const id of ['receipt', 'testing', 'sales', 'net']) if (L(id)) { const cell = ws.getCell(tr1, idx[id]); cell.value = { formula: `SUM(${L(id)}${first}:${L(id)}${last})`, result: p.totals[id] }; cell.numFmt = '#,##0.###'; }
    if (L('sales') && p.lastYear !== null && p.lastYear !== undefined) { ws.getCell(tr2, idx.sales).value = Number(p.lastYear); ws.getCell(tr2, idx.sales).numFmt = '#,##0.###'; }
    for (const rr of [tr1, tr2]) for (let k = 1; k <= cols.length; k++) { const cell = ws.getCell(rr, k); cell.font = { bold: true }; cell.border = { top: { style: rr === tr1 ? 'thin' : undefined } }; }
  }
  const buf = await wb.xlsx.writeBuffer();
  save(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName(data, 'xlsx'));
}

/* ---------------- PDF: A4 landscape, grouped headers repeated on every page ---------------- */
export async function exportPdf(data, { range, products, layouts, logo }) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 28;
  const fonts = await installFonts(doc, lang() !== 'en' || /[ऀ-ॿ]/.test(pumpName()));
  const F = fonts ? 'Inter' : 'helvetica', DEVA = fonts && (lang() !== 'en' || /[ऀ-ॿ]/.test(pumpName())) ? 'NotoDeva' : F;
  products.forEach((p, pi) => {
    if (pi > 0) doc.addPage();
    const cols = shownFor(p, layouts), rows = rowsFor(p, range);
    const avail = W - 2 * M, total = cols.reduce((a, c) => a + c.width, 0), k = Math.min(1, avail / total);
    // two header rows: the group names (merged), and the column names (merged downward when a column has no group)
    const head1 = [], head2 = []; let i = 0;
    while (i < cols.length) {
      const c = cols[i];
      if (c.groupLabel) { let j = i; while (j + 1 < cols.length && cols[j + 1].group === c.group) j++; head1.push({ content: c.groupLabel, colSpan: j - i + 1, styles: { halign: 'center' } }); for (let q = i; q <= j; q++) head2.push({ content: cols[q].label, styles: { halign: 'center' } }); i = j + 1; }
      else { head1.push({ content: c.label, rowSpan: 2, styles: { halign: 'center', valign: 'middle' } }); i++; }
    }
    const body = rows.map((r) => cols.map((c) => { const x = cellOf(c, r); return { content: c.kind === 'date' ? x.text : x.gap ? '–' : x.text + (x.partial ? '*' : ''), styles: { halign: c.kind === 'date' ? 'left' : 'right' } }; }));
    const idx = Object.fromEntries(cols.map((c, q) => [c.id, q]));
    const num = (v) => (v === null || v === undefined ? '' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 3 }));
    const foot1 = cols.map((c, q) => (q === 0 ? { content: tr('dsr.monthTotal'), styles: { fontStyle: 'bold' } } : { content: num(['receipt', 'testing', 'sales', 'net'].includes(c.id) ? p.totals[c.id] : null), styles: { halign: 'right', fontStyle: 'bold' } }));
    const foot2 = cols.map((c, q) => (q === 0 ? { content: tr('dsr.lastYear') } : { content: c.id === 'sales' ? num(p.lastYear) : '', styles: { halign: 'right' } }));
    const title = `${pumpName()}   ·   ${p.fuel}   ·   ${monthName(data.month)} ${data.year}`;
    const right = `${monthName(data.month)} ${data.year} · ${p.fuel}`;
    const heading = (pg) => {
      if (logo) { try { const ip = doc.getImageProperties(logo), kk = Math.min(34 / ip.width, 34 / ip.height); doc.addImage(logo, /png/i.test(logo.slice(0, 20)) ? 'PNG' : 'JPEG', M, 10 + (34 - ip.height * kk) / 2, ip.width * kk, ip.height * kk); } catch { /* no logo */ } }
      doc.setFont(/[ऀ-ॿ]/.test(pumpName()) ? DEVA : F, 'bold'); doc.setFontSize(15); doc.setTextColor(17, 17, 17); doc.text(pumpName(), W / 2, 25, { align: 'center' });
      doc.setFont(F, 'normal'); doc.setFontSize(8.5); doc.setTextColor(90, 90, 90); doc.text(tr('dsr.title'), W / 2, 38, { align: 'center' });
      doc.setFont(/[ऀ-ॿ]/.test(right) ? DEVA : F, 'bold'); doc.setFontSize(12); doc.setTextColor(17, 17, 17); doc.text(right, W - M, 28, { align: 'right' }); doc.setFont(F, 'normal'); doc.setFontSize(7.5); doc.setTextColor(90, 90, 90); doc.text(`${pg}`, W - M, H - 14, { align: 'right' }); };
    autoTable(doc, {
      head: [head1, head2], body, foot: [foot1, foot2], theme: 'grid', showHead: 'everyPage', showFoot: 'lastPage', startY: 52, margin: { left: M, right: M, top: 52, bottom: 22 }, tableWidth: avail,
      styles: { font: F, fontSize: 7.2, cellPadding: { top: 1.6, bottom: 1.6, left: 2.5, right: 2.5 }, lineColor: [170, 175, 180], lineWidth: 0.4, textColor: [17, 17, 17], overflow: 'ellipsize' },
      headStyles: { fillColor: [232, 238, 240], textColor: [17, 17, 17], fontStyle: 'bold', lineColor: [120, 125, 130], overflow: 'linebreak' }, footStyles: { fillColor: [245, 247, 248], textColor: [17, 17, 17], lineColor: [120, 125, 130], overflow: 'linebreak' },
      columnStyles: Object.fromEntries(cols.map((c, q) => [q, { cellWidth: c.width * k }])),
      didParseCell: (h) => { const t = Array.isArray(h.cell.text) ? h.cell.text.join('') : ''; if (/[ऀ-ॿ]/.test(t) && DEVA !== F) h.cell.styles.font = DEVA; },
      didDrawPage: () => heading(doc.getCurrentPageInfo().pageNumber),
    });
    void idx;
  });
  save(doc.output('blob'), fileName(data, 'pdf'));
}
