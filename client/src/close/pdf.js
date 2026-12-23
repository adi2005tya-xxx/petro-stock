import { PUMP_NAME } from '../config.js';
import { toast } from '../ui.jsx';
import { mergeReport } from '../../shared/report.js';
import { SHIFT_NAMES } from '../config.js';

const rs = (n) => (n === null || n === undefined ? '-' : 'Rs. ' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const lt = (n) => (n === null || n === undefined ? '-' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 3 }));

const cellText = (c) => (c !== null && typeof c === 'object' ? String(c.content ?? '') : String(c ?? ''));
const cellSpan = (c) => (c !== null && typeof c === 'object' && c.colSpan ? c.colSpan : 1);
const isMoney = (t) => /^[\s\-+]*(Rs\.)?[\s\-+]*[\d,]*\d(\.\d+)?\s*(L)?$/.test(t) || t === '-' || t === 'Matches' || /^(Short|Excess)\s+(Rs\.)?\s*[\d,]*\d(\.\d+)?$/.test(t);   // 'Short Rs. 609.29' stays on one line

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

const MM = 72 / 25.4;
const RED = [180, 35, 24], GRN = [11, 107, 52];
// a difference as - (red) or + (green); 0 when it matches
const sg = (d) => ({ text: Math.abs(d) < 0.005 ? '0' : (d < 0 ? '- ' : '+ ') + Number(Math.abs(d)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), color: d < -0.004 ? RED : GRN });
// A logo / image given as a data URL, or a file on this site (fetched). '' when it cannot be had (svg is not supported inside a PDF).
async function dataUrlOf(src) {
  try {
    if (!src) return '';
    let u = src;
    if (!/^data:/.test(u)) { const r = await fetch(u); if (!r.ok) return ''; const b = await r.blob(); u = await new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(String(f.result)); f.onerror = rej; f.readAsDataURL(b); }); }
    return /^data:image\/(png|jpe?g|webp)/i.test(u) ? u : '';
  } catch { return ''; }
}
const fmtOf = (u) => (/^data:image\/png/i.test(u) ? 'PNG' : /^data:image\/webp/i.test(u) ? 'WEBP' : 'JPEG');

