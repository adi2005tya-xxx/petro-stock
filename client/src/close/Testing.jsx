import { useMemo, useState } from 'react';
import { NOZZLES } from '../config.js';
import { tr } from '../i18n.js';
import { fmtL } from './fmt.js';
import { toast } from '../ui.jsx';
import Sheet from '../touch/Sheet.jsx';
import Chips from '../touch/Chips.jsx';
import { useLongPress } from '../touch/gestures.jsx';

// Daily testing: the usual litres are filled in by themselves (only in the first shift of the day); the manager can change one nozzle for one day.
// Testing is not a sale, not credit and does not reduce the tank: sold = litres through the meter - testing.
export const codeOf = (n) => {
  if (n.code) return n.code;
  const same = NOZZLES.filter((x) => x.machine === n.machine && x.fuel === n.fuel);
  return (n.fuel === 'Petrol' ? 'P' : n.fuel === 'Diesel' ? 'D' : String(n.fuel || '?')[0].toUpperCase()) + (same.findIndex((x) => x.id === n.id) + 1);
};
const num = (v) => { const x = Number(String(v).replace(',', '.')); return String(v).trim() === '' ? NaN : x; };
const r3 = (n) => Math.round(n * 1000) / 1000;
const Chip = ({ n, grey }) => <span className={'fcode sm ' + (grey ? 'grey' : n.fuel)}>{codeOf(n)}</span>;

// "Not in use this shift": no reading, no testing, no salesperson needed. Asks for an optional reason; Undo puts it back.
export function NotInUseSheet({ n, act, onClose }) {
  const [reason, setReason] = useState('repair');
  const go = async () => {
    onClose();
    if (await act({ action: 'nozzle_status', nozzle_id: n.id, status: 'not_in_use', reason })) toast(tr('unused.done', { code: codeOf(n) }), 'ok', { ms: 5000, action: { label: tr('rem.undo'), run: () => act({ action: 'nozzle_status', nozzle_id: n.id, status: 'in_use' }) } });
  };
  return (
    <Sheet title={`${codeOf(n)} · ${tr('unused.btn')}`} onClose={onClose} footer={<button type="button" className="primary big" onClick={go}>{tr('unused.btn')}</button>}>
      <b>{tr('unused.title')}</b>
      <Chips label={tr('unused.title')} value={reason} onChange={setReason} options={['repair', 'no_stock', 'no_staff', 'other'].map((k) => ({ value: k, label: tr('unused.' + k) }))} />
    </Sheet>
  );
}

function TRow({ n, val, setVal, def, error, onMenu }) {
  const lp = useLongPress(onMenu);
  const v = num(val), changed = Number.isFinite(v) && Math.abs(v - def) > 1e-9;
  return (
    <div className={'trow' + (changed ? ' chg' : '') + (error ? ' bad' : '')} onPointerDown={lp.onPointerDown} onPointerMove={lp.onPointerMove} onPointerUp={lp.onPointerUp} onPointerCancel={lp.onPointerCancel} onContextMenu={lp.onContextMenu}>
      <Chip n={n} /><span className="trname">{n.machine_name ? n.machine_name + ' · ' : ''}{n.label}</span>
      <span className="trbox"><input inputMode="decimal" aria-label={n.label} value={val} onChange={(e) => setVal(e.target.value.replace(',', '.').replace(/[^0-9.]/g, ''))} /><small>L</small></span>
      {error ? <small className="trnote err">{error}</small> : changed ? <small className="trnote">{v === 0 ? tr('tst.noToday') : tr('tst.changedRow', { d: r3(def) })}</small> : null}
      <button type="button" className="trmore" aria-label={tr('tst.menu')} onClick={onMenu}>⋯</button>
    </div>
  );
}

