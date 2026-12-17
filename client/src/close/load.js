// Fuel deliveries come in whole tanker loads, mostly multiples of 3 kL (3, 6, 9, 12 ... 24 kL).
// When a tank's dip is higher than "opening stock + receipts − sales" by a big margin, a load was most likely received.
export const LOAD_STEP = 3000;                 // litres in one compartment
export const LOAD_MIN_RISE = 2000;             // below this the difference is dip error, not a delivery
export const roundLoad = (litres) => Math.max(LOAD_STEP, Math.round(litres / LOAD_STEP) * LOAD_STEP);

// tanks where the stock rose more than the sales explain: the load to ask about (the rise, rounded to a multiple of 3 kL)
export function loadSuggestions(data) {
  const stock = (data && data.summary && data.summary.stock) || [];
  return stock.filter((t) => t.variance != null && t.variance >= LOAD_MIN_RISE)
    .map((t) => ({ tank: t.tank, label: t.label, fuel: t.fuel, rise: t.variance, suggested: roundLoad(t.variance) }));
}
