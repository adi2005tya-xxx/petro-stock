import { query } from './db.js';
import { NOZZLES, TANKS } from '../../shared/pump.js';
import { todayIST } from './shift.js';

// Daily Sales Report (the paper "Daily Stock Register"): one row per date for each product, built only from what the shifts already hold
// (dips, meters, testing, receipts). Nothing is entered twice, nothing is guessed: a missing figure is null and marked.
const pad = (n) => String(n).padStart(2, '0');
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const r3 = (n) => Math.round(n * 1000) / 1000;
const num = (v) => (v === null || v === undefined ? null : Number(v));

async function loadShifts(from, to) {
  const shifts = (await query(`SELECT id, to_char(shift_date,'YYYY-MM-DD') AS date, shift_no AS no, status FROM shifts WHERE shift_date BETWEEN $1::date AND $2::date ORDER BY shift_date, shift_no`, [from, to])).rows;
  const ids = shifts.map((s) => s.id); const by = new Map(shifts.map((s) => [s.id, { ...s, meters: {}, dips: {}, receipts: {} }]));
  if (ids.length) {
    for (const m of (await query(`SELECT shift_id, nozzle_id, opening::float8 AS opening, closing::float8 AS closing, test_litres::float8 AS test, reset_reason FROM shift_meters WHERE shift_id = ANY($1::int[])`, [ids])).rows) by.get(m.shift_id).meters[m.nozzle_id] = m;
    for (const d of (await query(`SELECT shift_id, tank, dip::float8 AS dip, litres::float8 AS litres, opening_litres::float8 AS opening_litres, water_dip::float8 AS water FROM shift_dips WHERE shift_id = ANY($1::int[])`, [ids])).rows) by.get(d.shift_id).dips[d.tank] = d;
    for (const r of (await query(`SELECT shift_id, tank, litres::float8 AS litres FROM shift_receipts WHERE shift_id = ANY($1::int[])`, [ids])).rows) by.get(r.shift_id).receipts[r.tank] = (by.get(r.shift_id).receipts[r.tank] || 0) + r.litres;
  }
  return shifts.map((s) => by.get(s.id));
}

