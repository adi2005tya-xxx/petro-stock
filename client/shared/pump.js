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