// Builds the shift report as a PDF (jsPDF is loaded only when the button is pressed). Sections, order, columns, labels, letterhead and the print area
// come from the pump's report layout. `meta.logos` = { left, right } (data URLs or site paths); `meta.tally` adds the cash tally (final PDF).
export async function dataUrl(src) { return dataUrlOf(src); }
export async function makeShiftPdf(s, meta = {}) {
  let mods; try { mods = await Promise.all([import('jspdf'), import('jspdf-autotable')]); } catch (e) { if (/dynamically imported module|Importing a module script failed/i.test(String(e && e.message))) { try { sessionStorage.removeItem('reloaded-for-update'); } catch { /* ignore */ } throw new Error('The app was updated. Reload the page (Ctrl+R) and try again.'); } throw e; }
  const [{ jsPDF }, { default: autoTable }] = mods;
  const R = mergeReport(meta.report), SCALE = { small: 0.88, normal: 1, large: 1.12 }[R.text_size];
  const rgb = [1, 3, 5].map((i) => parseInt(R.head_color.slice(i, i + 2), 16));
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const ML = R.page.left * MM, MR = R.page.right * MM, TOP = R.page.top * MM, BOT = R.page.bottom * MM, CW = W - ML - MR;
  const FOOT = R.page_numbers || meta.footer ? 16 : 0;                    // room kept inside the print area for the page number / footer line
  const midX = ML + CW / 2, halfAvail = CW / 2 - 8, maxFont = 8.5 * SCALE, limit = H - BOT - FOOT;
  const dt = new Date(s.shift.date + 'T00:00:00');

  // the pre-printed A4 sheet goes behind every page (or the first page only)
  const bgDone = new Set();
  const bg = R.page.bg;
  const paintBg = () => { const n = doc.internal.getCurrentPageInfo().pageNumber; if (!bg || bgDone.has(n) || (R.page.bg_pages === 'first' && n > 1)) return; bgDone.add(n); try { doc.addImage(bg, fmtOf(bg), 0, 0, W, H); } catch { /* unreadable image: print without it */ } };
  paintBg();
  const newPage = () => { doc.addPage(); paintBg(); return TOP; };
  let y = TOP;

  // letterhead
  const logos = { left: R.header.show && R.header.logos ? await dataUrlOf(meta.logos && meta.logos.left) : '', right: R.header.show && R.header.logos ? await dataUrlOf(meta.logos && meta.logos.right) : '' };
  if (R.header.show) {
    const img = await dataUrlOf(R.header.image);
    const place = (u, x, top, boxW, boxH, align) => { try { const p = doc.getImageProperties(u), k = Math.min(boxW / p.width, boxH / p.height), w = p.width * k, h = p.height * k; doc.addImage(u, fmtOf(u), align === 'right' ? x + boxW - w : align === 'center' ? x + (boxW - w) / 2 : x, top + (boxH - h) / 2, w, h); return h; } catch { return 0; } };
    if (img) { const h = place(img, ML, y, CW, 80, 'center'); y += Math.max(h, 20) + 6; }
    else {
      const lines = [R.header.line1, R.header.line2, R.header.line3].filter(Boolean), boxH = Math.max(46, lines.length * 15 + 8);
      if (logos.left) place(logos.left, ML, y, 70, boxH, 'left');
      if (logos.right) place(logos.right, W - MR - 70, y, 70, boxH, 'right');
      const tx0 = ML + (logos.left ? 78 : 0), tx1 = W - MR - (logos.right ? 78 : 0), cx = (tx0 + tx1) / 2, tw = tx1 - tx0;
      let ty = y + (boxH - lines.length * 15) / 2 + 11;
      lines.forEach((t, i) => { doc.setFont('helvetica', i === 0 ? 'bold' : 'normal'); doc.setFontSize(fitFont(doc, t, tw, (i === 0 ? 15 : 9.5) * SCALE, 6)); doc.setTextColor(i === 0 ? 0 : 90); doc.text(t, cx, ty, { align: 'center' }); ty += i === 0 ? 16 : 13; });
      doc.setTextColor(0); y += boxH + 4;
    }
    doc.setDrawColor(...rgb); doc.setLineWidth(1.2); doc.line(ML, y, W - MR, y); y += 16;
  }

  if (!R.header.show) y += 13;                       // the first line's baseline sits one line below the top edge of the print area
  const title = R.title.replace(/\{pump\}/gi, meta.pumpName || PUMP_NAME);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(fitFont(doc, title, CW, 16 * SCALE)); doc.text(title, ML, y);
  y += 20;
  const headTop = y;                                           // the date and shift lines start here (drawn below, once the sections are known)
  const head = { fillColor: rgb, textColor: 255, fontSize: 9 };
  const section = (t, x = ML) => { y = (doc.lastAutoTable ? doc.lastAutoTable.finalY : y) + 14; if (y > limit - 60) { y = newPage(); } doc.setFont('helvetica', 'bold'); doc.setFontSize(11 * SCALE); doc.text(t, x, y); y += 5; };
  const tableMargin = (left, right) => ({ left, right, top: TOP, bottom: BOT + FOOT });
  // a section's border: a box round the table, a thicker or dashed one, or lines round every cell
  const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const borderOf = (sec) => {
    const b = (sec && sec.border) || { style: 'none' }, c = hexRgb(b.color || '#64748b');
    if (b.style === 'box') return { tableLineWidth: 0.9, tableLineColor: c };
    if (b.style === 'thick') return { tableLineWidth: 2.2, tableLineColor: c };
    if (b.style === 'dashed') return { tableLineWidth: 0.9, tableLineColor: c, dash: true };
    if (b.style === 'grid') return { theme: 'grid', tableLineWidth: 0.9, tableLineColor: c, cellLine: { lineWidth: 0.4, lineColor: c } };
    return {};
  };
  // draws one table with the section's border (dashes are switched on only while this table is drawn)
  const draw = (opts, sec) => {
    const bo = borderOf(sec), { dash, cellLine, ...bopts } = bo;
    if (cellLine) opts = { ...opts, styles: { ...opts.styles, ...cellLine } };
    if (dash) doc.setLineDashPattern([3, 2], 0);
    autoTable(doc, { ...opts, ...bopts });
    if (dash) doc.setLineDashPattern([], 0);
  };
  const table = (o, sec, wrap) => {
    const fit = autofit(doc, { head: o.head, body: o.body, avail: CW, max: maxFont });
    const tw = wrap ? { tableWidth: Math.min(CW, Object.values(fit.columnStyles).reduce((a, c) => a + (c.minCellWidth || 0), 0) * 1.12 + 14) } : {};      // a compact table instead of one stretched over the page
    draw({ startY: y, margin: tableMargin(ML, MR), ...tw, willDrawPage: paintBg, styles: { fontSize: fit.fontSize, cellPadding: 3, overflow: 'linebreak' }, headStyles: { ...head, fontSize: fit.fontSize }, columnStyles: fit.columnStyles, didParseCell: (d) => { if (d.section === 'head') d.cell.styles.halign = d.cell.colSpan > 1 ? 'center' : (fit.columnStyles[d.column.index] || {}).halign || 'left'; }, ...o }, sec);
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
    notes: (sec) => {                                                // each collection note by note: one column per instalment (I, II, III...) under the person
      const T = meta.tally, all = ((T && T.rows) || []).filter((w) => w.collections && w.collections.length); if (!all.length) return null;
      const label = (id, d) => (sec.cols.find((c) => c.id === id) || {}).label || d, showSum = (sec.cols.find((c) => c.id === 'sum') || { show: true }).show !== false;
      const roman = (n) => ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'][n - 1] || String(n), num = (n) => Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }), z = (n) => (n ? num(n) : '-');
      const make = (ws) => {
        const grp = (w) => w.collections.length + (showSum && w.collections.length > 1 ? 1 : 0), more = (w) => showSum && w.collections.length > 1;
        const head = [[label('denom', 'Note'), ...ws.map((w) => ({ content: w.name, colSpan: grp(w), styles: { halign: 'center' } }))], ['', ...ws.flatMap((w) => [...w.collections.map((c) => roman(c.seq)), ...(more(w) ? [label('sum', 'Total')] : [])])]];
        const line = (lab, f, bold) => [{ content: lab, styles: bold ? B : {} }, ...ws.flatMap((w) => [...w.collections.map((c) => ({ content: f(c), styles: bold ? B : {} })), ...(more(w) ? [{ content: f({ all: w.collections }), styles: B }] : [])])];
        const val = (d) => (c) => (c.all ? z(c.all.reduce((a, x) => a + ((x.notes || {})[d] || 0), 0)) : z((c.notes || {})[d]));
        const body = [500, 200, 100, 50, 20, 10].map((d) => line(String(d), val(d), false));
        if (ws.some((w) => w.collections.some((c) => c.other > 0))) body.push(line('Other', (c) => (c.all ? z(c.all.reduce((a, x) => a + (x.other || 0), 0)) : z(c.other)), false));
        body.push(line('Total (Rs.)', (c) => num(c.all ? c.all.reduce((a, x) => a + x.total, 0) : c.total), true));
        return { head, body };
      };
      // when everybody does not fit in one readable table, the people are split over rows (and the report runs on to a second page if it must)
      const chunks = []; let cur = [];
      for (const w of all) {
        if (cur.length && autofit(doc, { ...make([...cur, w]), avail: CW, max: maxFont }).fontSize < 6.5) { chunks.push(cur); cur = [w]; } else cur.push(w);
      }
      chunks.push(cur);
      const parts = chunks.map(make);
      return { ...parts[0], parts: parts.length > 1 ? parts : undefined };
    },
    givers: (sec) => {
      const g = (s.debt && s.debt.byGiver) || []; if (!g.length) return null;
      const n = g.reduce((a, x) => a + x.count, 0), t = g.reduce((a, x) => a + x.amount, 0);
      return { head: headOf(sec), body: [...g.map((x) => rowOf(sec, { name: x.name, count: String(x.count), amount: rs(x.amount) })), rowOf(sec, { name: { content: 'Total', styles: B }, count: { content: String(n), styles: B }, amount: { content: rs(t), styles: B } })] };
    },
    collection: (sec) => ({ head: headOf(sec), body: (s.workers || []).map((w) => rowOf(sec, { worker: w.name, sales: rs(w.sales), credit: rs(w.credit), needed: rs(w.collection) })) }),
  };

  build.tally = (sec) => {
    const T = meta.tally; if (!T || !T.rows || !T.rows.length) return null;
    const cols = visible(sec);
    const body = T.rows.map((w) => { const d = Math.round((w.handed - w.needed) * 100) / 100;
      const g = sg(d); return rowOf(sec, { worker: w.name, needed: rs(w.needed), counted: rs(w.handed), diff: { content: g.text, styles: { ...B, textColor: g.color } } }); });
    const tn = T.rows.reduce((a, w) => a + w.needed, 0), th = T.rows.reduce((a, w) => a + w.handed, 0), td = Math.round((th - tn) * 100) / 100;
    const gt = sg(td); body.push(rowOf(sec, { worker: { content: 'Total', styles: B }, needed: { content: rs(tn), styles: B }, counted: { content: rs(th), styles: B }, diff: { content: gt.text, styles: { ...B, textColor: gt.color } } }));
    if (T.tallied_at) body.push([{ content: `Cash counted by ${T.tallied_by || 'owner'} on ${new Date(T.tallied_at).toLocaleString('en-IN')}`, colSpan: cols.length, styles: { fontStyle: 'italic', textColor: [110, 110, 110] } }]);
    return { head: headOf(sec), body };
  };

  doc.lastAutoTable = null;
  // Once the owner has confirmed the count, the Cash tally takes the place of Collection (same spot, same side-by-side with Credit).
  const final = !!(meta.tally && meta.tally.tallied_at);
  let secs = R.sections.filter((x) => x.show);
  const tsec = secs.find((x) => x.id === 'tally'), ci = secs.findIndex((x) => x.id === 'collection');
  if (final && tsec && ci >= 0) { secs[ci] = { ...tsec, id: 'collection', asTally: true }; secs = secs.filter((x) => x !== tsec); }
  else if (!final) secs = secs.filter((x) => x.id !== 'tally');
  const shown = secs.map((x) => ({ sec: x, t: x.asTally ? build.tally(x) : build[x.id](x) })).filter((x) => x.t);
  const half = (title, t, left, right, top, sec) => {
    const fit = autofit(doc, { head: t.head, body: t.body, avail: halfAvail, max: maxFont });
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11 * SCALE); doc.text(title, left, top - 5);
    draw({ startY: top, margin: tableMargin(left, right), willDrawPage: paintBg, styles: { fontSize: fit.fontSize, cellPadding: 3, overflow: 'linebreak' }, headStyles: { ...head, fontSize: fit.fontSize }, columnStyles: fit.columnStyles, head: t.head, body: t.body,
      didParseCell: (d) => { if (d.section === 'head') d.cell.styles.halign = d.cell.colSpan > 1 ? 'center' : (fit.columnStyles[d.column.index] || {}).halign || 'left'; } }, sec);
    return doc.lastAutoTable.finalY;
  };
  // how wide a table needs to be (so small tables stay small and can share a row)
  const need = (t, avail) => { const f = autofit(doc, { head: t.head, body: t.body, avail, max: maxFont }); return { f, w: Object.values(f.columnStyles).reduce((x, c) => x + (c.minCellWidth || 0), 0) }; };
  const wrapW = (t, avail) => Math.min(avail, need(t, avail).w * 1.12 + 14);
  // a compact table at `left` with the title above it (used beside other blocks)
  const placed = (title, t, sec, left, width, top) => {
    const { f } = need(t, width);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11 * SCALE); doc.text(title, left, top - 5);
    draw({ startY: top, margin: tableMargin(left, W - left - width), tableWidth: width, willDrawPage: paintBg, styles: { fontSize: f.fontSize, cellPadding: 3, overflow: 'linebreak' }, headStyles: { ...head, fontSize: f.fontSize }, columnStyles: f.columnStyles, head: t.head, body: t.body,
      didParseCell: (d) => { if (d.section === 'head') d.cell.styles.halign = d.cell.colSpan > 1 ? 'center' : (f.columnStyles[d.column.index] || {}).halign || 'left'; } }, sec);
    return doc.lastAutoTable.finalY;
  };

  // Date and shift (the shift's name below the date) on the left; the dip & stock table on the right when it fits there, otherwise it follows below.
  {
    const lines = [];
    if (R.date_line) {
      lines.push([`${dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} - ${dt.toLocaleDateString('en-IN', { weekday: 'long' })}`, 12 * SCALE, true, false]);
      lines.push([`Shift ${s.shift.no}${SHIFT_NAMES[s.shift.no] ? ' - ' + SHIFT_NAMES[s.shift.no] : ''}`, 11 * SCALE, true, false]);
    }
    if (R.closed_by && (meta.lockedBy || meta.lockedAt)) lines.push([`Closed by ${meta.lockedBy || ''} ${meta.lockedAt ? 'on ' + new Date(meta.lockedAt).toLocaleString('en-IN') : ''}`, 9, false, true]);
    let maxW = 0, ly = headTop;
    lines.forEach(([t, size, bold, grey], i) => { doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(grey ? 110 : 0); maxW = Math.max(maxW, doc.getTextWidth(t)); if (i) ly += size + 3; doc.text(t, ML, ly); });
    doc.setTextColor(0); doc.setFont('helvetica', 'normal');
    const leftBottom = lines.length ? ly + 6 : headTop - 12;
    let done = false;
    if (lines.length && shown[0] && shown[0].sec.id === 'stock') {
      const room = CW - maxW - 28, sw = wrapW(shown[0].t, CW);
      if (sw <= room) { const e = placed(shown[0].sec.title, shown[0].t, shown[0].sec, W - MR - sw, sw, headTop + 10); doc.lastAutoTable.finalY = Math.max(e, leftBottom); shown.shift(); done = true; }
    }
    if (!done) { doc.lastAutoTable = null; y = leftBottom; }
  }

  for (let i = 0; i < shown.length; i++) {
    const a = shown[i], b = shown[i + 1];
    // Credit and Collection side by side when they sit next to each other (stacked when the lists are long or would be too small)
    if (b && ((a.sec.id === 'credit' && b.sec.id === 'collection') || (a.sec.id === 'collection' && b.sec.id === 'credit'))) {
      const tight = (t) => autofit(doc, { head: t.head, body: t.body, avail: halfAvail, max: maxFont }).fontSize < 6.75;
      const stacked = a.t.body.length > 22 || b.t.body.length > 22 || tight(a.t) || tight(b.t);
      if (!stacked) {
        y = (doc.lastAutoTable ? doc.lastAutoTable.finalY : y) + 14; if (y > limit - 150) { y = newPage(); }
        const top = y + 5, e1 = half(a.sec.title, a.t, ML, W - midX + 6, top, a.sec), e2 = half(b.sec.title, b.t, midX + 6, MR, top, b.sec);
        doc.lastAutoTable.finalY = Math.max(e1, e2); i++; continue;
      }
    }
    if (a.t.parts) {                                                  // a split notes table: one part under the other
      section(a.sec.title);
      a.t.parts.forEach((pt, k) => { if (k) { y = doc.lastAutoTable.finalY + 12; } table(pt, a.sec, true); });
      continue;
    }
    // Cash collected (notes) and Credit given by share a row when both are small enough; otherwise the second one moves to the next row
    if (b && !b.t.parts && ((a.sec.id === 'notes' && b.sec.id === 'givers') || (a.sec.id === 'givers' && b.sec.id === 'notes'))) {
      const wa = wrapW(a.t, CW), wb = wrapW(b.t, CW);
      if (wa + wb + 18 <= CW && a.t.body.length <= 22 && b.t.body.length <= 22) {
        y = (doc.lastAutoTable ? doc.lastAutoTable.finalY : y) + 14; if (y > limit - 150) { y = newPage(); }
        const top = y + 5, e1 = placed(a.sec.title, a.t, a.sec, ML, wa, top), e2 = placed(b.sec.title, b.t, b.sec, ML + wa + 18, wb, top);
        doc.lastAutoTable.finalY = Math.max(e1, e2); i++; continue;
      }
    }
    section(a.sec.title); table(a.t, a.sec, a.sec.id === 'notes' || a.sec.id === 'givers');
  }

  if (R.page_numbers || meta.footer) {
    const pages = doc.getNumberOfPages(), fy = H - BOT - 3;
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setTextColor(130);
      if (R.page_numbers) { doc.setFontSize(8); doc.text(`Page ${i} of ${pages}`, W - MR, fy, { align: 'right' }); }
      if (meta.footer) { doc.setFontSize(fitFont(doc, meta.footer, CW - 70, 8, 5)); doc.text(meta.footer, ML, fy); }
    }
  }
  return doc;
}
// fetch the PDF libraries early (while the report is on screen) so the button answers at once
export const preloadPdf = () => Promise.all([import('jspdf'), import('jspdf-autotable'), import('./pdfFonts.js').then((m) => m.loadFonts(false))]).catch(() => {});
const STALE = /dynamically imported module|Importing a module script failed/i;
export async function downloadShiftPdf(s, meta) {
  try {
    const { makeCleanPdf } = await import('./reportPdf.js');
    const doc = await makeCleanPdf(s, meta);
    const sh = s.shift || (meta && meta.shift) || {};
    doc.save(`shift-report-${sh.date || 'shift'}-shift${sh.no || ''}.pdf`);
  } catch (e) {
    // a tab left open across an update asks for files that no longer exist: say so, then load the new version (once)
    if (STALE.test(String((e && e.message) || e))) {
      let again = true; try { again = !sessionStorage.getItem('pdf-reloaded'); sessionStorage.setItem('pdf-reloaded', '1'); } catch { /* ignore */ }
      if (again) { toast('The app was updated. Reloading…', 'warn'); setTimeout(() => location.reload(), 1200); return; }
    }
    throw e;
  }
}