// The report of one month for every product (petrol, diesel …) of the pump's setup.
export async function buildDsr(year, month, { totalsOnly = false } = {}) {
  const start = `${year}-${pad(month)}-01`, nd = daysIn(year, month), end = `${year}-${pad(month)}-${pad(nd)}`, after = addDays(end, 1), today = todayIST();
  const shifts = await loadShifts(start, after);
  const before = (await query(`SELECT id FROM shifts WHERE shift_date < $1::date ORDER BY shift_date DESC, shift_no DESC LIMIT 1`, [start])).rows[0];
  const prevShift = before ? (await (async () => { const d = (await query(`SELECT to_char(shift_date,'YYYY-MM-DD') AS date FROM shifts WHERE id=$1`, [before.id])).rows[0].date; return (await loadShifts(d, d)).find((s) => s.id === before.id); })()) : null;
  const all = prevShift ? [prevShift, ...shifts] : shifts;
  const byDate = {}; for (const s of shifts) (byDate[s.date] ||= []).push(s);

  const products = [];
  for (const fuel of [...new Set(NOZZLES.map((n) => n.fuel))]) {
    const nozzles = NOZZLES.filter((n) => n.fuel === fuel), tanks = TANKS.filter((t) => t.fuel === fuel);
    if (!nozzles.length && !tanks.length) continue;
    const prevOf = (s) => { const i = all.indexOf(s); return i > 0 ? all[i - 1] : null; };
    const openStock = (s) => { if (!s) return null; let sum = 0; for (const t of tanks) { const v = s.dips[t.id] && num(s.dips[t.id].opening_litres); if (v === null || v === undefined) return null; sum += v; } return tanks.length ? r3(sum) : null; };
    // sales of one nozzle on date d: next date's opening minus today's opening; otherwise the latest closed shift's closing; a reset or replaced meter counts shift by shift
    const nozzleSales = (d, n) => {
      const sh = byDate[d]; if (!sh) return { v: null };
      const o = sh[0].meters[n.id] ? sh[0].meters[n.id].opening : null; if (o === null || o === undefined) return { v: null, why: 'missing' };
      const reset = sh.some((s) => s.meters[n.id] && s.meters[n.id].reset_reason);
      const closed = sh.filter((s) => s.status === 'locked' && s.meters[n.id] && s.meters[n.id].closing !== null && s.meters[n.id].closing !== undefined);
      if (reset) {
        if (closed.length !== sh.length) return { v: null, why: 'missing' };
        return { v: r3(closed.reduce((a, s) => { const m = s.meters[n.id]; return a + (m.reset_reason && m.closing < m.opening ? m.closing : m.closing - m.opening); }, 0)) };
      }
      const nx = (byDate[addDays(d, 1)] || [])[0], no = nx && nx.meters[n.id] ? nx.meters[n.id].opening : null;
      if (no !== null && no !== undefined) return no >= o ? { v: r3(no - o) } : { v: null, why: 'check' };
      if (!closed.length) return { v: null, why: 'missing' };
      const last = closed[closed.length - 1].meters[n.id];
      return last.closing >= o ? { v: r3(last.closing - o), partial: closed.length < sh.length } : { v: null, why: 'check' };
    };
    const rows = []; let cum = 0;
    const totals = { receipt: 0, testing: 0, sales: 0, net: 0 };
    for (let day = 1; day <= nd; day++) {
      const date = `${year}-${pad(month)}-${pad(day)}`, sh = byDate[date], future = date > today;
      const row = { date, day, future, has: !!sh && !future, marks: {}, meters: {}, dip: {}, water: {}, shifts: sh ? sh.map((s) => ({ id: s.id, no: s.no })) : [] };
      if (!row.has) { rows.push(row); continue; }
      const first = sh[0], pv = prevOf(first);
      for (const t of tanks) {
        const d = pv && pv.dips[t.id], fo = first.dips[t.id];
        const same = d && fo && d.litres !== null && fo.opening_litres !== null && Math.abs(d.litres - fo.opening_litres) < 0.5;          // the earlier shift's closing dip is this date's opening dip only when it carried over
        row.dip[t.id] = same ? num(d.dip) : null; row.water[t.id] = same ? num(d.water) : null;
        if (row.dip[t.id] === null) row.marks['dip:' + t.id] = 'missing';
      }
      row.openStock = openStock(first); if (row.openStock === null) row.marks.openStock = 'missing';
      row.receipt = r3(sh.reduce((a, s) => a + tanks.reduce((b, t) => b + (s.receipts[t.id] || 0), 0), 0));
      row.totalStock = row.openStock === null ? null : r3(row.openStock + row.receipt); if (row.totalStock === null) row.marks.totalStock = 'missing';
      let sales = 0, okSales = nozzles.length > 0;
      for (const n of nozzles) {
        const o = first.meters[n.id] ? first.meters[n.id].opening : null; row.meters[n.id] = o === undefined ? null : o; if (row.meters[n.id] === null) row.marks['meter:' + n.id] = 'missing';
        const r = nozzleSales(date, n);
        if (r.v === null) { okSales = false; row.marks.sales = r.why || 'missing'; } else { sales += r.v; if (r.partial) row.marks.sales = row.marks.sales || 'partial'; }
      }
      row.sales = okSales ? r3(sales) : null; if (!okSales && !row.marks.sales) row.marks.sales = 'missing';
      row.testing = r3(sh.reduce((a, s) => a + nozzles.reduce((b, n) => b + (s.meters[n.id] ? Number(s.meters[n.id].test) || 0 : 0), 0), 0));
      row.net = row.sales === null ? null : r3(row.sales - row.testing);
      if (row.sales !== null) cum = r3(cum + row.sales);                 // a missing day never becomes a zero: the running total carries on from the known days
      row.cum = row.sales === null ? null : cum;
      // stock variation: next date's opening stock against what the books say (testing fuel goes back to the tank, so net sales)
      const nxt = (byDate[addDays(date, 1)] || [])[0], nStock = nxt ? openStock(nxt) : null;
      row.variation = nStock !== null && row.totalStock !== null && row.net !== null ? r3(nStock - (row.totalStock - row.net)) : null;
      totals.receipt = r3(totals.receipt + row.receipt); totals.testing = r3(totals.testing + row.testing);
      if (row.sales !== null) { totals.sales = r3(totals.sales + row.sales); totals.net = r3(totals.net + row.net); }
      rows.push(row);
    }
    const out = { fuel, tanks: tanks.map((t) => ({ id: t.id, label: t.label })), nozzles: nozzles.map((n) => ({ id: n.id, label: n.label, machine: n.machine_name || null })), rows, totals };
    products.push(out);
  }
  if (!totalsOnly) {                                                        // the same month last year, only when there is data for it
    const ly = year - 1;
    try { const prev = await buildDsr(ly, month, { totalsOnly: true }); for (const p of products) { const q = prev.products.find((x) => x.fuel === p.fuel); p.lastYear = q && q.rows.some((r) => r.sales !== null && r.sales !== undefined) ? q.totals.sales : null; } } catch { for (const p of products) p.lastYear = null; }
  }
  return { year, month, days: nd, today, products };
}
