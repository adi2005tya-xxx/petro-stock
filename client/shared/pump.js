// Pump layout shared by the app and the server functions. Edit here if your pump changes.
export const NOZZLES = [
  { id: 1, label: 'Nozzle 1', fuel: 'Petrol', tank: 'T1' },
  { id: 2, label: 'Nozzle 2', fuel: 'Petrol', tank: 'T1' },
  { id: 3, label: 'Nozzle 3', fuel: 'Diesel', tank: 'T2' },
  { id: 4, label: 'Nozzle 4', fuel: 'Diesel', tank: 'T2' },
];
export const TANKS = [
  { id: 'T1', label: 'Petrol tank', fuel: 'Petrol' },
  { id: 'T2', label: 'Diesel tank', fuel: 'Diesel' },
];
export const FUELS = ['Petrol', 'Diesel'];
export const DEFAULT_RATES = { Petrol: 101.05, Diesel: 95.67 };
export const STOCK_WARN_LITRES = 40;     // dip vs expected stock difference that gets a warning
export const BIG_JUMP_LITRES = 3000;     // litres on one nozzle in a shift that gets a "are you sure" check
