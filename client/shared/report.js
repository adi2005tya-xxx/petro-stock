// The PDF shift report as a layout the admin can change: which sections, in what order, with which columns and labels.
export const SECTION_DEFS = {
  stock:      { title: 'Dip & stock',      cols: [['fuel', 'Fuel'], ['dip', 'Dip'], ['litres', 'Stock (L)']] },
  machines:   { title: 'Machines',         cols: [['name', 'Name'], ['open', 'Open'], ['close', 'Close'], ['diff', 'Diff (L)'], ['rate', 'Rate'], ['total', 'Total']] },
  extras:     { title: 'Additional sales', cols: [['item', 'Item'], ['by', 'Sold by'], ['amount', 'Amount']] },
  credit:     { title: 'Credit',           cols: [['name', 'Name'], ['petrol', 'Petrol'], ['diesel', 'Diesel']] },
  collection: { title: 'Collection',       cols: [['worker', 'Worker'], ['sales', 'Sales'], ['credit', 'Credit'], ['needed', 'Needed']] },
  tally:      { title: 'Cash tally',       cols: [['worker', 'Worker'], ['needed', 'Needed'], ['counted', 'Cash counted'], ['diff', 'Difference']] },   // after the owner confirms the count it takes the place of Collection
  notes:      { title: 'Cash collected (notes)', cols: [['denom', 'Note'], ['sum', 'Total']] },                                   // each collection, note by note: I, II, III per person
  givers:     { title: 'Credit given by',  cols: [['name', 'Salesperson'], ['count', 'Entries'], ['amount', 'Credit']] },                                  // who recorded the credit
};
export const SECTION_ORDER = Object.keys(SECTION_DEFS);
export const TEXT_SIZES = { small: 'Small', normal: 'Normal', large: 'Large' };

export const BORDERS = { none: 'No border', box: 'Thin box', thick: 'Thick box', grid: 'Grid (every cell)', dashed: 'Dashed box' };
const section = (id) => ({ id, show: true, border: { style: 'none', color: '#64748b' }, title: SECTION_DEFS[id].title, cols: SECTION_DEFS[id].cols.map(([c, label]) => ({ id: c, show: true, label })) });
// header: a letterhead on top of the PDF (company + firm logos, up to 3 lines, or one banner image).
// page: print area in millimetres from the edge of the A4 sheet, and an optional A4 sheet (scan of the pre-printed paper) drawn behind everything.
export const DEFAULT_REPORT = { title: 'Shift Report', date_line: true, closed_by: true, page_numbers: true, head_color: '#0f7a3d', text_size: 'normal',
  header: { show: false, logos: true, line1: '', line2: '', line3: '', image: '' },
  page: { bg: '', bg_pages: 'all', top: 11.5, bottom: 12, left: 12.7, right: 12.7 },
  sections: SECTION_ORDER.map(section) };

