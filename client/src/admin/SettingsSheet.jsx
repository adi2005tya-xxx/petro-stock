import { useState } from 'react';
import { PUMP_TYPES, FONTS, mergeSettings, themeVars } from '../../shared/brand.js';
import { BrandMark } from '../components.jsx';

// Shrink an uploaded logo to at most 240px and keep it as a small PNG (data URL)
const readLogo = (file) => new Promise((resolve, reject) => {
  if (!file) return resolve('');
  const r = new FileReader();
  r.onerror = () => reject(new Error('Could not read the image'));
  r.onload = () => {
    if (/svg/.test(file.type)) return resolve(String(r.result));
    const im = new Image();
    im.onerror = () => reject(new Error('That is not an image'));
    im.onload = () => { const k = Math.min(1, 240 / Math.max(im.width, im.height)); const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); resolve(c.toDataURL('image/png')); };
    im.src = String(r.result);
  };
  r.readAsDataURL(file);
});

function Preview({ s, name }) {
  const t = PUMP_TYPES[s.type];
  return (
    <div className="appbar branded sheetpreview" style={{ position: 'static', ...themeVars(s) }}>
      <div className="barbrand"><BrandMark logo={s.logo_left} text={t.short} side="l" />
        <div className="barname" style={{ color: s.heading_color, fontFamily: FONTS[s.heading_font].css }}>{s.heading || name}</div>
        <BrandMark logo={s.logo_right} text="" side="r" /></div>
    </div>
  );
}

// The pump's look and switches as a sheet: one row per setting, value in the middle column.
export default function SettingsSheet({ d, act }) {
  const [s, setS] = useState(() => mergeSettings(d.pump.settings));
  const [saved, setSaved] = useState(JSON.stringify(mergeSettings(d.pump.settings)));
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(s) !== saved;
  const set = (k, v) => setS((x) => ({ ...x, [k]: v }));
  const feat = (k, v) => setS((x) => ({ ...x, features: { ...x.features, [k]: v } }));
  const upload = (k) => async (e) => { setErr(''); try { set(k, await readLogo(e.target.files[0])); } catch (x) { setErr(x.message); } e.target.value = ''; };
  async function save() { setBusy(true); setErr(''); const r = await act({ action: 'save_settings', id: d.pump.id, settings: s }); setBusy(false); if (r) { const m = mergeSettings(r.pump.settings); setS(m); setSaved(JSON.stringify(m)); } else setErr('Could not save (see message above)'); }
  const yn = (k) => <select value={s.features[k] ? 'yes' : 'no'} onChange={(e) => feat(k, e.target.value === 'yes')}><option value="yes">Yes — show</option><option value="no">No — hide</option></select>;
  const logo = (k) => (
    <div className="logocell">{s[k] ? <img src={s[k]} alt="" /> : <span className="muted">none</span>}
      <label className="mini filebtn">Upload<input type="file" accept="image/*" hidden onChange={upload(k)} /></label>
      {s[k] && <button className="mini danger" onClick={() => set(k, '')}>Remove</button>}</div>);
  const rows = [
    ['Look', null],
    ['Pump type', 'Sets the colour theme of the whole app', <select value={s.type} onChange={(e) => set('type', e.target.value)}>{Object.entries(PUMP_TYPES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</select>],
    ['Left logo', 'Oil company mark. Empty = the type name as a badge', logo('logo_left')],
    ['Right logo', 'Your firm logo', logo('logo_right')],
    ['Heading', 'Centre of the top bar. Empty = pump name', <input value={s.heading} maxLength={60} placeholder={d.pump.name} onChange={(e) => set('heading', e.target.value)} />],
    ['Heading font', '', <select value={s.heading_font} onChange={(e) => set('heading_font', e.target.value)}>{Object.entries(FONTS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}</select>],
    ['Heading colour', '', <input type="color" value={s.heading_color} onChange={(e) => set('heading_color', e.target.value)} />],
    ['Top bar colour', 'Empty = the type colours', <div className="logocell"><input type="color" value={s.header_bg || PUMP_TYPES[s.type].bar[0]} onChange={(e) => set('header_bg', e.target.value)} />{s.header_bg && <button className="mini" onClick={() => set('header_bg', '')}>Use type colours</button>}</div>],
    ['Footer text', 'Shown at the bottom of every screen and on the PDF', <input value={s.footer_text} maxLength={140} placeholder="e.g. Thank you — Shree Petroleum, Pune" onChange={(e) => set('footer_text', e.target.value)} />],
    ['Footer colour', '', <input type="color" value={s.footer_color} onChange={(e) => set('footer_color', e.target.value)} />],
    ['Shift close', null],
    ['Other sales step', 'Engine oil and other non-fuel sales', yn('extras')],
    ['WhatsApp statements', 'Day-end messages to customers', yn('whatsapp')],
    ['PDF report button', '', yn('pdf')],
    ['Calculation', null],
    ['Big-reading warning (litres)', 'A meter reading above this asks "are you sure?"', <input type="number" inputMode="numeric" value={s.calc.big_jump} onChange={(e) => setS((x) => ({ ...x, calc: { ...x.calc, big_jump: Number(e.target.value) } }))} />],
  ];
  return (
    <div className="card sheetcard">
      <Preview s={mergeSettings(s)} name={d.pump.name} />
      <div className="sheetscroll"><table className="sheet"><thead><tr><th>Setting</th><th>Value</th><th>What it does</th></tr></thead>
        <tbody>{rows.map((r) => (r[1] === null ? <tr key={r[0]} className="sec"><td colSpan={3}>{r[0]}</td></tr> : <tr key={r[0]}><td data-l="Setting"><b>{r[0]}</b></td><td data-l="Value">{r[2]}</td><td data-l="" className="muted">{r[1]}</td></tr>))}</tbody></table></div>
      {err && <p className="err">{err}</p>}
      <div className="row"><button className="primary big" disabled={!dirty || busy} onClick={save}>{busy ? 'Saving…' : dirty ? 'Save settings' : 'Saved'}</button>
        {dirty && <button style={{ flex: 'none' }} onClick={() => setS(JSON.parse(saved))}>Undo</button>}</div>
    </div>
  );
}
