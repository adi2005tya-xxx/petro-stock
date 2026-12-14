import { useEffect, useRef } from 'react';

// Makes the phone's Back button go ONE step back inside the app (customer picked -> customer list, an add panel -> the list, and so on)
// instead of leaving the site. Steps can be nested: the Back button always closes the innermost open step only.
const stack = [];          // open steps, innermost last
let skip = 0;              // popstate events that came from our own history.back() calls (closing a step with an on-screen button)

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    if (skip > 0) { skip--; return; }
    const top = stack.pop();
    if (top) top.close();
  });
}

function release(entry) {
  const i = stack.indexOf(entry);
  if (i >= 0) stack.splice(i, 1);
  skip++; history.back();                                  // drop the history entry that belonged to this step
}

export function useBackStep(active, onClose) {
  const entry = useRef(null), cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => {
    if (active && !entry.current) {
      const e = { close: () => { entry.current = null; cb.current(); } };
      entry.current = e; stack.push(e); history.pushState({ step: 1 }, '');
    } else if (!active && entry.current) {
      const e = entry.current; entry.current = null; release(e);      // closed with an on-screen button
    }
  }, [active]);
  useEffect(() => () => { if (entry.current) { const e = entry.current; entry.current = null; release(e); } }, []);   // screen left while the step was open
}
