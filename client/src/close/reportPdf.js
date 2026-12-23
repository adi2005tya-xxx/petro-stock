import { PUMP_NAME, SHIFT_NAMES } from '../config.js';
import { dataUrl } from './pdf.js';
import { person } from './fmt.js';

// The shift report as a PDF that prints well in black and white: A4 portrait, 15 mm margins, plain tables (no vertical lines, no fills, no colour),
// a boxed summary at the top, signature lines and "Page X of Y" at the foot of every page. The font is Helvetica (built in): Hindi / Marathi letters
// would need an embedded font with text shaping, which this PDF library does not do.
const MM = 72 / 25.4;
const num = (n, d = 2) => (n === null || n === undefined ? '' : Number(n).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }));
const lit = (n) => (n === null || n === undefined ? '' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 3 }));
const rs = (n) => (n === null || n === undefined ? '' : 'Rs. ' + num(n));
const when = (t) => (t ? new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const GREY = 120, LINE = 200;

// Shifts closed by older versions of the app can lack some parts of the summary: fill in what is missing so the PDF can always be made
const zero = () => ({ litres: 0, amount: 0 });
function complete(s, meta) {
  const t = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  return { ...s, shift: s.shift || meta.shift || { date: t, no: '' }, totals: { sales: 0, debt: 0, fuel: 0, extras: 0, ...(s.totals || {}) },
    fuelTotals: { Petrol: zero(), Diesel: zero(), ...(s.fuelTotals || {}) }, stock: s.stock || [], meters: s.meters || [], workers: s.workers || [],
    extras: { items: [], total: 0, ...(s.extras || {}) }, debt: { customers: [], Petrol: zero(), Diesel: zero(), total: 0, ...(s.debt || {}) } };
}
export async function makeCleanPdf(s0, meta = {}) {
  let doc = null;
  for (const k of [1, 0.9, 0.8, 0.72, 0.65]) { doc = await buildCleanPdf(s0, meta, k); if (doc.getNumberOfPages() <= 1) break; }
  return doc;
}
async function buildCleanPdf(s0, meta, K) {
  const s = complete(s0, meta);
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 15 * MM, CW = W - 2 * M;
  const LIMIT = H - M - 16;                                  // the page number lives below this
  let y = M;
  const text = (t, x, yy, { size = 10, bold = false, grey = false, align = 'left' } = {}) => { doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(grey ? GREY : 20); doc.text(String(t), x, yy, { align }); };

  // ---- header: logo, pump name, title, date and shift, who closed it
  const name = meta.pumpName || PUMP_NAME || 'Petrol pump';
  const logo = await dataUrl(meta.logos && meta.logos.left);
  let tx = M, logoH = 0;
  if (logo) {
    try { const p = doc.getImageProperties(logo), h = 66, w = Math.min(170, h * (p.width / p.height)); logoH = h; doc.addImage(logo, /png/i.test(logo.slice(0, 20)) ? 'PNG' : 'JPEG', M, y, w, h); tx = M + w + 12; } catch { /* no logo */ }
  }
  const shiftName = SHIFT_NAMES && SHIFT_NAMES[s.shift.no] ? ` (${SHIFT_NAMES[s.shift.no]})` : '';
  const d = new Date(s.shift.date + 'T00:00:00');
  // the three lines (pump name, title, date and shift) are spread over exactly the height of the logo: first line level with its top, last line at its bottom
  const H0 = logoH || 44;
  text(name, tx, y + H0 * 0.30, { size: logoH ? 15 : 14, bold: true });
  // contact details at the top right: phone, email, address (only those that are filled in)
  const c = meta.contact || {}, right = [c.phone, c.email].filter(Boolean);
  if (c.address) right.push(...doc.setFont('helvetica', 'normal').setFontSize(9).splitTextToSize(String(c.address), CW * 0.34));
  right.forEach((t, i) => text(t, W - M, y + H0 * 0.30 + i * 12, { size: 9, grey: true, align: 'right' }));
  text('Shift report', tx, y + H0 * 0.62, { size: logoH ? 12 : 11.5 });
  text(`${d.toLocaleDateString('en-IN', { weekday: 'long', day: '2-digit', month: 'short', year: 'numeric' })}  ·  Shift ${s.shift.no}${shiftName}`, tx, y + H0 * 0.92, { size: logoH ? 10 : 9.5, grey: true });
  y += Math.max(50, H0 + 12);

  // ---- summary box
  const cash = (s.workers || []).reduce((a, w) => a + (w.collection || 0), 0);
  const stats = [['Total sales', rs(s.totals.sales)], ['Credit given', rs(s.totals.debt)], ['Cash to collect', rs(cash)], ['Petrol litres', lit(s.fuelTotals.Petrol.litres) + ' L'], ['Diesel litres', lit(s.fuelTotals.Diesel.litres) + ' L']];
  doc.setDrawColor(20); doc.setLineWidth(0.5); doc.rect(M, y, CW, 46);
  const cw = CW / stats.length;
  stats.forEach(([l, v], i) => { text(l, M + i * cw + 8, y + 17, { size: 8.5, grey: true }); text(v, M + i * cw + 8, y + 35, { size: 11, bold: true }); });
  y += 46 + 18;

  // ---- tables
  const newPage = () => { doc.addPage(); y = M; };
  // a section (heading + table) is kept together: if it fits on a fresh page but not on this one, it starts on the next page
  function section(title, rowsEstimate, draw) {
    const need = (title ? 18 : 0) + rowsEstimate * 19 * K;
    if (y + need > LIMIT && need < LIMIT - M) newPage();
    draw();
  }
  function table({ head, body, right = [], totals = [], widths, shade = [] }) {
    autoTable(doc, {
      startY: y, head: [head], body, theme: 'plain', margin: { left: M, right: M, top: M, bottom: H - LIMIT },
      styles: { font: 'helvetica', fontSize: 10 * K, textColor: 20, cellPadding: { top: 4 * K, bottom: 4 * K, left: 3, right: 3 }, lineWidth: 0, overflow: 'linebreak' },
      headStyles: { fontStyle: 'bold', fontSize: 9.5 * K, textColor: 20, fillColor: false },
      columnStyles: Object.fromEntries(head.map((_, i) => [i, { halign: right.includes(i) ? 'right' : 'left', ...(widths && widths[i] ? { cellWidth: widths[i] } : {}) }])),
      showHead: 'everyPage', rowPageBreak: 'avoid',
      didParseCell: (h) => {
        if (h.section === 'body' && totals.includes(h.row.index)) h.cell.styles.fontStyle = 'bold';
        if (shade.includes(h.column.index)) h.cell.styles.fillColor = 244;                                      // a light band on every other number column
        if (h.section === 'head') { h.cell.styles.halign = right.includes(h.column.index) ? 'right' : 'left'; h.cell.styles.valign = 'bottom'; }          // a heading sits over its numbers, on the same side
      },
      didDrawCell: (h) => {
        const c = h.cell; doc.setDrawColor(h.section === 'head' ? 20 : LINE); doc.setLineWidth(h.section === 'head' ? 1 : 0.5);
        doc.line(c.x, c.y + c.height, c.x + c.width, c.y + c.height);
        if (h.section === 'body' && totals.includes(h.row.index)) { doc.setDrawColor(20); doc.setLineWidth(0.75); doc.line(c.x, c.y, c.x + c.width, c.y); }
      },
    });
    y = doc.lastAutoTable.finalY + 9 * K;
  }

  section('Tank readings', s.stock.length + 1, () => table({
    head: ['Tank', 'Tank reading (cm)', 'Stock (L)'], right: [1, 2],
    body: s.stock.map((t) => [t.fuel, t.dip != null ? lit(t.dip) : '', lit(t.litres)]) }));

  // meters: Diff = Closing - Opening; a meter that reads lower without a marked reset is flagged in words
  const mrows = [], mtot = [];
  for (const f of ['Petrol', 'Diesel']) {
    const rows = s.meters.filter((m) => m.fuel === f);
    if (!rows.length) continue;
    for (const m of rows) {
      const bad = m.opening != null && m.closing != null && m.closing < m.opening && !m.reset;
      mrows.push([m.label + (m.reset ? ' (meter reset)' : '') + (bad ? ' (CLOSING LOWER THAN OPENING)' : ''), lit(m.opening), lit(m.closing), lit(m.litres), num(m.rate), num(m.amount)]);
    }
    mtot.push(mrows.length); mrows.push([`Total ${f}`, '', '', lit(s.fuelTotals[f].litres), '', num(s.fuelTotals[f].amount)]);
  }
  section('Meters', mrows.length + 1, () => table({ head: ['Meter', 'Opening', 'Closing', 'Diff (L)', 'Rate', 'Amount (Rs.)'], right: [1, 2, 3, 4, 5], widths: [150, 72, 72, 72, 72, 72], shade: [1, 3, 5], totals: mtot, body: mrows }));

  const onN = new Map(); for (const r of s.meters) { const k = r.worker || '-'; if (!onN.has(k)) onN.set(k, { n: [], l: 0 }); const e = onN.get(k); e.n.push(r.label); e.l += r.litres || 0; }
  const nzRows = [...onN].map(([k, e]) => [k, e.n.join(', '), lit(Math.round(e.l * 1000) / 1000)]);
  nzRows.push(['Total', '', lit(Math.round([...onN.values()].reduce((a, e) => a + e.l, 0) * 1000) / 1000)]);
  section('Nozzle', nzRows.length + 1, () => table({ head: ['Salesperson', 'Nozzle', 'Litres'], right: [2], totals: [nzRows.length - 1], body: nzRows }));

  if (s.extras.items.length) section('Additional sales', s.extras.items.length + 2, () => table({
    head: ['Item', 'Salesperson', 'Amount (Rs.)'], right: [2], totals: [s.extras.items.length],
    body: [...s.extras.items.map((x) => [x.item, x.worker || '', num(x.amount)]), ['Total', '', num(s.extras.total)]] }));

  const credit = s.debt.entries || s.debt.customers.flatMap((c) => ['Petrol', 'Diesel'].filter((f) => c[f] && c[f].amount).map((f) => ({ name: c.name, fuel: f, litres: c[f].litres, amount: c[f].amount })));
  section('Credit', credit.length + 2, () => credit.length
    ? table({ head: ['Name', 'Fuel', 'Litres', 'Amount (Rs.)'], right: [2, 3], totals: [credit.length],
      body: [...credit.map((c) => [c.name, c.fuel || '', c.litres ? lit(c.litres) : '', num(c.amount)]), ['Total credit', '', lit(s.debt.Petrol.litres + s.debt.Diesel.litres), num(s.debt.total)]] })
    : (text('Credit: none', M, y + 8, { size: 10, grey: true }), y += 20));

  const tally = meta.tally && meta.tally.rows ? meta.tally : null, ws = s.workers || [];
  const crow = ws.map((w) => { const t = tally ? tally.rows.find((r) => r.name === w.name) : null; return [w.name, num(w.sales), num(w.credit), num(w.collection), ...(tally ? [t ? num(t.handed) : '', t ? num(Math.round((t.handed - t.needed) * 100) / 100) : ''] : [])]; });
  crow.push(['Total', num(ws.reduce((a, w) => a + (w.sales || 0), 0)), num(ws.reduce((a, w) => a + (w.credit || 0), 0)), num(cash), ...(tally ? ['', ''] : [])]);
  section('Cash to collect', crow.length + 1, () => table({
    head: ['Salesperson', 'Sales (Rs.)', 'Credit (Rs.)', 'Cash to collect (Rs.)', ...(tally ? ['Counted (Rs.)', 'Difference'] : [])],
    right: tally ? [1, 2, 3, 4, 5] : [1, 2, 3], totals: [crow.length - 1], body: crow }));

  // ---- the end of the report: who closed it (left) and who confirmed it (right), each with a free line above for the signature
  const sigImg = meta.signature || (tally && tally.signature) || null;
  const confirmedAt = meta.confirmedAt || (tally && tally.tallied_at) || null;
  section('', 4, () => {
    y += 8;
    const sign = y + 30, block = (label, name, at, x, align, img) => {
      if (img) { try { doc.addImage(img, 'PNG', align === 'right' ? x - 110 : x, y - 2, 110, 30); } catch { /* no signature */ } }
      doc.setDrawColor(150); doc.setLineWidth(0.5); doc.line(align === 'right' ? x - 170 : x, sign, align === 'right' ? x : x + 170, sign);
      text(label, x, sign + 13, { size: 9.5, grey: true, align });
      text(name, x, sign + 26, { size: 11, bold: true, align });
      text(at ? when(at) : '', x, sign + 39, { size: 9.5, align });
    };
    block('Closed by', person(meta.lockedBy) || '—', meta.lockedAt, M, 'left', null);
    block('Confirmed by', meta.confirmedBy || (tally && tally.tallied_by) || '', confirmedAt, W - M, 'right', sigImg);       // nothing is written until the owner confirms
    y += 46;
  });

  // ---- foot of every page: the page number
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    text(`Page ${i} of ${pages}`, W - M, H - M, { size: 8.5, grey: true, align: 'right' });
  }
  return doc;
}
