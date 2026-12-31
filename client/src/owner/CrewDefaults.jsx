import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { tr } from '../i18n.js';

// Owner: the usual number of workers on a Day and on a Night shift. New shifts take the number when they start; shifts already started or closed keep theirs.
export default function CrewDefaults() {
  const [v, setV] = useState({ day: '', night: '' }); const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { api('rates?crew=1').then((d) => setV({ day: String(d.day), night: String(d.night) })).catch((e) => setErr(e.message)); }, []);
  const ok = (x) => /^\d+$/.test(x) && Number(x) >= 1 && Number(x) <= 20;
  async function save() {
    setBusy(true); setErr(''); setMsg('');
    try { const d = await api('rates', { method: 'POST', body: { action: 'crew_defaults', day: Number(v.day), night: Number(v.night) } }); setV({ day: String(d.day), night: String(d.night) }); setMsg(tr('crewdef.saved')); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="crewdef" data-testid="crew-defaults">
      <p className="muted" style={{ margin: 0 }}>{tr('crewdef.sub')}</p>
      <div className="row" style={{ alignItems: 'end' }}>
        {[['day', 'crewdef.day'], ['night', 'crewdef.night']].map(([k, l]) => <label key={k} style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}><small className="muted">{tr(l)}</small><input inputMode="numeric" data-testid={'crewdef-' + k} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value.replace(/\D/g, '').slice(0, 2) })} /></label>)}
        <button type="button" className="primary" disabled={busy || !ok(v.day) || !ok(v.night)} data-testid="crewdef-save" onClick={save}>{tr('crewdef.save')}</button>
      </div>
      {msg && <small className="ccok" role="status">✓ {msg}</small>}{err && <p className="err" role="alert" style={{ margin: 0 }}>{err}</p>}
    </div>
  );
}
