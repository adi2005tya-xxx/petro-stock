// Who handled each tank's fuel, for the tank readings line: { T1: ['Vishal'], T2: ['Ramesh'] } (nothing when nobody was put on a nozzle).
export function tankWorkers(s) {
  const out = {};
  for (const m of (s && s.meters) || []) { if (!m.worker || m.unused || !m.tank) continue; (out[m.tank] ||= []); if (!out[m.tank].includes(m.worker)) out[m.tank].push(m.worker); }
  return out;
}
export const fuelCode = { Petrol: 'MS', Diesel: 'HSD' };
