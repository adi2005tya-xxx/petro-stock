// The fonts of the shift report PDF: Inter (Regular + SemiBold) so the ₹ sign prints, and Noto Sans Devanagari for Hindi / Marathi names.
// They are files in /fonts, fetched once (preloadPdf starts this when the report screen opens) and kept for the next PDF.
const cache = {};
const b64 = (buf) => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
function get(file) {
  if (!cache[file]) cache[file] = fetch('/fonts/' + file).then((r) => { if (!r.ok) throw new Error('font ' + file); return r.arrayBuffer(); }).then(b64).catch((e) => { delete cache[file]; throw e; });
  return cache[file];
}
export const loadFonts = (deva = false) => Promise.all([get('Inter-Regular.ttf'), get('Inter-SemiBold.ttf'), ...(deva ? [get('NotoSansDevanagari-Regular.ttf'), get('NotoSansDevanagari-SemiBold.ttf')] : [])]);
// puts the fonts into a jsPDF document: 'Inter' and, when asked for, 'NotoDeva'. Returns false when they could not be loaded (the PDF then uses Helvetica).
export async function installFonts(doc, deva) {
  try {
    const [r, sb, dr, ds] = await loadFonts(deva);
    doc.addFileToVFS('Inter-Regular.ttf', r); doc.addFont('Inter-Regular.ttf', 'Inter', 'normal');
    doc.addFileToVFS('Inter-SemiBold.ttf', sb); doc.addFont('Inter-SemiBold.ttf', 'Inter', 'bold');
    if (deva) {
      doc.addFileToVFS('NotoSansDevanagari-Regular.ttf', dr); doc.addFont('NotoSansDevanagari-Regular.ttf', 'NotoDeva', 'normal');
      doc.addFileToVFS('NotoSansDevanagari-SemiBold.ttf', ds); doc.addFont('NotoSansDevanagari-SemiBold.ttf', 'NotoDeva', 'bold');
    }
    return true;
  } catch { return false; }
}