const dataImg = (v, max) => { const s = String(v || ''); return /^data:image\/(png|jpe?g|webp);base64,[a-z0-9+/=]+$/i.test(s) && s.length <= max ? s : ''; };
const mm = (v, d, lo = 0, hi = 120) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n * 10) / 10)) : d; };
const str = (v, n, d) => { const s = String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, n); return s || d; };
// A complete, safe layout (anything missing or invalid falls back to the standard report)
export function mergeReport(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const seen = new Set(), sections = [];
  for (const x of Array.isArray(r.sections) ? r.sections : []) {
    if (!x || !SECTION_DEFS[x.id] || seen.has(x.id)) continue;
    seen.add(x.id);
    const def = SECTION_DEFS[x.id], have = new Set(), cols = [];
    for (const c of Array.isArray(x.cols) ? x.cols : []) {
      const d = def.cols.find((k) => k[0] === c?.id); if (!d || have.has(d[0])) continue;
      have.add(d[0]); cols.push({ id: d[0], show: c.show !== false, label: str(c.label, 24, d[1]) });
    }
    for (const [cid, label] of def.cols) if (!have.has(cid)) cols.push({ id: cid, show: true, label });
    if (!cols.some((c) => c.show)) cols.forEach((c) => { c.show = true; });
    const bd = x.border || {};
    sections.push({ id: x.id, show: x.show !== false, border: { style: BORDERS[bd.style] ? bd.style : 'none', color: /^#[0-9a-f]{6}$/i.test(String(bd.color || '')) ? bd.color : '#64748b' }, title: str(x.title, 40, def.title), cols });
  }
  for (const id of SECTION_ORDER) if (!seen.has(id)) sections.push(section(id));
  return {
    // the old default title carried the firm name; the letterhead / printed sheet has it already
    title: str(r.title === '{pump} - Shift Report' ? '' : r.title, 80, DEFAULT_REPORT.title), date_line: r.date_line !== false, closed_by: r.closed_by !== false, page_numbers: r.page_numbers !== false,
    head_color: /^#[0-9a-f]{6}$/i.test(String(r.head_color || '')) ? r.head_color : DEFAULT_REPORT.head_color,
    text_size: TEXT_SIZES[r.text_size] ? r.text_size : 'normal',
    header: (() => { const h = r.header || {}; return { show: h.show === true, logos: h.logos !== false, line1: str(h.line1, 90, ''), line2: str(h.line2, 90, ''), line3: str(h.line3, 90, ''), image: dataImg(h.image, 450000) }; })(),
    page: (() => { const g = r.page || {}, D = DEFAULT_REPORT.page; const left = mm(g.left, D.left, 0, 90), right = mm(g.right, D.right, 0, 90);
      return { bg: dataImg(g.bg, 1100000), bg_pages: g.bg_pages === 'first' ? 'first' : 'all', top: mm(g.top, D.top, 0, 150), bottom: mm(g.bottom, D.bottom, 0, 150), left, right: left + right > 160 ? D.right : right }; })(),
    sections,
  };
}

const C = (seq, notes, other = 0) => ({ seq, notes, other, total: Object.entries(notes).reduce((a, [d, n]) => a + d * n, 0) + other });
export const SAMPLE_TALLY = { tallied_by: 'Owner', tallied_at: '2026-12-14T11:00:00Z', rows: [
  { name: 'Raju Patil', needed: 8805, handed: 8805, collections: [C(1, { 500: 10, 200: 5 }), C(2, { 500: 4, 100: 8 }), C(3, { 500: 2, 50: 1 }, 5)] },
  { name: 'Sunil More', needed: 13173.46, handed: 12900, collections: [C(1, { 500: 20, 200: 5, 100: 5 }, 400), C(2, { 500: 3, 200: 2 })] }] };
// Example numbers for the preview in the admin
export const SAMPLE_SUMMARY = {
  shift: { date: '2026-12-14', no: 1 },
  stock: [{ tank: 'T1', fuel: 'Petrol', dip: 155.3, litres: 17163.4 }, { tank: 'T2', fuel: 'Diesel', dip: 78.3, litres: 7357.4 }],
  meters: [
    { nozzle_id: 1, label: 'M1 Petrol', fuel: 'Petrol', opening: 12345.678, closing: 12445.678, litres: 100, rate: 101.05, amount: 10105 },
    { nozzle_id: 2, label: 'M1 Diesel', fuel: 'Diesel', opening: 1234567.89, closing: 1234767.89, litres: 200, rate: 95.67, amount: 19134 },
  ],
  fuelTotals: { Petrol: { litres: 100, amount: 10105 }, Diesel: { litres: 200, amount: 19134 } },
  extras: { items: [{ item: 'Engine oil', worker: 'Raju Patil', amount: 1200 }], total: 1200 },
  debt: { customers: [{ name: 'Ramesh Kumar', Petrol: { amount: 2500 }, Diesel: { amount: 956.7 } }, { name: 'Sharma Transport', Petrol: { amount: 0 }, Diesel: { amount: 5003.84 } }], Petrol: { amount: 2500 }, Diesel: { amount: 5960.54 }, total: 8460.54, byGiver: [{ name: 'Raju Patil', count: 2, amount: 3456.7 }, { name: 'Sunil More', count: 1, amount: 5003.84 }] },
  workers: [{ name: 'Raju Patil', sales: 11305, credit: 2500, collection: 8805 }, { name: 'Sunil More', sales: 19134, credit: 5960.54, collection: 13173.46 }],
};
