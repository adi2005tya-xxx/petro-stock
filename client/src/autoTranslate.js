import { lang } from './i18n.js';
import { swapNames } from './translit.js';
import { UI, MONTHS, MONTHS_FULL, WEEKDAYS } from './uiText.js';

// When the person has chosen मराठी or हिंदी, every English text on the screen that is in uiText.js is swapped for its translation, wherever it comes from
// (a label, a button, a placeholder, a message). Texts that are not in the list stay English. Names, numbers and amounts are never touched.
const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'NOSCRIPT', 'CODE']);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MON_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function makeTranslator(L) {
  const exact = new Map(), pats = [];
  for (const [en, v] of Object.entries(UI)) {
    const t = v[L]; if (!t) continue;
    if (/\{\w+\}/.test(en)) pats.push([new RegExp('^' + en.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '(.+?)') + '$'), t, en.length, [...en.matchAll(/\{(\w+)\}/g)].map((x) => x[1])]);
    else exact.set(en, t);
  }
  pats.sort((a, b) => b[2] - a[2]);
  const dates = (s) => s
    .replace(/\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g, (m, d, mo) => `${d} ${MONTHS[L][MON.indexOf(mo)]}`)
    .replace(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\b(?= \d{4})/g, (mo) => MONTHS_FULL[L][MON_FULL.indexOf(mo)])
    .replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)(?:day)?\b(?=, ?\d)/g, (w) => WEEKDAYS[L][w.slice(0, 3)] || w);
  const one = (k) => {
    if (exact.has(k)) return exact.get(k);
    for (const [re, v, , names] of pats) {
      const m = re.exec(k);
      if (m && (k.includes(' · ') && !re.source.includes(' · ') && m.slice(1).some((x) => x.includes(' · ')))) continue;       // a wildcard never swallows several parts of a line: those are translated one by one
      if (m) { const cap = {}; names.forEach((nm, i) => { cap[nm] = (m[i + 1] || '').trim(); }); return v.replace(/\{(\w+)\}/g, (_, nm) => (one(cap[nm]) ?? cap[nm])); }      // the words in each {x} are translated too, and go where the translation wants them
    }
    for (const sep of [' · ', ' + ', ', ']) {                          // a line made of several parts: each part is translated on its own
      if (!k.includes(sep)) continue;
      const parts = k.split(sep), tp = parts.map((p) => one(p.trim()));
      if (tp.some((x) => x != null)) return tp.map((x, i) => x ?? parts[i]).join(sep);
    }
    return null;
  };
  return (s) => {
    const k = String(s).replace(/\s+/g, ' ').trim(); if (!k || !/[A-Za-z]/.test(k)) return s;
    const t = one(k);
    return swapNames(dates(t != null ? String(s).replace(String(s).trim(), t) : s));
  };
}

export function startAutoTranslate() {
  const L = lang(); if (L === 'en' || !UI) return () => {};
  const fix = makeTranslator(L);
  const text = (n) => { const v = fix(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; };
  const attrs = (e) => { for (const a of ATTRS) { const v = e.getAttribute && e.getAttribute(a); if (v) { const t = fix(v); if (t !== v) e.setAttribute(a, t); } } };
  const walk = (root) => {
    if (root.nodeType === 3) { if (!root.parentElement || !SKIP.has(root.parentElement.tagName)) text(root); return; }
    if (root.nodeType !== 1 || SKIP.has(root.tagName)) return;
    attrs(root);
    for (const e of root.querySelectorAll('[placeholder],[aria-label],[title],[alt]')) attrs(e);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement && SKIP.has(n.parentElement.tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    for (let n = w.nextNode(); n; n = w.nextNode()) text(n);
  };
  let queue = new Set(), scheduled = false;
  const flush = () => { scheduled = false; const q = queue; queue = new Set(); for (const n of q) if (n.isConnected !== false) walk(n); };
  const later = (n) => { queue.add(n); if (!scheduled) { scheduled = true; (window.requestAnimationFrame || setTimeout)(flush); } };
  const mo = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'childList') m.addedNodes.forEach(later);
      else if (m.type === 'characterData') later(m.target);
      else if (m.type === 'attributes') later(m.target);
    }
  });
  const go = () => { walk(document.body); mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS }); };
  if (document.body) go(); else document.addEventListener('DOMContentLoaded', go);
  try { document.documentElement.lang = L; } catch { /* ignore */ }
  return () => mo.disconnect();
}
