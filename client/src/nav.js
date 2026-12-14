import { useEffect, useRef } from 'react';

// Makes the phone's Back button go ONE step back inside the app (e.g. customer picked -> customer list)
// instead of leaving the site. While `active` is true one history entry is held for that step.
export function useBackStep(active, onClose) {
  const pushed = useRef(false), cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => {
    if (active && !pushed.current) { history.pushState({ step: 1 }, ''); pushed.current = true; }
    if (!active && pushed.current) { pushed.current = false; history.back(); }       // closed with the on-screen button: drop our entry
  }, [active]);
  useEffect(() => {
    const onPop = () => { if (pushed.current) { pushed.current = false; cb.current(); } };   // closed with the phone's Back button
    window.addEventListener('popstate', onPop);
    return () => { window.removeEventListener('popstate', onPop); if (pushed.current) { pushed.current = false; history.back(); } };
  }, []);
}
