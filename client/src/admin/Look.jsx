import { useState } from 'react';
import { PUMP_TYPES, FONTS, mergeSettings, themeVars, leftLogo } from '../../shared/brand.js';
import { BrandMark } from '../components.jsx';
import { Toggle, Field } from './Pieces.jsx';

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

// The pump's look (type colours, logos, heading, footer) and the switches, with a live preview of the top bar.
export default function Look({ d, act }) {
  const [s, setS] = useState(() => mergeSettings(d.pump.settings));
  const [saved, setSaved] = useState(JSON.stringify(mergeSettings(d.pump.settings)));
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(s) !== saved;
  const set = (k, v) => setS((x) => ({ ...x, [k]: v }));
  const feat = (k, v) => setS((x) => ({ ...x, features: { ...x.features, [k]: v } }));
  const upload = (k) => async (e) => { setErr(''); try { set(k, await readLogo(e.target.files[0])); } catch (x) { setErr(x.message); } e.target.value = ''; };
  async function save(next = s) { setBusy(true); setErr(''); const r = await act({ action: 'save_settings', id: d.pump.id, settings: next }); setBusy(false); if (r) { const m = mergeSettings(r.pump.settings); setS(m); setSaved(JSON.stringify(m)); } }
  const m = mergeSettings(s), t = PUMP_TYPES[m.type];
  const logo = (k, title, hint) => (
    <div className="ac-logo"><div className="box">{(k === 'logo_left' ? leftLogo(m) : s[k]) ? <img src={k === 'logo_left' ? leftLogo(m) : s[k]} alt="" /> : <span>none</span>}</div>
      <div><b>{title}</b><small className="ac-muted">{hint}</small>
        <div className="ac-row"><label className="ac-btn ghost sm">Upload<input type="file" accept="image/*" hidden onChange={upload(k)} /></label>{s[k] && <button className="ac-btn ghost sm danger" onClick={() => set(k, '')}>Remove</button>}</div></div></div>);
  return (
    <div className="ac-two wide-left">
      <div className="ac-col">
        <section className="ac-card">
          <h3>Pump type</h3><small className="ac-muted">Pick the oil company: the colours and its logo are applied to the whole app straight away.</small>
          <div className="ac-types">{Object.entries(PUMP_TYPES).map(([k, v]) => (
            <button key={k} type="button" className={'ac-type' + (s.type === k ? ' on' : '')} onClick={() => { const next = { ...s, type: k }; setS(next); save(next); }}>{v.logo ? <i className="lg"><img src={v.logo} alt="" /></i> : <i style={{ background: `linear-gradient(135deg, ${v.bar[0]}, ${v.bar[1]})` }}><u style={{ background: v.accent }} /></i>}{v.label}</button>))}</div>
        </section>
        <section className="ac-card">
          <h3>PDF header</h3><small className="ac-muted">Printed on every shift report: the company logo on the left with the pump name, your contact details on the right.</small>
          <div className="ac-letter">
            <div className="lh-l">{leftLogo(m) ? <img src={leftLogo(m)} alt="" /> : <span className="lh-badge">{t.short || 'Logo'}</span>}<b>{m.heading || d.pump.name}</b></div>
            <div className="lh-r">{[m.phone, m.email, m.address].filter(Boolean).map((x, i) => <span key={i}>{x}</span>)}{!m.phone && !m.email && !m.address && <span className="ac-muted">Contact details appear here</span>}</div>
          </div>
          <div className="ac-pair"><Field label="Phone"><input inputMode="tel" maxLength={40} value={s.phone} placeholder={d.pump.phone || ''} onChange={(e) => set('phone', e.target.value)} /></Field>
            <Field label="Email (if any)"><input type="email" maxLength={80} value={s.email} onChange={(e) => set('email', e.target.value)} /></Field></div>
          <Field label="Address"><input maxLength={160} value={s.address} placeholder={d.pump.address || ''} onChange={(e) => set('address', e.target.value)} /></Field>
          <div className="ac-pair"><Field label="Village"><input maxLength={40} value={s.village} onChange={(e) => set('village', e.target.value)} /></Field>
            <Field label="Taluka"><input maxLength={40} value={s.taluka} onChange={(e) => set('taluka', e.target.value)} /></Field>
            <Field label="District"><input maxLength={40} value={s.district} onChange={(e) => set('district', e.target.value)} /></Field>
            <Field label="State (for the holiday list)"><input maxLength={40} value={s.state} placeholder="Maharashtra" onChange={(e) => set('state', e.target.value)} /></Field></div>
        </section>
        <section className="ac-card">
          <h3>Top bar</h3>
          <div className="ac-pair">{logo('logo_left', 'Left logo', 'Empty = the oil company’s own logo.')}{logo('logo_right', 'Right logo', 'Your firm’s logo.')}</div>
          <Field label="Heading" hint="Centre of the top bar. Empty shows the pump name."><input value={s.heading} maxLength={60} placeholder={d.pump.name} onChange={(e) => set('heading', e.target.value)} /></Field>
          <div className="ac-pair"><Field label="Heading font"><select value={s.heading_font} onChange={(e) => set('heading_font', e.target.value)}>{Object.entries(FONTS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}</select></Field>
            <Field label="Colours"><div className="ac-row"><label className="ac-color">Text<input type="color" value={s.heading_color} onChange={(e) => set('heading_color', e.target.value)} /></label>
              <label className="ac-color">Bar<input type="color" value={s.header_bg || t.bar[0]} onChange={(e) => set('header_bg', e.target.value)} /></label>{s.header_bg && <button className="ac-btn ghost sm" onClick={() => set('header_bg', '')}>Reset</button>}</div></Field></div>
        </section>
        <section className="ac-card">
          <h3>Footer</h3>
          <Field label="Footer text" hint="Shown at the bottom of every screen and on the PDF."><input value={s.footer_text} maxLength={140} placeholder="e.g. Thank you — Shree Petroleum, Pune" onChange={(e) => set('footer_text', e.target.value)} /></Field>
          <Field label="Footer colour"><label className="ac-color"><input type="color" value={s.footer_color} onChange={(e) => set('footer_color', e.target.value)} /></label></Field>
        </section>
        <section className="ac-card">
          <h3>Shift close</h3>
          {[['extras', 'Other sales step', 'Engine oil and other non-fuel sales'], ['whatsapp', 'WhatsApp statements', 'Day-end messages to customers'], ['pdf', 'PDF report button', 'Download of the shift report']].map(([k, l, h]) => (
            <div key={k} className="ac-switchrow"><div><b>{l}</b><small className="ac-muted">{h}</small></div><Toggle on={s.features[k]} label={l} onChange={(v) => feat(k, v)} /></div>))}
          <Field label="Big-reading warning (litres)" hint="A meter reading above this asks “are you sure?”"><input type="number" inputMode="numeric" value={s.calc.big_jump} onChange={(e) => setS((x) => ({ ...x, calc: { ...x.calc, big_jump: Number(e.target.value) } }))} /></Field>
        </section>
      </div>
      <aside className="ac-col sticky">
        <section className="ac-card">
          <h3>Preview</h3>
          <div className="appbar branded ac-preview" style={{ position: 'static', ...themeVars(m) }}>
            <div className="barbrand"><BrandMark logo={leftLogo(m)} text={t.short} side="l" />
              <div className="barname" style={{ color: m.heading_color, fontFamily: FONTS[m.heading_font].css }}>{m.heading || d.pump.name}</div>
              <BrandMark logo={m.logo_right} text="" side="r" /></div></div>
          {m.footer_text && <small className="ac-foot" style={{ color: m.footer_color }}>{m.footer_text}</small>}
        </section>
        {err && <p className="ac-err">{err}</p>}
        <div className="ac-savebar"><button className="ac-btn primary lg" disabled={!dirty || busy} onClick={() => save()}>{busy ? "Saving…" : dirty ? "Save changes" : 'Saved'}</button>{dirty && <button className="ac-btn ghost lg" onClick={() => setS(JSON.parse(saved))}>Undo</button>}</div>
      </aside>
    </div>
  );
}
