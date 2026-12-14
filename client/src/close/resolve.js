// Which meter does a scanned reading belong to? Uses what the app already knows:
//  1. the tag on the display (e.g. "1N"), once the app has learned it
//  2. the opening readings (= the last closing of each meter): the reading must be at or above a meter's opening and within a
//     plausible distance of it. When two meters are possible, the clearly nearer one wins; otherwise we ask.
export function resolveMeter({ meters, reading, label, labels = {}, maxJump = 3000 }) {
  const val = Number(reading);
  if (label && labels[label] && meters.some((m) => m.nozzle_id === labels[label])) return labels[label];
  const near = meters
    .filter((m) => m.opening != null && val >= m.opening && val - m.opening <= maxJump)
    .map((m) => ({ id: m.nozzle_id, d: val - m.opening }))
    .sort((a, b) => a.d - b.d);
  if (near.length === 1) return near[0].id;
  if (near.length > 1 && near[1].d >= near[0].d * 3 + 1) return near[0].id;
  return null;
}
