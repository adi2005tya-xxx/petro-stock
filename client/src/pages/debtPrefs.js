// What a customer's credit entry should start with: Petrol and rupees, unless their last 5 credits all used the same fuel
// and/or the same way of entering (rupees or litres). Each of the two is decided on its own.
export function debtPrefs(last5) {
  const l = Array.isArray(last5) ? last5 : [];
  const same = (k) => (l.length >= 5 && l.every((x) => x && x[k] && x[k] === l[0][k]) ? l[0][k] : null);
  return { fuel: same('fuel') || 'Petrol', mode: same('in') || 'amount' };
}
