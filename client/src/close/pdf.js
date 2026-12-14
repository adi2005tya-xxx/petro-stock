import { PUMP_NAME } from '../config.js';

const rs = (n) => (n === null || n === undefined ? '-' : 'Rs. ' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const lt = (n) => (n === null || n === undefined ? '-' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 3 }));

// Builds the shift report as a PDF (jsPDF is loaded only when the button is pressed). Same layout as the on-screen report.
export async function makeShiftPdf(s, meta = {}) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), M = 36, HALF = W / 2;
  const dt = new Date(s.shift.date + 'T00:00:00');
  let y = 44;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.text(PUMP_NAME + ' - Shift Report', M, y);
  y += 20; doc.setFontSize(12);
  doc.text(`${dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} - ${dt.toLocaleDateString('en-IN', { weekday: 'long' })} - Shift ${s.shift.no}`, M, y);
  doc.setFont('helvetica', 'normal');
  if (meta.lockedBy || meta.lockedAt) { y += 13; doc.setFontSize(9); doc.setTextColor(110); doc.text(`Closed by ${meta.lockedBy || ''} ${meta.lockedAt ? 'on ' + new Date(meta.lockedAt).toLocaleString('en-IN') : ''}`, M, y); doc.setTextColor(0); }
  y += 8;
  const head = { fillColor: [15, 122, 61], textColor: 255, fontSize: 9 };
  const section = (title, x = M) => { y = (doc.lastAutoTable ? doc.lastAutoTable.finalY : y) + 14; if (y > 770) { doc.addPage(); y = 44; } doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(title, x, y); y += 5; };
  const table = (o) => { autoTable(doc, { startY: y, margin: { left: M, right: M }, styles: { fontSize: 8.5, cellPadding: 3 }, headStyles: head, ...o }); y = doc.lastAutoTable.finalY; };
  const meters = [...s.meters].sort((a, b) => (a.fuel === b.fuel ? a.nozzle_id - b.nozzle_id : a.fuel === 'Petrol' ? -1 : 1));

  doc.lastAutoTable = null;
  section('Dip & stock');
  table({ head: [['Fuel', 'Dip', 'Stock (L)']], body: s.stock.map((t) => [t.fuel, t.dip != null ? lt(t.dip) : '-', lt(t.litres)]) });
  section('Machines');
  table({ head: [['Name', 'Open', 'Close', 'Rate', 'Total']], body: meters.map((m) => [m.label, lt(m.opening), lt(m.closing), lt(m.rate), rs(m.amount)]) });
  section('New sale');
  table({ head: [['Fuel', 'Litres', 'Amount']], body: [['Petrol', lt(s.fuelTotals.Petrol.litres), rs(s.fuelTotals.Petrol.amount)], ['Diesel', lt(s.fuelTotals.Diesel.litres), rs(s.fuelTotals.Diesel.amount)], ['Total', '', rs(s.totals.fuel)]] });
  if (s.extras.items.length) { section('Additional sales'); table({ head: [['Item', 'Sold by', 'Amount']], body: [...s.extras.items.map((x) => [x.item, x.worker || '-', rs(x.amount)]), ['Total', '', rs(s.extras.total)]] }); }

  // credit on the left half, worker-wise collection on the right half
  y = doc.lastAutoTable.finalY + 14; if (y > 700) { doc.addPage(); y = 44; }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('Credit', M, y); doc.text('Collection', HALF + 6, y); y += 5;
  const top = y;
  autoTable(doc, { startY: top, margin: { left: M, right: HALF + 6 }, styles: { fontSize: 8.5, cellPadding: 3 }, headStyles: head, head: [['Name', 'Petrol', 'Diesel']],
    body: s.debt.customers.length ? [...s.debt.customers.map((c) => [c.name, c.Petrol.amount ? rs(c.Petrol.amount) : '-', c.Diesel.amount ? rs(c.Diesel.amount) : '-']), ['Total', rs(s.debt.Petrol.amount), rs(s.debt.Diesel.amount)]] : [['None', '', '']] });
  const left = doc.lastAutoTable.finalY;
  autoTable(doc, { startY: top, margin: { left: HALF + 6, right: M }, styles: { fontSize: 8.5, cellPadding: 3 }, headStyles: head, head: [['Worker', 'Sales', 'Credit', 'Collect']],
    body: (s.workers || []).map((w) => [w.name, rs(w.sales), rs(w.credit), rs(w.collection)]) });
  doc.lastAutoTable.finalY = Math.max(left, doc.lastAutoTable.finalY);

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(130); doc.text(`Page ${i} of ${pages}`, W - M, 820, { align: 'right' }); }
  return doc;
}
export async function downloadShiftPdf(s, meta) {
  const doc = await makeShiftPdf(s, meta);
  doc.save(`shift-report-${s.shift.date}-shift${s.shift.no}.pdf`);
}