export default function TestingStep({ data, act }) {
  const t = data.testing || { due: data.shift.shift_no === 1, default_litres: 5, nozzles: {} };
  const mt = (id) => data.meters.find((x) => x.nozzle_id === id) || {};
  const def = (id) => t.nozzles[id] ?? t.default_litres;
  const active = NOZZLES.filter((n) => !mt(n.id).not_in_use), unused = NOZZLES.filter((n) => mt(n.id).not_in_use);
  const [edit, setEdit] = useState(false); const [vals, setVals] = useState({}); const [menu, setMenu] = useState(null); const [unusedFor, setUnusedFor] = useState(null); const [busy, setBusy] = useState(false);
  const litres = (id) => Number(mt(id).test_litres) || 0;
  const through = (id) => { const m = mt(id); return m.opening != null && m.closing != null && !m.reset_reason ? m.closing - m.opening : null; };
  const fuels = [...new Set(active.map((n) => n.fuel))];
  const sumOf = (ids, f) => r3(active.filter((n) => (f ? n.fuel === f : true)).reduce((a, n) => a + (ids ? ids(n.id) : 0), 0));
  const cur = (id) => (edit && vals[id] !== undefined ? (Number.isFinite(num(vals[id])) ? num(vals[id]) : 0) : litres(id));
  const changedN = active.filter((n) => Math.abs(litres(n.id) - def(n.id)) > 1e-9).length;
  const errors = useMemo(() => { const e = {}; for (const n of active) { const v = num(vals[n.id] ?? ''), th = through(n.id); if (edit && vals[n.id] !== undefined) { if (!Number.isFinite(v) || v < 0) e[n.id] = tr('tst.errNum'); else if (th != null && v > th + 1e-9) e[n.id] = tr('tst.errMore', { l: fmtL(th) }); } } return e; }, [vals, edit, data]);       // eslint-disable-line react-hooks/exhaustive-deps

  const open = () => { setVals(Object.fromEntries(active.map((n) => [n.id, String(litres(n.id))]))); setEdit(true); };
  const reset = () => { const before = vals; setVals(Object.fromEntries(active.map((n) => [n.id, String(def(n.id))]))); toast(tr('tst.resetDone'), 'ok', { ms: 5000, action: { label: tr('rem.undo'), run: () => setVals(before) } }); };
  async function save() {
    setBusy(true);
    const values = Object.fromEntries(active.map((n) => [n.id, Math.max(0, num(vals[n.id]) || 0)]));
    const d = await act({ action: 'testing', values }); setBusy(false);
    if (d) { setEdit(false); toast(tr('tst.saved')); }
  }

  if (!t.due) return <div className="card testcard done"><div className="step"><h3>{tr('tst.title')}</h3><span className="badge ok">✓</span></div><p style={{ margin: 0 }}>{tr('tst.none')}</p></div>;

  const totals = (
    <div className="card testtot"><b>{tr('tst.totalTitle')}</b>
      {fuels.map((f) => <div key={f} className="kv"><span>{f}</span><b>{fmtL(sumOf(cur, f))} L</b></div>)}
      <div className="kv big"><span>{tr('tst.total')}</span><b>{fmtL(sumOf(cur))} L</b></div></div>
  );

  if (edit) return (
    <>
      <div className="card testhead"><div className="step"><h3>{tr('tst.title')}</h3><button type="button" className="linkbtn" onClick={reset}>{tr('tst.reset')}</button></div><small className="muted">{tr('tst.sub')}</small></div>
      <div className="card testrows">
        {active.map((n) => <TRow key={n.id} n={n} val={vals[n.id] ?? ''} setVal={(v) => setVals((x) => ({ ...x, [n.id]: v }))} def={def(n.id)} error={errors[n.id]} onMenu={() => setMenu(n)} />)}
        {unused.map((n) => <div key={n.id} className="trow off"><Chip n={n} grey /><span className="trname">{n.machine_name ? n.machine_name + ' · ' : ''}{n.label}</span><span className="badge">{tr('unused.tag')}</span></div>)}
      </div>
      {totals}
      <small className="muted">{tr('tst.hint')}</small>
      <div className="row"><button type="button" onClick={() => setEdit(false)}>{tr('rem.cancel')}</button><button type="button" className="primary big" disabled={busy || Object.keys(errors).length > 0} data-testid="save-testing" onClick={save}>{tr('tst.save')}</button></div>
      {menu && (
        <Sheet title={`${codeOf(menu)} · ${menu.label}`} onClose={() => setMenu(null)}>
          <div className="rmenu">
            <button type="button" onClick={() => { setVals((x) => ({ ...x, [menu.id]: '0' })); setMenu(null); }}>{tr('tst.noTodayBtn')}</button>
            <button type="button" onClick={() => { setUnusedFor(menu); setMenu(null); }}>{tr('unused.btn')}</button>
          </div>
        </Sheet>)}
      {unusedFor && <NotInUseSheet n={unusedFor} act={act} onClose={() => setUnusedFor(null)} />}
    </>
  );

  const tested = active.filter((n) => litres(n.id) > 0);
  return (
    <div className="card testcard" data-testid="testing-card">
      <div className="step"><h3>{tr('tst.title')}</h3><span className={'badge ' + (changedN ? 'warn' : 'ok')}>{changedN ? tr('tst.changed', { n: changedN }) : tr('tst.same')}</span></div>
      <div className="testbig"><b>{fmtL(sumOf(litres))}<span> L</span></b><small>{tr('tst.from', { n: tested.length })}</small></div>
      <div className="testtiles">{fuels.map((f) => <div key={f} className="tile"><small>{f}</small><b>{fmtL(sumOf(litres, f))} L</b></div>)}</div>
      <div className="tchips">{tested.map((n) => <span key={n.id} className="chip2"><Chip n={n} /> {fmtL(litres(n.id))} L</span>)}{unused.map((n) => <span key={n.id} className="chip2 off"><Chip n={n} grey /> {tr('unused.tag')}</span>)}</div>
      {unused.map((n) => <small key={n.id} className="muted">{tr('tst.unusedNote', { code: codeOf(n) })}</small>)}
      <button type="button" className="big" data-testid="change-testing" onClick={open}>{tr('tst.change')}</button>
      {unusedFor && <NotInUseSheet n={unusedFor} act={act} onClose={() => setUnusedFor(null)} />}
    </div>
  );
}
