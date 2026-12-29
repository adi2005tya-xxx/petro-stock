import { tr, lang } from '../i18n.js';

// The columns of the Daily Sales Report for one product, built from the pump's own tanks and nozzles (never a fixed count).
// A column: { id, group, groupLabel, label, get(row), kind, def (shown by default), w (default width) }.
export const monthName = (m) => new Date(2000, m - 1, 1).toLocaleString(lang() === 'mr' ? 'mr-IN' : lang() === 'hi' ? 'hi-IN' : 'en-IN', { month: 'long' });

export function columnsFor(p) {
  const cols = [{ id: 'date', group: 'date', groupLabel: '', label: tr('dsr.date'), kind: 'date', def: true, w: 78, get: (r) => r.day }];
  for (const t of p.tanks) {
    cols.push({ id: 'dip:' + t.id, group: 'tank:' + t.id, groupLabel: t.label, label: tr('dsr.dip'), kind: 'dec1', def: true, w: 64, get: (r) => (r.dip ? r.dip[t.id] : undefined), mark: 'dip:' + t.id });
    cols.push({ id: 'water:' + t.id, group: 'tank:' + t.id, groupLabel: t.label, label: tr('dsr.water'), kind: 'dec1', def: true, w: 72, get: (r) => (r.water ? r.water[t.id] : undefined), optionalBlank: true });
  }
  cols.push({ id: 'openStock', group: 'o', groupLabel: '', label: tr('dsr.openStock'), kind: 'int', def: true, w: 88, get: (r) => r.openStock, mark: 'openStock' });
  cols.push({ id: 'receipt', group: 'o', groupLabel: '', label: tr('dsr.receipt'), kind: 'int', def: true, w: 76, get: (r) => r.receipt, zeroBlank: true });
  cols.push({ id: 'totalStock', group: 'o', groupLabel: '', label: tr('dsr.total'), kind: 'int', def: true, w: 88, get: (r) => r.totalStock, mark: 'totalStock' });
  for (const n of p.nozzles) cols.push({ id: 'meter:' + n.id, group: 'meters', groupLabel: tr('dsr.meters'), label: n.machine ? `${n.machine} · ${n.label}` : n.label, kind: 'dec3', def: true, w: 104, get: (r) => (r.meters ? r.meters[n.id] : undefined), mark: 'meter:' + n.id });
  cols.push({ id: 'testing', group: 'o', groupLabel: '', label: tr('dsr.testing'), kind: 'int', def: true, w: 70, get: (r) => r.testing });
  cols.push({ id: 'sales', group: 'o', groupLabel: '', label: tr('dsr.sales'), kind: 'int', def: true, w: 78, get: (r) => r.sales, mark: 'sales' });
  cols.push({ id: 'cum', group: 'o', groupLabel: '', label: tr('dsr.cum'), kind: 'int', def: true, w: 96, get: (r) => r.cum });
  cols.push({ id: 'net', group: 'o', groupLabel: '', label: tr('dsr.net'), kind: 'int', def: false, w: 84, get: (r) => r.net });
  cols.push({ id: 'variation', group: 'o', groupLabel: '', label: tr('dsr.var'), kind: 'int', def: false, w: 96, get: (r) => r.variation });
  return cols;
}

// The saved arrangement (order, hidden, widths) laid over the full list; columns the saved layout does not know yet (a new nozzle) come in at their default place.
export function arrange(cols, layout) {
  const by = new Map(cols.map((c) => [c.id, c]));
  const hidden = new Set(layout ? layout.hidden || [] : cols.filter((c) => !c.def).map((c) => c.id));
  const order = layout && layout.order && layout.order.length ? [...layout.order.filter((id) => by.has(id)), ...cols.map((c) => c.id).filter((id) => !layout.order.includes(id))] : cols.map((c) => c.id);
  const widths = (layout && layout.widths) || {};
  const all = order.map((id) => ({ ...by.get(id), width: widths[id] || by.get(id).w, hidden: hidden.has(id) }));
  return { all, shown: all.filter((c) => !c.hidden) };
}

const fmt = (kind, v) => {
  if (v === null || v === undefined) return '';
  const o = kind === 'dec3' ? { maximumFractionDigits: 3 } : kind === 'dec1' ? { maximumFractionDigits: 2 } : { maximumFractionDigits: 3 };
  return Number(v).toLocaleString('en-IN', o);
};
// What to show in a cell: text and whether it is a gap that should be marked (a figure that should exist but does not)
export function cellOf(c, r) {
  if (c.kind === 'date') return { text: String(r.day).padStart(2, '0'), gap: false };
  if (r.future || !r.has) return { text: '', gap: false };
  const v = c.get(r);
  if (v === null || v === undefined) return { text: '', gap: !c.optionalBlank && (c.mark ? !!(r.marks && r.marks[c.mark]) : c.id === 'cum' ? r.sales === null : false), reason: c.mark && r.marks ? r.marks[c.mark] : null };
  if (c.zeroBlank && Number(v) === 0) return { text: '', gap: false };
  return { text: fmt(c.kind, v), gap: false, partial: c.id === 'sales' && r.marks && r.marks.sales === 'partial' };
}
