import { useEffect, useState } from 'react';
// true while the media query matches (re-evaluated on resize)
export function useMedia(query) {
  const get = () => { try { return window.matchMedia(query).matches; } catch { return false; } };
  const [m, set] = useState(get);
  useEffect(() => { const mq = window.matchMedia(query); const f = () => set(mq.matches); f(); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); }, [query]);
  return m;
}
export const useWide = () => useMedia('(min-width: 1024px)');
export const usePhone = () => useMedia('(max-width: 639px)');
export const useXWide = () => useMedia('(min-width: 1200px)');
