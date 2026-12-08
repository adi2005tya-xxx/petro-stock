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

// Remove big connected blobs (bezel, glare, borders). Characters are small; frames are huge.
function removeBlobs(ink, w, h) {
  const seen = new Uint8Array(w * h), stack = new Int32Array(w * h);
  for (let i = 0; i < ink.length; i++) {
    if (!ink[i] || seen[i]) continue;
    let sp = 0, n = 0, x0 = w, x1 = 0, y0 = h, y1 = 0; stack[sp++] = i; seen[i] = 1;
    const members = [];
    while (sp) {
      const k = stack[--sp], x = k % w, y = (k / w) | 0; members.push(k); n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && ink[k - 1] && !seen[k - 1]) { seen[k - 1] = 1; stack[sp++] = k - 1; }
      if (x < w - 1 && ink[k + 1] && !seen[k + 1]) { seen[k + 1] = 1; stack[sp++] = k + 1; }
      if (y > 0 && ink[k - w] && !seen[k - w]) { seen[k - w] = 1; stack[sp++] = k - w; }
      if (y < h - 1 && ink[k + w] && !seen[k + w]) { seen[k + w] = 1; stack[sp++] = k + w; }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (bw > h * 1.15 || bh > h * 0.92 || n > w * h * 0.1) for (const k of members) ink[k] = 0;
  }
  return ink;
}

// Candidate ink masks at several sensitivities / polarities (low light, glare and bezels vary a lot).
export function inkMasks(gray, w, h) {
  const small = boxBlur(gray, w, h, Math.max(1, Math.round(h / 55)));      // merges the dots into strokes
  const smooth = boxBlur(gray, w, h, Math.max(2, Math.round(h / 28)));       // for small, dotty text: fuse dots into strokes
  const sharp = boxBlur(gray, w, h, 1);                                    // for blurry frames, keep the thin strokes
  const res = [];
  for (const div of [3, 6]) {
    const bg = boxBlur(gray, w, h, Math.max(4, Math.round(h / div)));      // local background
    const d = new Float32Array(w * h);
    for (let i = 0; i < d.length; i++) d[i] = bg[i] - small[i];           // >0 where darker than surroundings
    const hi = pct(d, 0.97), lo = pct(d, 0.03);
    const first = Math.abs(lo) > Math.abs(hi) ? -1 : 1;
    for (const sign of [first, -first]) {
      const top = sign > 0 ? hi : -lo; if (!(top > 0)) continue;
      for (const f of [0.45, 0.3, 0.2, 0.12]) {
        const ink = new Uint8Array(w * h);
        for (let i = 0; i < d.length; i++) ink[i] = d[i] * sign > top * f ? 1 : 0;
        res.push(removeBlobs(ink, w, h));
      }
    }
  }
  // Local-contrast normalised variants: lift faint text on dim/low-contrast displays.
  for (const bgDiv of [16, 8]) for (const sm of [sharp, small, smooth]) {      // small background window = band-pass: finds thin strokes, ignores shading
    const bg6 = boxBlur(gray, w, h, Math.max(4, Math.round(h / bgDiv)));
    const d = new Float32Array(w * h), d2 = new Float32Array(w * h);
    for (let i = 0; i < d.length; i++) { d[i] = bg6[i] - sm[i]; d2[i] = d[i] * d[i]; }
    const en = boxBlur(d2, w, h, Math.max(4, Math.round(h / 4)));
    const nd = new Float32Array(w * h);
    for (let i = 0; i < nd.length; i++) nd[i] = d[i] / (Math.sqrt(en[i]) + 3);
    for (const sign of [1, -1]) for (const t of [0.9, 0.6, 1.2]) {
      const ink = new Uint8Array(w * h);
      for (let i = 0; i < nd.length; i++) ink[i] = nd[i] * sign > t ? 1 : 0;
      res.push(removeBlobs(ink, w, h));
    }
  }
  return res;
}
export const inkMask = (gray, w, h) => inkMasks(gray, w, h)[0];

