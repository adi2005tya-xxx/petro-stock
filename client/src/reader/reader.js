// Free, offline reader for dot-matrix LCD digits. Pure functions (no DOM) so they can be unit-tested.
// Pipeline: gray image -> ink mask (adaptive) -> text line -> glyph segments -> normalised vectors -> nearest template.
export const GW = 8, GH = 12;                 // glyph grid
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function boxBlur(src, w, h, r) {              // separable box blur, float output
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let s = 0; const o = y * w;
    for (let x = -r; x <= r; x++) s += src[o + clamp(x, 0, w - 1)];
    for (let x = 0; x < w; x++) { tmp[o + x] = s / n; s += src[o + clamp(x + r + 1, 0, w - 1)] - src[o + clamp(x - r, 0, w - 1)]; }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[clamp(y, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) { out[y * w + x] = s / n; s += tmp[clamp(y + r + 1, 0, h - 1) * w + x] - tmp[clamp(y - r, 0, h - 1) * w + x]; }
  }
  return out;
}
const pct = (arr, p) => { const a = Float32Array.from(arr).sort(); return a[Math.floor((a.length - 1) * p)]; };

// ink mask: 1 where text. Works for dark-on-light and light-on-dark, with uneven lighting.
export function inkMask(gray, w, h) {
  const small = boxBlur(gray, w, h, Math.max(1, Math.round(h / 55)));      // merges the dots into strokes
  const bg = boxBlur(gray, w, h, Math.max(4, Math.round(h / 3)));          // local background
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = bg[i] - small[i];             // >0 where darker than surroundings
  const hi = pct(d, 0.97), lo = pct(d, 0.03);
  const sign = Math.abs(lo) > Math.abs(hi) ? -1 : 1;                       // text lighter than bg -> flip
  const top = sign > 0 ? hi : -lo;
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < d.length; i++) ink[i] = d[i] * sign > top * 0.45 ? 1 : 0;
  return ink;
}

// longest vertical run of rows that contain ink (the text line)
function textBand(ink, w, h) {
  const rows = new Float32Array(h);
  for (let y = 0; y < h; y++) { let c = 0; for (let x = 0; x < w; x++) c += ink[y * w + x]; rows[y] = c; }
  const mx = Math.max(...rows); if (mx < 3) return null;
  const on = Array.from(rows, (c) => c > mx * 0.18);
  let best = null, y = 0;
  while (y < h) {
    if (!on[y]) { y++; continue; }
    let y1 = y, gap = 0;
    for (let k = y; k < h; k++) { if (on[k]) { y1 = k; gap = 0; } else if (++gap > 3) break; }
    const len = y1 - y + 1, weight = rows.slice(y, y1 + 1).reduce((a, b) => a + b, 0);
    if (!best || weight > best.weight) best = { y0: y, y1, weight, len };
    y = y1 + 1;
  }
  return best && best.len >= h * 0.2 ? best : null;
}

export function glyphs(gray, w, h) {
  const ink = inkMask(gray, w, h), band = textBand(ink, w, h);
  if (!band) return { glyphs: [], band: null, ink };
  const bh = band.y1 - band.y0 + 1;
  const col = new Float32Array(w);
  for (let x = 0; x < w; x++) for (let y = band.y0; y <= band.y1; y++) col[x] += ink[y * w + x];
  const act = Array.from(col, (c) => c > bh * 0.06);
  let segs = [], x = 0;
  while (x < w) {
    if (!act[x]) { x++; continue; }
    let x1 = x; while (x1 + 1 < w && act[x1 + 1]) x1++;
    segs.push([x, x1]); x = x1 + 1;
  }
  const merged = [];                                         // merge tiny gaps (broken strokes)
  for (const s of segs) {
    const l = merged[merged.length - 1];
    if (l && s[0] - l[1] <= bh * 0.07) l[1] = s[1]; else merged.push([...s]);
  }
  const out = [];
  for (const [x0, x1] of merged) {
    if (x1 - x0 + 1 < bh * 0.05) continue;                    // specks
    if (x0 <= 1 || x1 >= w - 2) continue;                      // touching the crop edge = bezel/border
    let yt = band.y1, yb = band.y0;
    for (let yy = band.y0; yy <= band.y1; yy++) for (let xx = x0; xx <= x1; xx++) if (ink[yy * w + xx]) { yt = Math.min(yt, yy); yb = Math.max(yb, yy); }
    const wr = (x1 - x0 + 1) / bh, hr = (yb - yt + 1) / bh, lowY = (yt - band.y0) / bh;
    const vec = new Float32Array(GW * GH);
    for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
      const ya = band.y0 + (gy / GH) * bh, yb2 = band.y0 + ((gy + 1) / GH) * bh;
      const xa = x0 + (gx / GW) * (x1 - x0 + 1), xb = x0 + ((gx + 1) / GW) * (x1 - x0 + 1);
      let s = 0, n = 0;
      for (let yy = Math.floor(ya); yy < Math.max(Math.floor(ya) + 1, Math.ceil(yb2)); yy++)
        for (let xx = Math.floor(xa); xx < Math.max(Math.floor(xa) + 1, Math.ceil(xb)); xx++) { s += ink[clamp(yy, 0, h - 1) * w + clamp(xx, 0, w - 1)]; n++; }
      vec[gy * GW + gx] = s / n;
    }
    if (hr > 0.8 && wr < 0.15) continue;                       // thin tall bar = border, not a character
    out.push({ x0, x1, wr, hr, lowY, dot: hr < 0.3 && lowY > 0.45, vec });
  }
  return { glyphs: out, band, ink };
}

const dist = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; } return s / a.length; };

// templates: { '0': [number[]...], ..., '_': [..] }  ('_' = known non-digit such as N, Z, label letters)
export function classify(g, templates, maxDist = 0.09) {
  if (g.dot) return { ch: '.', d: 0 };
  let best = { ch: '?', d: Infinity };
  for (const [ch, list] of Object.entries(templates)) for (const t of list) {
    const d = dist(g.vec, t);
    if (d < best.d) best = { ch, d };
  }
  if (best.d > maxDist) return { ch: '?', d: best.d };
  return { ch: best.ch === '_' ? '?' : best.ch, d: best.d };
}

// Turn the glyph string into a reading: the digit run left of '.', plus decimals.
export function parseReading(str) {
  const m = str.match(/(\d+)\.(\d{2,3})(?!\d)/);
  if (!m) return '';
  return (m[1].replace(/^0+(?=\d)/, '') + '.' + m[2]);
}

export function readImage(gray, w, h, templates) {
  const { glyphs: gs, band, ink } = glyphs(gray, w, h);
  const cls = gs.map((g) => classify(g, templates));
  const text = cls.map((c) => c.ch).join('');
  return { text, reading: parseReading(text), glyphs: gs, cls, band, ink };
}

// Learn from a confirmed reading: align typed chars (digits and '.') to the LAST glyphs.
export function learn(templates, gs, typed, cap = 14) {
  const chars = typed.replace(/[^0-9.]/g, '').split('');
  if (!chars.length || chars.length > gs.length) return false;
  const tail = gs.slice(gs.length - chars.length);
  for (let i = 0; i < chars.length; i++) if ((chars[i] === '.') !== tail[i].dot) return false;   // sanity: dot position must agree
  tail.forEach((g, i) => {
    if (chars[i] === '.') return;
    const list = (templates[chars[i]] ||= []);
    list.push(Array.from(g.vec)); if (list.length > cap) list.shift();
  });
  return true;
}
