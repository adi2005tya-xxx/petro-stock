// Dip reading -> litres, using the chart formula:  stock = VOLUME(cm) + mm x DIFF(cm)
// The reading is typed as cm.mm, e.g. 150.7 = 150 cm and 7 mm. The digit after the point is millimetres (0-9).
// chart rows: [dip_cm, volume_litres, diff_litres_per_mm | null]. A missing DIFF is worked out as (volume - volume of the row below) / 10.

export function parseDip(text) {
  const t = String(text ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d)?$/.test(t)) return { error: /^\d+\.\d\d+$/.test(t) ? 'After the point type only the millimetres (0 to 9), like 150.7' : 'Type the dip like 150.7 (cm, then mm after the point)' };
  const [c, m = '0'] = t.split('.');
  return { cm: Number(c), mm: Number(m) };
}

export function describeDip(chart, text) {
  const p = parseDip(text);
  if (p.error) return p;
  const byDip = new Map(chart.map((r) => [r[0], r]));
  const row = byDip.get(p.cm) || (p.cm === 0 && chart[0][0] === 1 ? [0, 0, null] : null);       // 0 cm = empty; the first mm uses the slope of the first row
  if (!row) return { error: `Dip ${p.cm} cm is outside the chart (${chart[0][0]} to ${chart[chart.length - 1][0]} cm)` };
  const prev = byDip.get(p.cm - 1);
  const diff = row[2] != null ? row[2] : p.cm === 0 ? Math.round((chart[0][1] / 10) * 100) / 100 : Math.round(((row[1] - (prev ? prev[1] : 0)) / 10) * 100) / 100;
  const litres = Math.round((row[1] + p.mm * diff) * 100) / 100;
  return { cm: p.cm, mm: p.mm, volume: row[1], diff, litres };
}
export const litresFromDip = (chart, text) => { const d = describeDip(chart, text); return d.error ? null : d.litres; };
