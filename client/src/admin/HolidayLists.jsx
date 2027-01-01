import { useEffect, useState } from 'react';
import { adminGet, adminPost } from './adminApi.js';

// Admin: the holiday list of each state and year. The list is data; every pump of that state uses it. In December the admin is reminded to add next year's.
export default function HolidayLists() {
  const [meta, setMeta] = useState(null); const [state, setState] = useState('Maharashtra'); const [year, setYear] = useState(new Date().getFullYear() + (new Date().getMonth() === 11 ? 1 : 0));
  const [rows, setRows] = useState(null); const [listed, setListed] = useState(true); const [err, setErr] = useState(''); const [open, setOpen] = useState(false);
  const blank = { id: null, date: '', name_en: '', name_hi: '', name_mr: '', bank: true, festival: false, may_change: false }; const [f, setF] = useState(blank);
  const loadMeta = () => adminGet('?holidays=1').then(setMeta).catch((e) => setErr(e.message));
  const load = () => adminGet(`?hol_state=${encodeURIComponent(state)}&hol_year=${year}`).then((d) => { setRows(d.rows); setListed(d.listed); }).catch((e) => setErr(e.message));
  useEffect(() => { loadMeta(); }, []);
  useEffect(() => { if (open) load(); }, [open, state, year]);                    // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (b) => { setErr(''); try { await adminPost({ state, ...b }); await Promise.all([load(), loadMeta()]); } catch (e) { setErr(e.message); } };
  const remind = (meta && meta.remind) || [];
  return (
    <section className="ac-card" data-testid="holiday-lists" style={{ marginBottom: 12 }}>
      <div className="ac-row between"><h3>Holiday lists</h3><button className="ac-btn ghost sm" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Open'}</button></div>
      {remind.map((r) => <div key={r.state + r.year} className="ac-warn" role="alert" data-testid="hol-remind">⚠ {r.state} {r.year}: the holiday list is not added yet. {open ? '' : 'Open this card to add it.'}</div>)}
      {open && (<>
        <div className="ac-row"><select value={state} onChange={(e) => setState(e.target.value)}>{((meta && meta.states) || ['Maharashtra']).map((s) => <option key={s}>{s}</option>)}</select>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))}>{[year - 1, year, year + 1].filter((v, i, a) => a.indexOf(v) === i).map((y) => <option key={y}>{y}</option>)}</select>
          {!listed && <button className="ac-btn sm" data-testid="hol-copy" onClick={() => act({ action: 'hol_copy', from: year - 1, to: year })}>Copy {year - 1}'s list</button>}</div>
        {!listed && <p className="ac-muted">Holiday list not added yet for {state} {year}. Copy last year's list and correct the dates, or add the days one by one.</p>}
        {(rows || []).map((h) => <div key={h.id} className="ac-row between"><span><b>{h.name}</b> <small className="ac-muted">{h.date}{h.bank ? ' · bank closed' : ''}{h.festival ? ' · festival' : ''}{h.may_change ? ' · may change' : ''}</small></span>
          <span><button className="ac-btn ghost sm" onClick={() => setF({ id: h.id, date: h.date, name_en: h.name, name_hi: h.name_hi || '', name_mr: h.name_mr || '', bank: h.bank, festival: h.festival, may_change: h.may_change })}>Edit</button> <button className="ac-btn ghost sm danger" onClick={() => window.confirm('Delete ' + h.name + '?') && act({ action: 'hol_delete', id: h.id })}>Delete</button></span></div>)}
        <div className="ac-col">
          <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /><input placeholder="Name (English)" value={f.name_en} onChange={(e) => setF({ ...f, name_en: e.target.value })} />
          <input placeholder="नाम (हिन्दी)" value={f.name_hi} onChange={(e) => setF({ ...f, name_hi: e.target.value })} /><input placeholder="नाव (मराठी)" value={f.name_mr} onChange={(e) => setF({ ...f, name_mr: e.target.value })} />
          <label><input type="checkbox" checked={f.bank} onChange={(e) => setF({ ...f, bank: e.target.checked })} /> Banks closed</label> <label><input type="checkbox" checked={f.festival} onChange={(e) => setF({ ...f, festival: e.target.checked })} /> Festival</label> <label><input type="checkbox" checked={f.may_change} onChange={(e) => setF({ ...f, may_change: e.target.checked })} /> May change</label>
          <button className="ac-btn" disabled={!f.date || f.name_en.trim().length < 2} onClick={async () => { await act({ action: 'hol_save', ...f }); setF(blank); }}>{f.id ? 'Save changes' : 'Add day'}</button></div>
      </>)}
      {err && <p className="ac-err" role="alert">{err}</p>}
    </section>
  );
}
