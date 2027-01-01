import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { tr } from '../i18n.js';
import { holName } from '../holidays.js';

// Owner > Settings: holidays (with "Banks closed") and the low level of each tank, as shown on the lock screen.
export function Holidays() {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear); const [d, setD] = useState(null); const blank = { id: null, date: '', name_en: '', name_hi: '', name_mr: '', bank: true, festival: false, may_change: false };
  const [f, setF] = useState(blank); const [err, setErr] = useState('');
  const load = (y) => { setD(null); api('rates?hol=' + y).then(setD).catch((e) => setErr(e.message)); };
  useEffect(() => { load(year); }, [year]);
  const save = async () => { setErr(''); try { const r = await api('rates', { method: 'POST', body: { action: 'holiday_save', ...f } }); setF(blank); if (Number(f.date.slice(0, 4)) === year) setD(r); else setYear(Number(f.date.slice(0, 4))); } catch (e) { setErr(e.message); } };
  const del = async (h) => { if (!window.confirm(tr('hol.sure', { n: holName(h.name) }))) return; try { setD(await api('rates', { method: 'POST', body: { action: 'holiday_delete', id: h.id, year } })); } catch (e) { setErr(e.message); } };
  const edit = (h) => setF({ id: h.id, date: h.date, name_en: h.name.en, name_hi: h.name.hi !== h.name.en ? h.name.hi : '', name_mr: h.name.mr !== h.name.en ? h.name.mr : '', bank: h.bank, festival: h.festival, may_change: h.may_change });
  const flag = (k, label) => <label className="switchrow"><span>{tr(label)}</span><input type="checkbox" role="switch" data-testid={'hol-' + k} checked={!!f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} /></label>;
  return (
    <div className="holset" data-testid="holidays">
      <p className="muted" style={{ margin: 0 }}>{tr('hol.auto')}</p>
      <div className="seg" role="group">{[year - 1, year, year + 1].map((y) => <button key={y} type="button" className={y === year ? 'on' : ''} onClick={() => setYear(y)}>{y}</button>)}</div>
      {d && !d.listed && <p className="hnone" data-testid="hol-notadded" style={{ margin: 0 }}>{tr('hol.notAdded')}</p>}
      {d && d.items.map((h) => <div key={h.id} className="holrow"><span><b>{holName(h.name)}</b><small>{h.date}{h.bank ? ' · ' + tr('hol.lg.bank') : ''}{h.festival ? ' · ◆ ' + tr('hol.lg.fest') : ''}{h.may_change ? ' · ' + tr('hol.mayChange') : ''}</small></span><button type="button" className="mini" onClick={() => edit(h)}>{tr('hol.edit')}</button><button type="button" className="mini danger" onClick={() => del(h)}>{tr('hol.delete')}</button></div>)}
      <div className="holform"><input type="date" data-testid="hol-date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        <input data-testid="hol-name" placeholder={tr('hol.name') + ' (English)'} maxLength={80} value={f.name_en} onChange={(e) => setF({ ...f, name_en: e.target.value })} />
        <input placeholder={tr('hol.name') + ' (हिन्दी)'} maxLength={80} value={f.name_hi} onChange={(e) => setF({ ...f, name_hi: e.target.value })} />
        <input placeholder={tr('hol.name') + ' (मराठी)'} maxLength={80} value={f.name_mr} onChange={(e) => setF({ ...f, name_mr: e.target.value })} />
        {flag('bank', 'lock.bankClosed')}{flag('festival', 'hol.lg.fest')}{flag('may_change', 'hol.mayChangeLabel')}
        <button type="button" className="primary" data-testid="hol-save" disabled={!f.date || f.name_en.trim().length < 2} onClick={save}>{f.id ? tr('hol.update') : tr('hol.add')}</button>{f.id && <button type="button" onClick={() => setF(blank)}>{tr('hol.cancel')}</button>}</div>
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
