import { useEffect, useState } from 'react';
import { RATES } from './config.js';
import { api } from './api.js';

// Prices currently in force (set in the Shift close "Prices" step). Falls back to the defaults if offline.
export function useRates() {
  const [rates, setRates] = useState(RATES);
  useEffect(() => { api('rates').then((d) => setRates(d.rates)).catch(() => {}); }, []);
  return rates;
}
