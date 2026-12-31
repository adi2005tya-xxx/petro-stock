import { getAuth } from '../api.js';
import { tr, lang } from '../i18n.js';
import { installFonts } from '../close/pdfFonts.js';

// Monthly attendance for the owner: per worker Day / Night / Total, then the short-staffed shifts. Excel and PDF.
const pumpName = () => { const a = getAuth(); return (a && a.pump && a.pump.name) || 'Petrol Pump'; };
const monthName = (m) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const dateText = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const shiftName = (n) => (n === 1 ? tr('att.day') : tr('att.night'));
const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
const file = (d, ext) => `Attendance-${pumpName().replace(/[^A-Za-z0-9]+/g, '-')}-${d.month}.${ext}`;

export async function exportAttendanceXlsx(d) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook(); wb.creator = 'Petro Stock';
  const ws = wb.addWorksheet(monthName(d.month).slice(0, 30));
  ws.addRow([pumpName() + ' · ' + tr('att.report') + ' · ' + monthName(d.month)]).font = { bold: true, size: 13 }; ws.addRow([]);
  const head = ws.addRow([tr('att.name'), tr('att.day'), tr('att.night'), tr('att.total')]); head.font = { bold: true };
  const first = ws.rowCount + 1;
  for (const t of d.totals) { const r = ws.addRow([t.name, t.day, t.night, null]); r.getCell(4).value = { formula: `B${r.number}+C${r.number}`, result: t.total }; }
  const last = ws.rowCount;
  if (d.totals.length) { const r = ws.addRow(['', null, null, null]); [2, 3, 4].forEach((c) => { const L = 'ABCD'[c - 1]; r.getCell(c).value = { formula: `SUM(${L}${first}:${L}${last})`, result: d.totals.reduce((a, t) => a + (c === 2 ? t.day : c === 3 ? t.night : t.total), 0) }; }); r.getCell(1).value = tr('att.all'); r.font = { bold: true }; }
  ws.addRow([]);
  ws.addRow([tr('att.monthWise')]).font = { bold: true };
  ws.addRow([tr('att.date'), tr('att.day'), tr('att.night')]).font = { bold: true };
  for (const x of (d.days || []).filter((x) => (x[1] || []).length || (x[2] || []).length)) ws.addRow([dateText(x.date), (x[1] || []).join(', ') || '—', (x[2] || []).join(', ') || '—']);
  ws.addRow([]);
  ws.addRow([tr('att.shortTitle')]).font = { bold: true };
  if (!(d.short || []).length) ws.addRow([tr('att.shortNone')]);
  else { ws.addRow([tr('att.date'), tr('att.shift'), tr('att.presentCol'), tr('att.names')]).font = { bold: true }; for (const s of d.short) ws.addRow([dateText(s.date), shiftName(s.shift), `${s.present} / ${s.default}`, s.names.join(', ') || '—']); }
  ws.columns = [{ width: 26 }, { width: 12 }, { width: 14 }, { width: 40 }];
  save(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), file(d, 'xlsx'));
}

export async function exportAttendancePdf(d) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const deva = lang() !== 'en' || /[ऀ-ॿ]/.test(pumpName() + d.totals.map((t) => t.name).join(''));
  const fonts = await installFonts(doc, deva);
  const F = fonts ? (deva ? 'NotoDeva' : 'Inter') : 'helvetica';
  const M = 36;
  doc.setFont(F, 'bold'); doc.setFontSize(15); doc.text(pumpName(), M, 44);
  doc.setFont(F, 'normal'); doc.setFontSize(11); doc.text(tr('att.report') + ' · ' + monthName(d.month), M, 62);
  const styles = { font: F, fontSize: 10, cellPadding: 5 };
  autoTable(doc, { startY: 76, head: [[tr('att.name'), tr('att.day'), tr('att.night'), tr('att.total')]], body: [...d.totals.map((t) => [t.name, t.day, t.night, t.total]), [{ content: tr('att.all'), styles: { fontStyle: 'bold' } }, d.totals.reduce((a, t) => a + t.day, 0), d.totals.reduce((a, t) => a + t.night, 0), d.totals.reduce((a, t) => a + t.total, 0)]], styles, headStyles: { fillColor: [20, 60, 60] }, columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } }, margin: { left: M, right: M } });
  const days = (d.days || []).filter((x) => (x[1] || []).length || (x[2] || []).length);
  let y0 = doc.lastAutoTable.finalY + 22;
  doc.setFont(F, 'bold'); doc.setFontSize(12); doc.text(tr('att.monthWise'), M, y0);
  if (!days.length) { doc.setFont(F, 'normal'); doc.setFontSize(10); doc.text(tr('att.shortNone').replace(/.*/, '—'), M, y0 + 16); y0 += 16; }
  else { autoTable(doc, { startY: y0 + 8, head: [[tr('att.date'), tr('att.day'), tr('att.night')]], body: days.map((x) => [dateText(x.date), (x[1] || []).join(', ') || '—', (x[2] || []).join(', ') || '—']), styles, headStyles: { fillColor: [20, 60, 60] }, margin: { left: M, right: M } }); y0 = doc.lastAutoTable.finalY; }
  const y = y0 + 22;
  doc.setFont(F, 'bold'); doc.setFontSize(12); doc.text(tr('att.shortTitle'), M, y);
  if (!(d.short || []).length) { doc.setFont(F, 'normal'); doc.setFontSize(10); doc.text(tr('att.shortNone'), M, y + 16); }
  else autoTable(doc, { startY: y + 8, head: [[tr('att.date'), tr('att.shift'), tr('att.presentCol'), tr('att.names')]], body: d.short.map((s) => [dateText(s.date), shiftName(s.shift), `${s.present} / ${s.default}`, s.names.join(', ') || '—']), styles, headStyles: { fillColor: [150, 40, 40] }, margin: { left: M, right: M } });
  save(doc.output('blob'), file(d, 'pdf'));
}
