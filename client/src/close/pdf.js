import { PUMP_NAME } from '../config.js';

const rs = (n) => (n === null || n === undefined ? '-' : 'Rs. ' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const lt = (n) => (n === null || n === undefined ? '-' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 3 }));

// Builds the shift report as a PDF (jsPDF is loaded only when the button is pressed).
export async function makeShiftPdf(s, meta = {}) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), M = 36;
  let y = 44;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.text(PUMP_NAME + ' - Shift Report', M, y);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); y += 18;
  doc.text(`Date: ${s.shift.date}    Shift: ${s.shift.no}    Petrol ${rs(s.rates.Petrol)}/L    Diesel ${rs(s.rates.Diesel)}/L`, M, y); y += 13;
  if (meta.lockedBy || meta.lockedAt) { doc.setTextColor(110); doc.text(`Closed by ${meta.lockedBy || ''} ${meta.lockedAt ? 'on ' + new Date(meta.lockedAt).toLocaleString('en-IN') : ''}`, M, y); doc.setTextColor(0); y += 8; }
  if (s.assumed?.length) { doc.setTextColor(180, 60, 0); doc.text('Note: assumed opening values (first shift): ' + s.assumed.join(', '), M, y + 4); doc.setTextColor(0); y += 12; }
  const head = { fillColor: [15, 122, 61], textColor: 255, fontSize: 9 };
  const section = (title) => { y = (doc.lastAutoTable ? doc.lastAutoTable.finalY : y) + 14; if (y > 770) { doc.addPage(); y = 44; } doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(title, M, y); y += 5; };
  const table = (o) => { autoTable(doc, { startY: y, margin: { left: M, right: M }, styles: { fontSize: 8.5, cellPadding: 3 }, headStyles: head, ...o }); y = doc.lastAutoTable.finalY; };

  doc.lastAutoTable = null;
  section('1. Dip & stock');
  table({ head: [['Tank', 'Opening L', 'Received L', 'Sold L', 'Expected L', 'Dip L', 'Difference L']],
    body: s.stock.map((t) => [t.label, lt(t.opening_litres), lt(t.receipts), lt(t.sold), lt(t.expected), lt(t.litres), t.variance == null ? '-' : (t.variance > 0 ? '+' : '') + lt(t.variance)]) });
  section('2. Meter readings  (closing - opening) x price');
  table({ head: [['Meter', 'Fuel', 'Opening', 'Closing', 'Litres', 'Price', 'Amount']],
    body: s.meters.map((m) => [m.label, m.fuel, lt(m.opening), lt(m.closing), lt(m.litres), rs(m.rate), rs(m.amount)]) });
  section('3. Machine-wise total');
  table({ head: [['Machine', 'Meter', 'Salesperson', 'Litres', 'Amount']], body: (s.machines || []).flatMap((mc) => [...mc.rows.map((r) => ['Machine ' + mc.machine, r.label, r.worker || '-', lt(r.litres), rs(r.amount)]), ['Machine ' + mc.machine + ' total', '', '', '', rs(mc.amount)]]) });
  section('4. Petrol and Diesel total');
  table({ head: [['Fuel', 'Litres', 'Amount']], body: [['Petrol', lt(s.fuelTotals.Petrol.litres), rs(s.fuelTotals.Petrol.amount)], ['Diesel', lt(s.fuelTotals.Diesel.litres), rs(s.fuelTotals.Diesel.amount)]] });
  section('5. Additional sales');
  table({ head: [['Item', 'Sold by', 'Amount']], body: s.extras.items.length ? [...s.extras.items.map((x) => [x.item, x.worker || '-', rs(x.amount)]), ['Total', '', rs(s.extras.total)]] : [['None', '', '']] });
  section('6. Credit (debt) given');
  table({ head: [['Customer', 'Petrol', 'Diesel', 'Total']],
    body: s.debt.customers.length ? [...s.debt.customers.map((c) => [c.name, c.Petrol.amount ? `${rs(c.Petrol.amount)} (${lt(c.Petrol.litres)} L)` : '-', c.Diesel.amount ? `${rs(c.Diesel.amount)} (${lt(c.Diesel.litres)} L)` : '-', rs(c.total)]),
      ['Total', rs(s.debt.Petrol.amount), rs(s.debt.Diesel.amount), rs(s.debt.total)]] : [['No credit sales', '', '', '']] });
  section('7. Total debt');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text(rs(s.debt.total), M, y + 14); y += 20;
  doc.lastAutoTable = null;
  section('Summary');
  table({ body: [['Fuel sales', rs(s.totals.fuel)], ['Additional sales', rs(s.totals.extras)], ['Total sales', rs(s.totals.sales)], ['Credit given (debt)', '- ' + rs(s.totals.debt)], ['Total after credit', rs(s.totals.after_debt)]],
    styles: { fontSize: 9.5, cellPadding: 4 }, columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } } });
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(130); doc.text(`Page ${i} of ${pages}`, W - M, 820, { align: 'right' }); }
  return doc;
}
export async function downloadShiftPdf(s, meta) {
  const doc = await makeShiftPdf(s, meta);
  doc.save(`shift-report-${s.shift.date}-shift${s.shift.no}.pdf`);
}
