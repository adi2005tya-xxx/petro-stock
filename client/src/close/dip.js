// Dip chart lookup: rows of [dip, litres] sorted by dip. Values between rows are interpolated. Returns null outside the chart.
export function litresFromDip(chart, dip) {
  if (!chart || chart.length < 2 || !Number.isFinite(dip)) return null;
  if (dip < chart[0][0] || dip > chart[chart.length - 1][0]) return null;
  for (let i = 1; i < chart.length; i++) {
    const [d0, l0] = chart[i - 1], [d1, l1] = chart[i];
    if (dip <= d1) return Math.round((d1 === d0 ? l1 : l0 + ((dip - d0) / (d1 - d0)) * (l1 - l0)) * 100) / 100;
  }
  return null;
}
