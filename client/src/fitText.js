// Universal rule: text never drops to a second line because it is too wide. If a short label or number does not fit on one line,
// its font is made a little smaller (down to 80%) until it does. Long paragraphs are left alone. Runs after the screen changes, never while typing.
const SEL = '.rtbl td,.rtbl th,.atttbl td,td.r,.stat b,.cs-cell b,.cs-w b,.cs-net b,.tile b,.ac-num';       // only figures and table cells that would break in two; never buttons, menus, headings or ordinary text
const MIN = 0.8;                                                           // never smaller than 80% of the normal size
let queued = false, busy = false;

function wraps(el) {
  if (getComputedStyle(el).whiteSpace === 'nowrap' && el.scrollWidth > el.clientWidth + 1) return true;       // a figure that cannot break is wider than its cell
  const lh = parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.25;
  return el.clientHeight > lh * 1.6;                                         // dropped to a second line
}
function fit(el) {
  if (el.children.length > 0 && el.querySelector('table,div,p,ul')) return;             // only simple text
  if (el.closest('.dsrtbl,.rj-app,[data-nofit]')) return;
  const text = (el.textContent || '').trim(); if (!text || text.length > 60) return;
  const cs = getComputedStyle(el); if (cs.display === 'none' || el.offsetParent === null) return;
  if (el.dataset.fit) el.style.fontSize = '';                                              // measure again from the normal size
  if (!wraps(el)) { delete el.dataset.fit; return; }
  const base = parseFloat(getComputedStyle(el).fontSize); let f = base;
  while (f > base * MIN && wraps(el)) { f -= 0.5; el.style.fontSize = f + 'px'; }
  el.dataset.fit = '1';
}
function run() {
  queued = false; if (busy) return; busy = true;
  try { for (const el of document.querySelectorAll(SEL)) fit(el); } catch { /* never break the screen */ } finally { busy = false; }
}
function schedule() { if (queued || busy) return; queued = true; (window.requestIdleCallback || ((f) => setTimeout(f, 120)))(run, { timeout: 600 }); }
export function startFitText() {
  new MutationObserver((m) => { if (m.some((r) => r.type === 'childList' || r.type === 'characterData')) schedule(); }).observe(document.body, { childList: true, subtree: true, characterData: true });
  window.addEventListener('resize', schedule); schedule();
}
