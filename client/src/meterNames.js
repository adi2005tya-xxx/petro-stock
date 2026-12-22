import { useEffect, useState } from 'react';
import { getAuth } from './api.js';

// The machine and meter names set up for this pump at the start (the pump link's setup). Used on reports in place of the built-in "Petrol meter" labels.
// names: { Petrol: ['Machine 1 MS', ...], Diesel: [...] } in setup order
let cache = null;
const load = () => {
  const code = getAuth()?.pump?.code; if (!code) return Promise.resolve({});
  if (cache) return cache;
  cache = fetch('/api/login?pump=' + encodeURIComponent(code)).then((r) => (r.ok ? r.json() : null)).then((d) => {
    const out = {}; for (const m of (d && d.pump && d.pump.machines) || []) for (const t of m.meters || []) (out[t.fuel] ||= []).push(m.name && m.meters.length > 1 ? `${m.name} · ${t.name}` : t.name);
    return out;
  }).catch(() => ({}));
  return cache;
};
export function useMeterNames() { const [n, setN] = useState({}); useEffect(() => { let on = true; load().then((x) => on && setN(x)); return () => { on = false; }; }, []); return n; }
