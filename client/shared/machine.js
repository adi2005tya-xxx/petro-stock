// Machine setup shared by the admin screen and the server: brands, quick-start layouts, base fuel types and the standard products of each oil company.
export const BRANDS = ['Gilbarco', 'Tokheim', 'Midco', 'Wayne', 'Other'];
export const MAX_PER_SIDE = 4;
export const BASE_TYPES = ['Petrol', 'Diesel', 'CNG', 'LPG', 'AdBlue', 'Other'];
export const UNIT_FOR = { Petrol: 'Litres', Diesel: 'Litres', CNG: 'kg', LPG: 'Litres', AdBlue: 'Litres', Other: 'Litres' };
export const UNITS = ['Litres', 'kg', 'kWh'];
export const NEEDS_TANK = { Petrol: true, Diesel: true, LPG: true, AdBlue: true, CNG: false, Other: false };    // CNG / EV / other fuels have no underground tank here

// Quick-start layouts: nozzles per side, number of sides, satellite flag (master + satellite: the satellite nozzle has no meter of its own)
export const LAYOUTS = [
  { id: 'one', sides: 1, a: 1, b: 0 },
  { id: 'each1', sides: 2, a: 1, b: 1 },
  { id: 'each2', sides: 2, a: 2, b: 2 },
  { id: 'one2', sides: 1, a: 2, b: 0 },
  { id: 'each3', sides: 2, a: 3, b: 3 },
  { id: 'each4', sides: 2, a: 4, b: 4 },
  { id: 'truck', sides: 1, a: 2, b: 0, satellite: true },
  { id: 'custom', sides: 1, a: 1, b: 0, custom: true },
];

// The fuels sold by each oil company (name, base type). Petrol and Diesel are always there. Gas and AdBlue are added for everybody.
const BASE = [['Petrol', 'Petrol'], ['Diesel', 'Diesel']];
const GAS = [['CNG', 'CNG'], ['Auto LPG', 'LPG'], ['AdBlue', 'AdBlue']];
const PREMIUM = {
  IOCL: [['XP95', 'Petrol'], ['XP100', 'Petrol'], ['Xtra Green', 'Diesel']],
  HPCL: [['Power 95', 'Petrol'], ['Power 99', 'Petrol'], ['Power 100', 'Petrol'], ['Turbojet', 'Diesel']],
  BPCL: [['Speed', 'Petrol'], ['Speed 97', 'Petrol'], ['Speed 100', 'Petrol'], ['Speed Diesel', 'Diesel']],
};
export const standardProducts = (company) => [...BASE, ...(PREMIUM[company] || []), ...GAS];

// Nozzle codes and names: M3-A-1, "Petrol 3" (the Nth nozzle of that fuel on the machine pump)
export const nozzleCode = (machineNo, side, slot) => `M${machineNo}-${side}-${slot + 1}`;
