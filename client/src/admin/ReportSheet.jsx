import { useEffect, useRef, useState } from 'react';
import { mergeReport, SECTION_DEFS, TEXT_SIZES, BORDERS, SAMPLE_SUMMARY, SAMPLE_TALLY } from '../../shared/report.js';
import { mergeSettings as mergeAll, leftLogo } from '../../shared/brand.js';
import { Grid, Row } from './xl.jsx';

// An uploaded picture shrunk to fit: at most `maxW` pixels wide and below `cap` characters as a JPEG data URL
const fitImage = (file, maxW, cap) => new Promise((resolve, reject) => {
  const fr = new FileReader();
  fr.onerror = () => reject(new Error('Could not read the image'));
  fr.onload = () => {
    const im = new Image();
    im.onerror = () => reject(new Error('That is not an image (use a PNG or JPG)'));
    im.onload = () => {
      for (let w = Math.min(maxW, im.width), q = 0.88; w >= 300; w = Math.round(w * 0.82), q = Math.max(0.6, q - 0.06)) {
        const c = document.createElement('canvas'); c.width = w; c.height = Math.round((im.height * w) / im.width);
        const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
        const u = c.toDataURL('image/jpeg', q); if (u.length <= cap) return resolve(u);
      }
      reject(new Error('That picture is too detailed. Try a smaller scan.'));
    };
    im.src = String(fr.result);
  };
  fr.readAsDataURL(file);
});
const swap = (arr, i, j) => { const a = arr.slice(); [a[i], a[j]] = [a[j], a[i]]; return a; };

