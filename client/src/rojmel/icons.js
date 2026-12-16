// one icon per kind of entry, used in the recent list, on every line and in the party ledger
export const ICON = { sale: '🛒', credit_sale: '📒', collect: '💰', credit_purchase: '📦', supplier_pay: '🚚', expense: '🧾', bank_deposit: '🏦', bank_withdraw: '🏧', drawings: '👤', capital_in: '➕', staff_advance: '🧑‍🔧', cash_short: '⚠️', cash_excess: '✨', reversal: '↩️', generic: '✏️', journal: '📝' };
export const iconFor = (type, side) => ICON[type] || (side === 'out' ? '📤' : '📥');
export const TONE = { in: 'in', out: 'out', credit: 'cr' };
