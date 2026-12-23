import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { tr } from '../i18n.js';
import { useSettings, applySettings } from '../settings.js';
import { DEFAULT_STAFF_TEXT, STAFF_MAX, mergeStaffMessage } from '../../shared/brand.js';
import Chips from '../touch/Chips.jsx';
import StaffMessage from '../StaffMessage.jsx';
import { toast } from '../ui.jsx';

const LANGS = [['en', 'English'], ['mr', 'मराठी'], ['hi', 'हिंदी']];
const count = (s) => [...String(s)].length;

// Owner: the short message staff see at the bottom of their screen (on/off, language, one text per language, live preview)
export default function StaffMessageSettings() {
  const cfg = useSettings();
  const [v, setV] = useState(() => cfg.staff_message); const [saved, setSaved] = useState(() => JSON.stringify(cfg.staff_message)); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { if (JSON.stringify(v) === saved) { setV(cfg.staff_message); setSaved(JSON.stringify(cfg.staff_message)); } }, [cfg.staff_message]);       // eslint-disable-line react-hooks/exhaustive-deps
  const over = LANGS.some(([k]) => count(v.text[k]) > STAFF_MAX), dirty = JSON.stringify(v) !== saved;
  const setText = (k, t) => setV((x) => ({ ...x, text: { ...x.text, [k]: t } }));
  async function save() {
    setBusy(true); setErr('');
    try { const d = await api('rates', { method: 'POST', body: { action: 'staff_message', staff_message: v } }); const m = mergeStaffMessage(d.staff_message); setV(m); setSaved(JSON.stringify(m)); applySettings({ ...cfg, staff_message: m }); toast(tr('staffmsg.saved')); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  }
  return (
    <section className="card staffset">
      <h3>{tr('staffmsg.title')}</h3><small className="muted">{tr('staffmsg.sub')}</small>
      <label className="switchrow"><span><b>{tr('staffmsg.on')}</b></span><input type="checkbox" role="switch" checked={v.enabled} onChange={(e) => setV({ ...v, enabled: e.target.checked })} /></label>
      <b>{tr('staffmsg.lang')}</b>
      <Chips label={tr('staffmsg.lang')} value={v.language} onChange={(l) => setV({ ...v, language: l })} options={LANGS.map(([value, label]) => ({ value, label }))} />
      {LANGS.map(([k, label]) => {
        const n = count(v.text[k]);
        return (
          <div key={k} className="smfield">
            <label className="lbl">{label}<textarea rows={3} value={v.text[k]} lang={k} aria-invalid={n > STAFF_MAX} onChange={(e) => setText(k, e.target.value)} /></label>
            <div className="smmeta"><button type="button" className="linkbtn" onClick={() => setText(k, DEFAULT_STAFF_TEXT[k])}>{tr('staffmsg.reset')}</button><span className={n > STAFF_MAX ? 'bad' : 'muted'}>{n} / {STAFF_MAX}</span></div>
          </div>);
      })}
      <b>{tr('staffmsg.preview')}</b>
      <div className="smphone"><StaffMessage value={{ ...v, enabled: true }} preview /></div>
      {err && <p className="err">{err}</p>}
      <button type="button" className="primary big" disabled={busy || over || !dirty} onClick={save}>{busy ? '…' : tr('staffmsg.save')}</button>
    </section>
  );
}
