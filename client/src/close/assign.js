// Who handled what, for the report: "Name | Product" (or "Machine | Worker" when the owner's rule is by machine). Empty when nobody was put on a nozzle.
export function assignRows(s) {
  const mode = s && s.assign && s.assign.mode === 'machine' ? 'machine' : 'product';
  const out = [], seen = new Set();
  for (const m of (s && s.meters) || []) {
    if (!m.worker || m.unused) continue;
    const row = mode === 'machine' ? [m.machine_name || m.label, m.worker] : [m.worker, m.fuel];
    const k = row.join('|'); if (seen.has(k)) continue; seen.add(k); out.push(row);
  }
  return { mode, rows: out };
}
