import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { tr } from '../i18n.js';

// Owner > Settings: holidays (with "Banks closed") and the low level of each tank, as shown on the lock screen.
export function Holidays() {
  const [list, setList] = useState(null); const [f, setF] = useState({ id: null, date: '', name: '', banks_closed: true }); const [err, setErr] = useState('');
  const load = () => api('rates?holidays=1').then((d) => setList(d.holidays)).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const save = async () => { setErr(''); try { const d = await api('rates', { method: 'POST', body: { action: 'holiday_save', ...f } }); setList(d.holidays); setF({ id: null, date: '', name: '', banks_closed: true }); } catch (e) { setErr(e.message); } };
  const del = async (h) => { if (!window.confirm(tr('hol.sure', { n: h.name }))) return; try { setList((await api('rates', { method: 'POST', body: { action: 'holiday_delete', id: h.id } })).holidays); } catch (e) { setErr(e.message); } };
  return (
    <div className="holset" data-testid="holidays">
      <p className="muted" style={{ margin: 0 }}>{tr('hol.auto')}</p>
      {(list || []).map((h) => <div key={h.id} className="holrow"><span><b>{h.name}</b><small>{h.date}{h.banks_closed ? ' · ' + tr('lock.bankClosed') : ''}</small></span><button type="button" className="mini" onClick={() => setF({ id: h.id, date: h.date, name: h.name, banks_closed: h.banks_closed })}>{tr('hol.edit')}</button><button type="button" className="mini danger" onClick={() => del(h)}>{tr('hol.delete')}</button></div>)}
      {list && !list.length && <p className="muted" style={{ margin: 0 }}>{tr('hol.none')}</p>}
      <div className="holform"><input type="date" data-testid="hol-date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /><input data-testid="hol-name" placeholder={tr('hol.name')} maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <label className="switchrow"><span>{tr('lock.bankClosed')}</span><input type="checkbox" role="switch" data-testid="hol-bank" checked={f.banks_closed} onChange={(e) => setF({ ...f, banks_closed: e.target.checked })} /></label>
        <button type="button" className="primary" data-testid="hol-save" disabled={!f.date || f.name.trim().length < 2} onClick={save}>{f.id ? tr('hol.update') : tr('hol.add')}</button>{f.id && <button type="button" onClick={() => setF({ id: null, date: '', name: '', banks_closed: true })}>{tr('hol.cancel')}</button>}</div>
      {err && <p className="err" role="alert" style={{ margin: 0 }}>{err}</p>}
    </div>
  );
}
export function TankLow() {
  const [tanks, setTanks] = useState(null); const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  useEffect(() => { api('rates?tanklow=1').then((d) => setTanks(d.tanks)).catch((e) => setErr(e.message)); }, []);
  const save = async (t, pct) => { setErr(''); setMsg(''); try { setTanks((await api('rates', { method: 'POST', body: { action: 'tank_low', tank_id: t.id, pct: Number(pct) } })).tanks); setMsg(tr('crewdef.saved')); } catch (e) { setErr(e.message); } };
  return (
    <div className="holset" data-testid="tank-low">
      <p className="muted" style={{ margin: 0 }}>{tr('tlow.sub')}</p>
      {(tanks || []).map((t) => <label key={t.id} className="holrow"><span><b>{t.name}</b><small>{t.fuel}</small></span><input inputMode="numeric" data-testid={'low-' + t.id} defaultValue={t.pct} key={t.id + t.pct} style={{ width: 80, textAlign: 'right' }} onBlur={(e) => { if (Number(e.target.value) !== t.pct) save(t, e.target.value); }} /> %</label>)}
      {msg && <small className="ccok" role="status">✓ {msg}</small>}{err && <p className="err" role="alert" style={{ margin: 0 }}>{err}</p>}
    </div>
  );
}
