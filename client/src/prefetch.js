import { api } from './api.js';
// Lists a screen needs (dip chart, workers) are asked for as soon as Close shift opens, in step with the shift itself, and shared by the steps that use them.
const memo = new Map();
export function cached(path, ttl = 30000) {
  const m = memo.get(path); if (m && Date.now() - m.t < ttl) return m.p;
  const p = api(path); memo.set(path, { t: Date.now(), p }); p.catch(() => memo.delete(path)); return p;
}
export const forget = (path) => memo.delete(path);