// the text line: among bands of ink rows, the heaviest one that is tall enough to be characters
function textBand(ink, w, h) {
  const rows = new Float32Array(h);
  for (let y = 0; y < h; y++) { let c = 0; for (let x = 0; x < w; x++) c += ink[y * w + x]; rows[y] = c; }
  const ref = pct(rows, 0.9); if (ref < 3) return null;
  const on = Array.from(rows, (c) => c > ref * 0.2);
  let best = null, y = 0;
  while (y < h) {
    if (!on[y]) { y++; continue; }
    let y1 = y, gap = 0;
    for (let k = y; k < h; k++) { if (on[k]) { y1 = k; gap = 0; } else if (++gap > 3) break; }
    const len = y1 - y + 1, weight = rows.slice(y, y1 + 1).reduce((a, b) => a + b, 0);
    if (len >= h * 0.2 && len <= h * 0.95 && (!best || weight > best.weight)) best = { y0: y, y1, weight, len };
    y = y1 + 1;
  }
  return best;
}

export function glyphs(gray, w, h, inkIn) {
  const ink = inkIn || inkMask(gray, w, h), band = textBand(ink, w, h);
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

// Shape distance = 1 - correlation (ignores stroke thickness / brightness, so blurry live frames still match sharp templates).
const norm = (v) => { let m = 0; for (let i = 0; i < v.length; i++) m += v[i]; m /= v.length; let q = 0; const o = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) { o[i] = v[i] - m; q += o[i] * o[i]; } q = Math.sqrt(q) || 1; for (let i = 0; i < o.length; i++) o[i] /= q; return o; };
const dist = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return 1 - s; };
const tcache = new WeakMap();
const normList = (list) => { let c = tcache.get(list); if (!c || c.n !== list.length) { c = { n: list.length, v: list.map(norm) }; tcache.set(list, c); } return c.v; };

// templates: { '0': [number[]...], ..., '_': [..] }  ('_' = known non-digit such as N, Z, label letters)
export function classify(g, templates, maxDist = 0.4) {
  if (g.dot) return { ch: '.', d: 0 };
  const gv = norm(g.vec);
  let best = { ch: '?', d: Infinity }, second = Infinity;
  for (const [ch, list] of Object.entries(templates)) {
    const vs = normList(list);
    for (const t of vs) { const d = dist(gv, t); if (d < best.d) { if (best.ch !== ch) second = Math.min(second, best.d); best = { ch, d }; } else if (ch !== best.ch && d < second) second = d; }
  }
  if (best.d > maxDist) return { ch: '?', d: best.d };
  return { ch: best.ch === '_' ? '?' : best.ch, d: best.d, margin: second - best.d };
}

// Turn the glyph string into a reading: the digit run left of '.', plus decimals.
export function parseReading(str) {
  const m = str.match(/(\d+)\.(\d{2,3})(?!\d)/);
  if (!m) return '';
  return (m[1].replace(/^0+(?=\d)/, '') + '.' + m[2]);
}

export function readImage(gray, w, h, templates) {
  let best = null;
  for (const ink of inkMasks(gray, w, h)) {
    const { glyphs: gs, band } = glyphs(gray, w, h, ink);
    if (gs.length < 3) { if (!best) best = { text: '', reading: '', glyphs: gs, cls: [], band, ink, score: -1 }; continue; }
    const cls = gs.map((g) => classify(g, templates));
    const text = cls.map((c) => c.ch).join('');
    const reading = parseReading(text);
    const score = (reading ? 1000 : 0) + cls.filter((c) => /\d/.test(c.ch)).length * 10 + gs.length;
    if (!best || score > best.score) best = { text, reading, glyphs: gs, cls, band, ink, score };
    if (reading) break;                                    // good enough, stop early
  }
  return best;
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
