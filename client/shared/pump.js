// Pump layout shared by the app and the server functions. Edit here if your pump changes.
// One machine with a petrol meter and a diesel meter. To add more machines/nozzles later, add rows here (each with a `machine` number).
export const NOZZLES = [
  { id: 1, label: 'Petrol meter', fuel: 'Petrol', tank: 'T1', machine: 1 },
  { id: 2, label: 'Diesel meter', fuel: 'Diesel', tank: 'T2', machine: 1 },
];
export const TANKS = [
  { id: 'T1', label: 'Petrol tank', fuel: 'Petrol', capacity: 20000, height: 250 },     // 20 KL, the size of the dip chart
  { id: 'T2', label: 'Diesel tank', fuel: 'Diesel', capacity: 20000, height: 250 },
];
// Used only for the very first shift, when there is no earlier closing reading yet. Replace them by scanning the real opening readings.
export const ASSUMED_OPENINGS = { 1: 12345.678, 2: 1234567.89 };
export const ASSUMED_STOCK = { T1: 10000, T2: 8000 };
export const FUELS = ['Petrol', 'Diesel'];
export const FUEL_CODE = { Petrol: 'MS', Diesel: 'HSD' };      // as written at the pump: motor spirit, high speed diesel
export const SHIFT_NAMES = { 1: 'Day', 2: 'Night' };      // two 12-hour shifts
export const DEFAULT_RATES = { Petrol: 101.05, Diesel: 95.67 };
export const STOCK_WARN_LITRES = 40;     // dip vs expected stock difference that gets a warning
export const BIG_JUMP_LITRES = 3000;     // litres on one nozzle in a shift that gets a "are you sure" check

// ---- the pump's own setup (machines, nozzles, tanks, shift length) replaces the built-in layout above once it has been entered in the admin portal.
// Arrays are changed in place so every screen that reads NOZZLES / TANKS / SHIFT_NAMES sees the setup. A pump with no setup keeps the built-in layout.
export const LAYOUT = { shifts: 2, custom: false };
const BUILT_IN = { nozzles: NOZZLES.map((n) => ({ ...n })), tanks: TANKS.map((t) => ({ ...t })) };
export const SHIFT_HOURS = [6, 8, 12, 24];
const NAMES = { 1: { 1: 'Full day' }, 2: { 1: 'Day', 2: 'Night' }, 3: { 1: 'Morning', 2: 'Afternoon', 3: 'Night' }, 4: { 1: 'Morning', 2: 'Afternoon', 3: 'Evening', 4: 'Night' } };
export const shiftsPerDay = (hours) => ({ 6: 4, 8: 3, 12: 2, 24: 1 }[Number(hours)] || 2);
export function applyLayout(l) {
  const custom = !!(l && Array.isArray(l.nozzles) && l.nozzles.length);
  NOZZLES.length = 0; NOZZLES.push(...(custom ? l.nozzles : BUILT_IN.nozzles).map((n) => ({ ...n })));
  TANKS.length = 0; TANKS.push(...(custom && Array.isArray(l.tanks) ? l.tanks : BUILT_IN.tanks).map((t) => ({ ...t })));
  LAYOUT.shifts = Math.min(4, Math.max(1, Number(l && l.shifts) || 2)); LAYOUT.custom = custom;
  for (const k of Object.keys(SHIFT_NAMES)) delete SHIFT_NAMES[k];
  Object.assign(SHIFT_NAMES, NAMES[LAYOUT.shifts]);
}
export const shiftNamesFor = (n) => Object.values(NAMES[Math.min(4, Math.max(1, Number(n) || 2))]);
