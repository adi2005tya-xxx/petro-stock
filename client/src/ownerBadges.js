import { useEffect, useState } from 'react';
import { api } from './api.js';

// The owner's red marks on the menu: Shifts = closed shifts waiting for the owner; Cash count = counts added since the owner last opened that screen.
const KEY = 'cc-seen-v1';
const seenAt = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const markSeen = () => { try { localStorage.setItem(KEY, new Date().toISOString()); } catch { /* ignore */ } };
export function useOwnerBadges(active, tab) {
  const [b, setB] = useState({ tally: 0, cash: 0 });
  useEffect(() => {
    if (!active) return undefined;
    if (tab === 'cash') markSeen();
    if (!seenAt()) markSeen();                                       // first time on this device: nothing is "new" yet
    let stop = false;
    const load = async () => {
      try {
        const [d, c] = await Promise.all([api('shifts?dashboard=1'), api('shifts?cashcount=list')]);
        const seen = new Date(seenAt() || Date.now());
        const cash = tab === 'cash' ? 0 : (c.records || []).filter((r) => !r.cancelled_at && new Date(r.created_at) > seen).length;
        if (!stop) setB({ tally: (d.to_tally || []).length, cash });
      } catch { /* offline: keep what is shown */ }
    };
    load();
    const t = setInterval(load, 60000);
    window.addEventListener('shift-changed', load); window.addEventListener('app-refresh', load);
    return () => { stop = true; clearInterval(t); window.removeEventListener('shift-changed', load); window.removeEventListener('app-refresh', load); };
  }, [active, tab]);
  return b;
}
