import { useEffect, useRef, useState } from 'react';
import { mergeReport, SECTION_DEFS, TEXT_SIZES, SAMPLE_SUMMARY, SAMPLE_TALLY } from '../../shared/report.js';
import { mergeSettings as mergeAll } from '../../shared/brand.js';
import { Grid, Row } from './xl.jsx';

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
        const { makeShiftPdf } = await import('../close/pdf.js');
        const doc = await makeShiftPdf(SAMPLE_SUMMARY, { pumpName: d.pump.name, footer: settings.footer_text, report: r, lockedBy: 'Manager', lockedAt: new Date().toISOString(), tally: SAMPLE_TALLY });
        if (dead) return;
        const u = doc.output('bloburl'); if (last.current) URL.revokeObjectURL(last.current); last.current = u; setUrl(u);
      } catch (e) { if (!dead) setPerr(e.message); }
      if (!dead) setBusy(false);
    }, 500);
    return () => { dead = true; clearTimeout(t); };
  }, [JSON.stringify(r)]);              // eslint-disable-line react-hooks/exhaustive-deps

  async function save() { const x = await act({ action: 'save_settings', id: d.pump.id, settings: { ...settings, report: r } }); if (x) setSaved(JSON.stringify(mergeReport(x.pump.settings.report))); }
  const cur = r.sections.find((s) => s.id === sel) || r.sections[0];
  const yn = (k) => <select value={r[k] ? 'yes' : 'no'} onChange={(e) => set(k, e.target.value === 'yes')}><option value="yes">Yes</option><option value="no">No</option></select>;
  const tools = <span className="xltools">{dirty && <button className="xb" onClick={() => setR(JSON.parse(saved))}>Undo</button>}<button className="xb primary" disabled={!dirty} onClick={save}>{dirty ? 'Save layout' : 'Saved'}</button></span>;
  return (
    <div className="xlsplit">
      <div className="xlcol">
        <Grid title="PDF page" heads={['Setting', 'Value', 'Note']} tools={tools}>
          <Row><td className="ro b">Title</td><td><input value={r.title} maxLength={80} onChange={(e) => set('title', e.target.value)} /></td><td className="ro muted">{'{pump}'} becomes the pump name</td></Row>
          <Row><td className="ro b">Date and shift line</td><td>{yn('date_line')}</td><td className="ro muted" /></Row>
          <Row><td className="ro b">“Closed by” line</td><td>{yn('closed_by')}</td><td className="ro muted" /></Row>
          <Row><td className="ro b">Page numbers</td><td>{yn('page_numbers')}</td><td className="ro muted" /></Row>
          <Row><td className="ro b">Table header colour</td><td><input type="color" value={r.head_color} onChange={(e) => set('head_color', e.target.value)} /></td><td className="ro muted" /></Row>
          <Row><td className="ro b">Text size</td><td><select value={r.text_size} onChange={(e) => set('text_size', e.target.value)}>{Object.entries(TEXT_SIZES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td><td className="ro muted">Text always shrinks to fit, never cut</td></Row>
        </Grid>

        <Grid title="Sections — top to bottom" heads={['Show', 'Section', 'Title in the PDF', 'Columns', 'Order']}>
          {r.sections.map((s, i) => (
            <Row key={s.id} cls={(s.show ? '' : 'off ') + (sel === s.id ? 'xpicked' : '')}>
              <td><select value={s.show ? 'yes' : 'no'} onChange={(e) => setSec(s.id, { show: e.target.value === 'yes' })}><option value="yes">Yes</option><option value="no">No</option></select></td>
              <td className="ro b">{SECTION_DEFS[s.id].title}</td>
              <td><input value={s.title} maxLength={40} onChange={(e) => setSec(s.id, { title: e.target.value })} /></td>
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
