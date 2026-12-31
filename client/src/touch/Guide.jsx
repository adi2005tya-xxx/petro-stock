import { useEffect } from 'react';

// A gentle guide for new users: the next box to fill in (the first empty one on the open form, step or pop-up) pulses softly, and moves on when it is filled.
// Mounted once for the whole app. Nothing is changed on the screens; boxes marked data-noguide (searches, optional notes) are left alone.
// Buttons that must be chosen (for example "Given by") carry data-need while nothing is chosen, and the "Choose" boxes of the crew step carry the class "empty".
const FIELD = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=search]):not([type=range]):not([readonly]):not(:disabled),textarea:not(:disabled),button[data-need],button.crewpick.empty';
const ROOTS = ['.tsheet', '.modal .ccsheet', '.modal', '.wizwrap', 'form.card', '.card.compact', '.cashcount'];
let cur = null, timer = null;
const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
const empty = (e) => (e.tagName === 'BUTTON' ? true : !String(e.value || '').trim());
function pick() {
  timer = null;
  let target = null;
  for (const sel of ROOTS) {
    const roots = [...document.querySelectorAll(sel)].filter(visible);
    if (!roots.length) continue;
    const root = roots[roots.length - 1];                                        // the top-most open one
    target = [...root.querySelectorAll(FIELD)].find((e) => !e.closest('[data-noguide],[inert]') && !e.hasAttribute('data-noguide') && visible(e) && empty(e)) || null;
    break;
  }
  if (cur !== target) { if (cur) cur.classList.remove('guide-blink'); cur = target; if (cur) cur.classList.add('guide-blink'); }
}
const soon = () => { if (!timer) timer = setTimeout(pick, 120); };
export default function Guide() {
  useEffect(() => {
    const mo = new MutationObserver(soon); mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-need'] });
    ['input', 'change', 'click'].forEach((e) => document.addEventListener(e, soon, true)); soon();
    return () => { mo.disconnect(); ['input', 'change', 'click'].forEach((e) => document.removeEventListener(e, soon, true)); if (cur) cur.classList.remove('guide-blink'); cur = null; };
  }, []);
  return null;
}
