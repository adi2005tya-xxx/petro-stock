import { useEffect, useState } from 'react';
import { RATES } from './config.js';
import { api } from './api.js';

// The current shift (date and number) shown in the top bar. Refreshes when `key` changes.
export function useShift(key, enabled) {
  const [shift, setShift] = useState(null);
  const [bump, setBump] = useState(0);
  useEffect(() => { const f = () => setBump((n) => n + 1); window.addEventListener('shift-changed', f); return () => window.removeEventListener('shift-changed', f); }, []);
  useEffect(() => { if (enabled) api('rates').then((d) => setShift(d.shift || null)).catch(() => {}); }, [key, enabled, bump]);
  return shift;
}

// Prices currently in force (set in the Shift close "Prices" step). Falls back to the defaults if offline.
export function useRates() {
  const [rates, setRates] = useState(RATES);
  useEffect(() => { api('rates').then((d) => setRates(d.rates)).catch(() => {}); }, []);
  return rates;
}
