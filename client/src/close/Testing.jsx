import { useEffect, useRef, useState } from 'react';
import { NOZZLES } from '../config.js';
import { tr } from '../i18n.js';
import { fmtL } from './fmt.js';
import { toast } from '../ui.jsx';
import { SaveTick, stateOf } from '../touch/Motion.jsx';
import Sheet from '../touch/Sheet.jsx';
import Chips from '../touch/Chips.jsx';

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
    toast(tr('unused.done', { code: codeOf(n) }), 'ok', { ms: 5000, action: { label: tr('rem.undo'), run: () => act({ action: 'nozzle_status', nozzle_id: n.id, status: 'in_use' }) } });      // shown at once; the saving carries on behind it
    const ok = await act({ action: 'nozzle_status', nozzle_id: n.id, status: 'not_in_use', reason });
    if (!ok) toast(tr('save.failed'), 'bad');
  };
  return (
    <Sheet title={`${codeOf(n)} · ${tr('unused.btn')}`} onClose={onClose} footer={<button type="button" className="primary big" onClick={go}>{tr('unused.btn')}</button>}>
      <b>{tr('unused.title')}</b>
      <Chips label={tr('unused.title')} value={reason} onChange={setReason} options={['repair', 'no_stock', 'no_staff', 'other'].map((k) => ({ value: k, label: tr('unused.' + k) }))} />
    </Sheet>
  );
}

// One screen, grouped by machine like the attendance cards: every nozzle has its litres box (type 0 for none); a changed box has a small button to go back to the usual litres.
// Changes are saved by themselves a moment after typing.
export default function TestingStep({ data, act }) {
  const t = data.testing || { due: data.shift.shift_no === 1, default_litres: 5, nozzles: {} };
  const mt = (id) => data.meters.find((x) => x.nozzle_id === id) || {};
  const def = (id) => t.nozzles[id] ?? t.default_litres;
  const litres = (id) => Number(mt(id).test_litres) || 0;
  const through = (id) => { const m = mt(id); return m.opening != null && m.closing != null && !m.reset_reason ? m.closing - m.opening : null; };
  const active = NOZZLES.filter((n) => !mt(n.id).not_in_use);
  const [vals, setVals] = useState({});
  const val = (id) => (vals[id] !== undefined ? vals[id] : String(litres(id)));
  const errorOf = (n) => { const v = num(val(n.id)), th = through(n.id); if (!Number.isFinite(v) || v < 0) return tr('tst.errNum'); if (th != null && v > th + 1e-9) return tr('tst.errMore', { l: fmtL(th) }); return null; };
  const timer = useRef(null), pending = useRef(null), actRef = useRef(act); actRef.current = act;
  const [ts, setTs] = useState('idle');
  const flush = async () => { clearTimeout(timer.current); const v = pending.current; pending.current = null; if (v && Object.keys(v).length) { setTs('saving'); const d = await actRef.current({ action: 'testing', values: v }); setTs(stateOf(d)); } };
  useEffect(() => () => flush(), []);               // leaving the step saves what is typed
  const change = (id, text) => {
    const next = { ...vals, [id]: text.replace(',', '.').replace(/[^0-9.]/g, '') };
    setVals(next);
    const values = {}; for (const n of active) { const x = next[n.id] !== undefined ? num(next[n.id]) : litres(n.id); const th = through(n.id); if (Number.isFinite(x) && x >= 0 && !(th != null && x > th + 1e-9) && next[n.id] !== undefined) values[n.id] = x; }
    pending.current = values; clearTimeout(timer.current); timer.current = setTimeout(flush, 450);
  };
  const resetAll = () => { const next = Object.fromEntries(active.map((n) => [n.id, String(def(n.id))])); setVals(next); pending.current = Object.fromEntries(active.map((n) => [n.id, def(n.id)])); flush(); toast(tr('tst.resetDone')); };
  const total = r3(active.reduce((a, n) => a + (Number.isFinite(num(val(n.id))) ? num(val(n.id)) : 0), 0));
  if (!t.due) return <div className="card testcard done"><div className="step"><h3>{tr('tst.title')}</h3><span className="badge ok">✓</span></div><p style={{ margin: 0 }}>{tr('tst.none')}</p></div>;
  const machines = [...new Set(NOZZLES.map((n) => n.machine))].map((no) => { const list = NOZZLES.filter((n) => n.machine === no); return { no, name: (list[0] && list[0].machine_name) || tr('crew.machine', { n: no }), list }; });
  return (
    <>
      <div className="card testhead" data-testid="testing-card"><div className="step"><h3>{tr('tst.title')}</h3><button type="button" className="linkbtn" onClick={resetAll}>{tr('tst.reset')}</button></div>
        <SaveTick state={ts} onRetry={flush} />
        <div className="testbig"><b>{fmtL(total)}<span> L</span></b><small>{tr('tst.sub')}</small></div></div>
      {machines.map((g) => (
        <div key={g.no} className="card testmach">
          <h4 className="machname">{g.name}</h4>
          <div className="testfuels">{[...new Set(g.list.map((n) => n.fuel))].map((f) => (
            <div key={f} className="testfuel"><b className={'testfuelname ' + f}>{f}</b>
              <div className="testgrid">{g.list.filter((n) => n.fuel === f).map((n) => {
                if (mt(n.id).not_in_use) return <div key={n.id} className="tcell off"><Chip n={n} grey /><span className="badge">{tr('unused.tag')}</span></div>;
                const v = num(val(n.id)), changed = Number.isFinite(v) && Math.abs(v - def(n.id)) > 1e-9, err = errorOf(n);
                return (
                  <div key={n.id} className={'tcell' + (changed ? ' chg' : '') + (err ? ' bad' : '')}>
                    <Chip n={n} />
                    <span className="trbox"><input inputMode="decimal" aria-label={n.label} data-testid={'test-' + n.id} value={val(n.id)} onChange={(e) => change(n.id, e.target.value)} /><small>L</small>
                      {changed && <button type="button" className="tdef" aria-label={tr('tst.reset')} title={tr('tst.changedRow', { d: r3(def(n.id)) })} onClick={() => change(n.id, String(def(n.id)))}>↺</button>}</span>
                    {err && <small className="trnote err">{err}</small>}
                  </div>);
              })}</div>
            </div>))}</div>
        </div>))}
    </>
  );
}
