// "A similar name already exists" warning for the party/head picker (used by the app and the API)
const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
export function similarNames(name, list) {
  const n = norm(name); if (n.length < 3) return [];
  return list.filter((x) => { const m = norm(x); return m === n || (m.length >= 3 && (m.includes(n) || n.includes(m))) || (n.length >= 4 && lev(n, m) <= 1); }).slice(0, 3);
}