// The last PDF as a sheet: pick sections and their order, rename titles and columns, and see the result on the right.
export default function ReportSheet({ d, act }) {
  const settings = mergeAll(d.pump.settings);
  const [r, setR] = useState(() => mergeReport(settings.report));
  const [saved, setSaved] = useState(() => JSON.stringify(mergeReport(settings.report)));
  const [sel, setSel] = useState('machines');
  const [url, setUrl] = useState(''); const [busy, setBusy] = useState(false); const [perr, setPerr] = useState('');
  const dirty = JSON.stringify(r) !== saved;
  const set = (k, v) => setR((x) => ({ ...x, [k]: v }));
  const setH = (k, v) => setR((x) => ({ ...x, header: { ...x.header, [k]: v } }));
  const setP = (k, v) => setR((x) => ({ ...x, page: { ...x.page, [k]: v } }));
  const [ierr, setIerr] = useState('');
  const pickImg = (apply, maxW, cap) => async (e) => { setIerr(''); const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { apply(await fitImage(f, maxW, cap)); } catch (x) { setIerr(x.message); } };
  const setSec = (id, patch) => setR((x) => ({ ...x, sections: x.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  const setCol = (secId, colId, patch) => setR((x) => ({ ...x, sections: x.sections.map((s) => (s.id !== secId ? s : { ...s, cols: s.cols.map((c) => (c.id === colId ? { ...c, ...patch } : c)) })) }));
  const moveSec = (i, j) => setR((x) => (j < 0 || j >= x.sections.length ? x : { ...x, sections: swap(x.sections, i, j) }));
  const moveCol = (secId, i, j) => setR((x) => ({ ...x, sections: x.sections.map((s) => (s.id !== secId || j < 0 || j >= s.cols.length ? s : { ...s, cols: swap(s.cols, i, j) })) }));

  // live preview: build the PDF with example numbers whenever the layout changes
  const last = useRef('');
  useEffect(() => {
    let dead = false;
    const t = setTimeout(async () => {
      setBusy(true); setPerr('');
      try {
        // the same builder the real shift PDFs use, so this preview is what a downloaded report looks like
        const { makeCleanPdf } = await import('../close/reportPdf.js');
        const doc = await makeCleanPdf(SAMPLE_SUMMARY, { pumpName: d.pump.name, footer: settings.footer_text, lockedBy: 'Manager', lockedAt: new Date().toISOString(), confirmedBy: 'Owner', confirmedAt: new Date().toISOString(), tally: SAMPLE_TALLY, contact: { phone: settings.phone, email: settings.email, address: settings.address }, logos: { left: leftLogo(settings), right: settings.logo_right } });
        if (dead) return;
        const u = doc.output('bloburl'); if (last.current) URL.revokeObjectURL(last.current); last.current = u; setUrl(u);
      } catch (e) { if (!dead) setPerr(e.message); }
      if (!dead) setBusy(false);
    }, 500);
    return () => { dead = true; clearTimeout(t); };
  }, [JSON.stringify(r)]);              // eslint-disable-line react-hooks/exhaustive-deps

  async function save() { const x = await act({ action: 'save_settings', id: d.pump.id, settings: { ...settings, report: r } }); if (x) setSaved(JSON.stringify(mergeReport(x.pump.settings.report))); }
  const cur = r.sections.find((s) => s.id === sel) || r.sections[0];
  const yn2 = (v, on) => <select value={v ? 'yes' : 'no'} onChange={(e) => on(e.target.value === 'yes')}><option value="yes">Yes</option><option value="no">No</option></select>;
  const yn = (k) => <select value={r[k] ? 'yes' : 'no'} onChange={(e) => set(k, e.target.value === 'yes')}><option value="yes">Yes</option><option value="no">No</option></select>;
  const tools = <span className="xltools">{dirty && <button className="xb" onClick={() => setR(JSON.parse(saved))}>Undo</button>}<button className="xb primary" disabled={!dirty} onClick={save}>{dirty ? 'Save layout' : 'Saved'}</button></span>;
  return (
    <div className="xlsplit">
      <div className="xlcol">
        <Grid title="PDF header (letterhead)" heads={['Setting', 'Value', 'Note']} tools={tools}>
          <Row><td className="ro b">Show a header</td><td>{yn2(r.header.show, (v) => setH('show', v))}</td><td className="ro muted">Printed at the top of the first page</td></Row>
          <Row><td className="ro b">Company and firm logos</td><td>{yn2(r.header.logos, (v) => setH('logos', v))}</td><td className="ro muted">The logos from Look &amp; settings (left and right)</td></Row>
          <Row><td className="ro b">Line 1 (big)</td><td><input maxLength={90} value={r.header.line1} placeholder="e.g. firm name" onChange={(e) => setH('line1', e.target.value)} /></td><td className="ro muted">e.g. the pump name</td></Row>
          <Row><td className="ro b">Line 2</td><td><input maxLength={90} value={r.header.line2} placeholder="Address" onChange={(e) => setH('line2', e.target.value)} /></td><td className="ro muted" /></Row>
          <Row><td className="ro b">Line 3</td><td><input maxLength={90} value={r.header.line3} placeholder="Phone · GSTIN" onChange={(e) => setH('line3', e.target.value)} /></td><td className="ro muted" /></Row>
          <Row><td className="ro b">Or one banner picture</td><td>{r.header.image ? <span className="logocell"><img src={r.header.image} alt="" style={{ height: 26 }} /><button className="xb danger" onClick={() => setH('image', '')}>Remove</button></span> : <label className="xb">Upload picture<input type="file" accept="image/*" hidden onChange={pickImg((u) => setH('image', u), 1200, 430000)} /></label>}</td><td className="ro muted">A ready-made letterhead image replaces the logos and lines</td></Row>
        </Grid>

        <Grid title="A4 sheet and print area" heads={['Setting', 'Value', 'Note']}>
          <Row><td className="ro b">Your A4 sheet</td><td>{r.page.bg ? <span className="logocell"><img src={r.page.bg} alt="" style={{ height: 30 }} /><button className="xb danger" onClick={() => setP('bg', '')}>Remove</button></span> : <label className="xb">Upload scan / picture<input type="file" accept="image/*" hidden onChange={pickImg((u) => setP('bg', u), 1240, 1000000)} /></label>}</td><td className="ro muted">Your pre-printed sheet. The report prints on top of it.</td></Row>
          <Row><td className="ro b">Show the sheet on</td><td><select value={r.page.bg_pages} onChange={(e) => setP('bg_pages', e.target.value)}><option value="all">Every page</option><option value="first">First page only</option></select></td><td className="ro muted" /></Row>
          {[['top', 'Top'], ['left', 'Left'], ['right', 'Right'], ['bottom', 'Bottom']].map(([k, l]) => (
            <Row key={k}><td className="ro b">Print area: {l} (mm)</td><td><input type="number" inputMode="decimal" step="0.5" min="0" max="150" value={r.page[k]} onChange={(e) => setP(k, e.target.value === '' ? '' : Number(e.target.value))} /></td><td className="ro muted">{l} distance from the paper edge; the report prints inside the box</td></Row>))}
          <tr><td className="rn" /><td colSpan={3} className="ro"><div className="a4prev" style={r.page.bg ? { backgroundImage: `url(${r.page.bg})` } : undefined}><i style={{ top: `${(Number(r.page.top) || 0) / 2.97}%`, bottom: `${(Number(r.page.bottom) || 0) / 2.97}%`, left: `${(Number(r.page.left) || 0) / 2.1}%`, right: `${(Number(r.page.right) || 0) / 2.1}%` }} /></div><span className="muted"> The dotted box is where the report prints (A4 = 210 × 297 mm).</span></td></tr>
        </Grid>
        {ierr && <p className="err">{ierr}</p>}

        <Grid title="PDF page" heads={['Setting', 'Value', 'Note']}>
          <Row><td className="ro b">Title</td><td><input value={r.title} maxLength={80} onChange={(e) => set('title', e.target.value)} /></td><td className="ro muted">{'{pump}'} becomes the pump name</td></Row>
          <Row><td className="ro b">Date and shift line</td><td>{yn('date_line')}</td><td className="ro muted" /></Row>
          <Row><td className="ro b">“Closed by” line</td><td>{yn('closed_by')}</td><td className="ro muted" /></Row>
          <Row><td className="ro b">Page numbers</td><td>{yn('page_numbers')}</td><td className="ro muted" /></Row>
          <Row><td className="ro b">Table header colour</td><td><input type="color" value={r.head_color} onChange={(e) => set('head_color', e.target.value)} /></td><td className="ro muted" /></Row>
          <Row><td className="ro b">Text size</td><td><select value={r.text_size} onChange={(e) => set('text_size', e.target.value)}>{Object.entries(TEXT_SIZES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td><td className="ro muted">Text always shrinks to fit, never cut</td></Row>
        </Grid>

        <Grid title="Sections — top to bottom" heads={['Show', 'Section', 'Title in the PDF', 'Border', 'Border colour', 'Columns', 'Order']}>
          {r.sections.map((s, i) => (
            <Row key={s.id} cls={(s.show ? '' : 'off ') + (sel === s.id ? 'xpicked' : '')}>
              <td><select value={s.show ? 'yes' : 'no'} onChange={(e) => setSec(s.id, { show: e.target.value === 'yes' })}><option value="yes">Yes</option><option value="no">No</option></select></td>
              <td className="ro b">{SECTION_DEFS[s.id].title}</td>
              <td><input value={s.title} maxLength={40} onChange={(e) => setSec(s.id, { title: e.target.value })} /></td>
              <td><select value={s.border.style} onChange={(e) => setSec(s.id, { border: { ...s.border, style: e.target.value } })}>{Object.entries(BORDERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
              <td><input type="color" value={s.border.color} onChange={(e) => setSec(s.id, { border: { ...s.border, color: e.target.value } })} /></td>
              <td className="ro"><button className="xb" onClick={() => setSel(s.id)}>{s.cols.filter((c) => c.show).length} of {s.cols.length} ▸</button></td>
              <td className="act"><button className="xb" aria-label={`Move ${s.title} up`} disabled={i === 0} onClick={() => moveSec(i, i - 1)}>▲</button> <button className="xb" aria-label={`Move ${s.title} down`} disabled={i === r.sections.length - 1} onClick={() => moveSec(i, i + 1)}>▼</button></td>
            </Row>))}
        </Grid>
        <p className="xlnote">Credit and Collection print side by side when they are next to each other.</p>

        <Grid title={`Columns of “${cur.title}”`} heads={['Show', 'Column', 'Heading in the PDF', 'Order']} narrow>
          {cur.cols.map((c, i) => (
            <Row key={c.id} cls={c.show ? '' : 'off'}>
              <td><select value={c.show ? 'yes' : 'no'} onChange={(e) => setCol(cur.id, c.id, { show: e.target.value === 'yes' })}><option value="yes">Yes</option><option value="no">No</option></select></td>
              <td className="ro b">{SECTION_DEFS[cur.id].cols.find((k) => k[0] === c.id)[1]}</td>
              <td><input value={c.label} maxLength={24} onChange={(e) => setCol(cur.id, c.id, { label: e.target.value })} /></td>
              <td className="act"><button className="xb" disabled={i === 0} onClick={() => moveCol(cur.id, i, i - 1)}>▲</button> <button className="xb" disabled={i === cur.cols.length - 1} onClick={() => moveCol(cur.id, i, i + 1)}>▼</button></td>
            </Row>))}
        </Grid>
      </div>
      <aside className="xlpreview">
        <div className="xltitle"><b>PDF preview</b><span className="muted">{busy ? 'updating…' : 'example numbers'}</span>
          {url && <a className="xb" href={url} target="_blank" rel="noreferrer" style={{ marginLeft: 'auto' }}>Open ↗</a>}</div>
        {perr && <p className="err">{perr}</p>}
        {url ? <iframe title="PDF preview" src={url + '#toolbar=0&navpanes=0'} /> : <div className="xlblank">Making the preview…</div>}
      </aside>
    </div>
  );
}
