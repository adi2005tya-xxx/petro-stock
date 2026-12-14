import { PUMP_NAME } from '../config.js';
import { mergeReport } from '../../shared/report.js';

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

// Builds the shift report as a PDF (jsPDF is loaded only when the button is pressed). Sections, order, columns and labels come from the pump's report layout.
export async function makeShiftPdf(s, meta = {}) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const R = mergeReport(meta.report), SCALE = { small: 0.88, normal: 1, large: 1.12 }[R.text_size];
  const rgb = [1, 3, 5].map((i) => parseInt(R.head_color.slice(i, i + 2), 16));
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), M = 36, HALF = W / 2;
  const dt = new Date(s.shift.date + 'T00:00:00');
  let y = 44;
  const title = R.title.replace(/\{pump\}/gi, meta.pumpName || PUMP_NAME);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(fitFont(doc, title, W - 2 * M, 16 * SCALE)); doc.text(title, M, y);
  y += 20;
  if (R.date_line) {
    const dateLine = `${dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} - ${dt.toLocaleDateString('en-IN', { weekday: 'long' })} - Shift ${s.shift.no}`;
    doc.setFontSize(fitFont(doc, dateLine, W - 2 * M, 12 * SCALE)); doc.text(dateLine, M, y);
  } else y -= 4;
  doc.setFont('helvetica', 'normal');
  if (R.closed_by && (meta.lockedBy || meta.lockedAt)) { y += 13; doc.setFontSize(9); doc.setTextColor(110); doc.text(`Closed by ${meta.lockedBy || ''} ${meta.lockedAt ? 'on ' + new Date(meta.lockedAt).toLocaleString('en-IN') : ''}`, M, y); doc.setTextColor(0); }
  y += 8;
  const head = { fillColor: rgb, textColor: 255, fontSize: 9 };
  const maxFont = 8.5 * SCALE;
  const section = (t, x = M) => { y = (doc.lastAutoTable ? doc.lastAutoTable.finalY : y) + 14; if (y > 770) { doc.addPage(); y = 44; } doc.setFont('helvetica', 'bold'); doc.setFontSize(11 * SCALE); doc.text(t, x, y); y += 5; };
  const table = (o) => {
    const fit = autofit(doc, { head: o.head, body: o.body, avail: W - 2 * M, max: maxFont });
    autoTable(doc, { startY: y, margin: { left: M, right: M }, styles: { fontSize: fit.fontSize, cellPadding: 3, overflow: 'linebreak' }, headStyles: { ...head, fontSize: fit.fontSize }, columnStyles: fit.columnStyles, didParseCell: (d) => { if (d.section === 'head') d.cell.styles.halign = (fit.columnStyles[d.column.index] || {}).halign || 'left'; }, ...o });
    y = doc.lastAutoTable.finalY;
  };
  const meters = [...s.meters].sort((a, b) => (a.fuel === b.fuel ? a.nozzle_id - b.nozzle_id : a.fuel === 'Petrol' ? -1 : 1));
  const TINT = { Petrol: [255, 241, 230], Diesel: [232, 238, 252] };
  const cell = (content, fuel, extra = {}) => ({ content, styles: { fillColor: TINT[fuel], ...extra } });
  const B = { fontStyle: 'bold' };
  // a row given as {columnId: cell} becomes the cells of the visible columns, in the layout's order
  const visible = (sec) => sec.cols.filter((c) => c.show);
  const rowOf = (sec, o) => visible(sec).map((c) => o[c.id] ?? '');
  const headOf = (sec) => [visible(sec).map((c) => c.label)];

  const build = {
    stock: (sec) => ({ head: headOf(sec), body: s.stock.map((t) => rowOf(sec, { fuel: cell(t.fuel, t.fuel), dip: cell(t.dip != null ? lt(t.dip) : '-', t.fuel), litres: cell(lt(t.litres), t.fuel, B) })) }),
    machines: (sec) => {
      const cols = visible(sec), body = [];
      for (const f of ['Petrol', 'Diesel']) {
        body.push([{ content: f, colSpan: cols.length, styles: { fillColor: TINT[f], ...B } }]);
        for (const m of meters.filter((x) => x.fuel === f)) body.push(rowOf(sec, { name: cell(m.label, f), open: cell(lt(m.closing), f), close: cell(lt(m.opening), f), diff: cell(lt(m.litres), f, B), rate: cell(lt(m.rate), f), total: cell(rs(m.amount), f) }));
        body.push(rowOf(sec, { name: cell('Net sale', f, B), open: cell('', f), close: cell('', f), diff: cell(lt(s.fuelTotals[f].litres), f, B), rate: cell('', f), total: cell(rs(s.fuelTotals[f].amount), f, B) }));
      }
      return { head: headOf(sec), body };
    },
    extras: (sec) => (s.extras.items.length ? { head: headOf(sec), body: [...s.extras.items.map((x) => rowOf(sec, { item: x.item, by: x.worker || '-', amount: rs(x.amount) })), rowOf(sec, { item: { content: 'Total', styles: B }, by: '', amount: { content: rs(s.extras.total), styles: B } })] } : null),
    credit: (sec) => {
      const cols = visible(sec), fuelCols = cols.filter((c) => c.id !== 'name');
      if (!s.debt.customers.length) return { head: headOf(sec), body: [cols.map((c, i) => (i === 0 ? 'None' : ''))] };
      const body = s.debt.customers.map((c) => rowOf(sec, { name: c.name, petrol: cell(c.Petrol.amount ? lt(c.Petrol.amount) : '-', 'Petrol'), diesel: cell(c.Diesel.amount ? lt(c.Diesel.amount) : '-', 'Diesel') }));
      body.push(rowOf(sec, { name: { content: 'Total', styles: B }, petrol: cell(lt(s.debt.Petrol.amount), 'Petrol', B), diesel: cell(lt(s.debt.Diesel.amount), 'Diesel', B) }));
      const net = []; let spanned = false;
      for (const c of cols) { if (c.id === 'name') net.push({ content: 'Net Total', styles: B }); else if (!spanned) { spanned = true; net.push({ content: lt(s.debt.total), colSpan: fuelCols.length, styles: { ...B, halign: 'right' } }); } }
      body.push(net);
      return { head: headOf(sec), body };
    },
    collection: (sec) => ({ head: headOf(sec), body: (s.workers || []).map((w) => rowOf(sec, { worker: w.name, sales: rs(w.sales), credit: rs(w.credit), needed: rs(w.collection) })) }),
  };

  build.tally = (sec) => {
    const T = meta.tally; if (!T || !T.rows || !T.rows.length) return null;
    const cols = visible(sec), RED = [180, 35, 24], GRN = [11, 107, 52];
    const body = T.rows.map((w) => { const d = Math.round((w.handed - w.needed) * 100) / 100;
      return rowOf(sec, { worker: w.name, needed: rs(w.needed), counted: rs(w.handed), diff: { content: Math.abs(d) < 0.005 ? 'Matches' : d < 0 ? 'Short ' + rs(-d) : 'Excess ' + rs(d), styles: { ...B, textColor: Math.abs(d) < 0.005 ? GRN : d < 0 ? RED : [180, 83, 9] } } }); });
    const tn = T.rows.reduce((a, w) => a + w.needed, 0), th = T.rows.reduce((a, w) => a + w.handed, 0), td = Math.round((th - tn) * 100) / 100;
    body.push(rowOf(sec, { worker: { content: 'Total', styles: B }, needed: { content: rs(tn), styles: B }, counted: { content: rs(th), styles: B }, diff: { content: Math.abs(td) < 0.005 ? 'Matches' : td < 0 ? 'Short ' + rs(-td) : 'Excess ' + rs(td), styles: { ...B, textColor: Math.abs(td) < 0.005 ? GRN : td < 0 ? RED : [180, 83, 9] } } }));
    body.push([{ content: `Cash counted by ${T.tallied_by || 'owner'}${T.tallied_at ? ' on ' + new Date(T.tallied_at).toLocaleString('en-IN') : ''}`, colSpan: cols.length, styles: { fontStyle: 'italic', textColor: [110, 110, 110] } }]);
    return { head: headOf(sec), body };
  };

  doc.lastAutoTable = null;
  const shown = R.sections.filter((x) => x.show).map((x) => ({ sec: x, t: build[x.id](x) })).filter((x) => x.t);
  const half = (title, t, left, right, top) => {
    const fit = autofit(doc, { head: t.head, body: t.body, avail: HALF - M - 8, max: maxFont });
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11 * SCALE); doc.text(title, left, top - 5);
    autoTable(doc, { startY: top, margin: { left, right }, styles: { fontSize: fit.fontSize, cellPadding: 3, overflow: 'linebreak' }, headStyles: { ...head, fontSize: fit.fontSize }, columnStyles: fit.columnStyles, head: t.head, body: t.body,
      didParseCell: (d) => { if (d.section === 'head') d.cell.styles.halign = (fit.columnStyles[d.column.index] || {}).halign || 'left'; } });
    return doc.lastAutoTable.finalY;
  };
  for (let i = 0; i < shown.length; i++) {
    const a = shown[i], b = shown[i + 1];
    // Credit and Collection side by side when they sit next to each other (stacked when the lists are long or would be too small)
    if (b && ((a.sec.id === 'credit' && b.sec.id === 'collection') || (a.sec.id === 'collection' && b.sec.id === 'credit'))) {
      const tight = (t) => autofit(doc, { head: t.head, body: t.body, avail: HALF - M - 8, max: maxFont }).fontSize < 6.75;
      const stacked = a.t.body.length > 22 || b.t.body.length > 22 || tight(a.t) || tight(b.t);
      if (!stacked) {
        y = (doc.lastAutoTable ? doc.lastAutoTable.finalY : y) + 14; if (y > 690) { doc.addPage(); y = 44; }
        const top = y + 5, e1 = half(a.sec.title, a.t, M, HALF + 6, top), e2 = half(b.sec.title, b.t, HALF + 6, M, top);
        doc.lastAutoTable.finalY = Math.max(e1, e2); i++; continue;
      }
    }
    section(a.sec.title); table(a.t);
  }

  if (R.page_numbers || meta.footer) {
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setTextColor(130);
      if (R.page_numbers) { doc.setFontSize(8); doc.text(`Page ${i} of ${pages}`, W - M, 820, { align: 'right' }); }
      if (meta.footer) { doc.setFontSize(fitFont(doc, meta.footer, W - 2 * M - 70, 8, 5)); doc.text(meta.footer, M, 820); }
    }
  }
  return doc;
}
export async function downloadShiftPdf(s, meta) {
  const doc = await makeShiftPdf(s, meta);
  doc.save(`shift-report-${s.shift.date}-shift${s.shift.no}.pdf`);
}
