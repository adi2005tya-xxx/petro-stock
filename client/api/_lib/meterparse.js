// Turns what the reader (Gemini) answers about a pump display into clean readings.
// A display can show one litre counter ("NOZZLE A1 Cu.Vl 990705.962") or several, one line per nozzle ("2N0000557355.760" / "4N0000026043.850"):
// the digit(s) before the N are the nozzle number, the rest is the counter. The answer: [{ reading: '557355.760', label: '2N' }, …] top to bottom.
export const PROMPT =
  'This is a photo of a fuel dispenser (petrol pump) electronic display. It shows either ONE cumulative total litres counter, or SEVERAL, one per line, ' +
  'each line starting with a nozzle tag (for example "2N0000557355.760" and "4N0000026043.850": the "2N" and "4N" are tags, the rest is the counter). ' +
  'Find EVERY cumulative total litres/volume counter: a long number with a decimal point and usually 3 decimals (for example 317635.470, 990684.662 or 0000557355.760). ' +
  'Drop leading zeros. Ignore other labels such as "NOZZLE", "Cu.Vl", "Sale", "Up", "Down", "Litre", "ALARM". ' +
  'For each counter also give the nozzle tag shown with it: the characters at the start of its line like "2N" or "4N", or the code in a label like "NOZZLE A1" (just "A1"); null if none is visible. ' +
  'Reply with ONLY JSON: {"readings":[{"reading":"<the number exactly as shown, with its decimals>","label":"<nozzle tag or null>"}]} listing every counter from top to bottom. ' +
  'Use {"readings":[]} if no litre counter is clearly readable. Never guess digits you cannot see.';

const clean = (r) => {
  const m = r && r.reading != null ? String(r.reading).replace(/[,\s]/g, '').match(/\d+(\.\d+)?/) : null;
  if (!m) return null;
  const label = r.label ? String(r.label).toUpperCase().replace(/NOZZLE/g, '').replace(/[^A-Z0-9]/g, '').slice(0, 6) : '';
  return { reading: m[0].replace(/^0+(?=\d)/, ''), label: label || null };
};

export function parseReadings(text) {
  let out = {};
  try { out = JSON.parse(String(text).match(/\{[\s\S]*\}/)[0]); } catch { /* unreadable reply */ }
  const list = Array.isArray(out.readings) ? out.readings : out.reading != null ? [out] : [];       // an older style single answer still works
  const seen = new Set(), readings = [];
  for (const r of list.map(clean)) if (r && !seen.has(r.reading)) { seen.add(r.reading); readings.push(r); }
  return readings.slice(0, 6);
}
