export const fmtL = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 3 }));
export const fmtR = (n) => (n === null || n === undefined ? '—' : '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 }));
export const fmtDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
// a difference as -₹609.29 (red) or +₹46 (green); ₹0 when it matches
export const fmtSigned = (d) => (Math.abs(d) < 0.005 ? '₹0' : (d < 0 ? '−' : '+') + fmtR(Math.abs(d)));
export const signClass = (d) => (d < -0.004 ? 'short' : 'ok');
export const fmtDay = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });   // 15 Dec 2026
export const num = (v) => { const n = parseFloat(String(v).replace(/,/g, '')); return Number.isFinite(n) ? n : null; };

// a shift closed before names were kept shows its role ("ledger"): say Manager / Owner instead
export const person = (v) => ({ ledger: 'Manager', stock: 'Manager', owner: 'Owner', sales: 'Salesperson' }[v] || v || '');
