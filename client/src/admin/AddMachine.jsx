import { useEffect, useMemo, useState } from 'react';
import { Field, Toggle } from './Pieces.jsx';
import MachineView from '../machine/MachineView.jsx';
import { tr } from '../i18n.js';
import { BRANDS, LAYOUTS, MAX_PER_SIDE, BASE_TYPES, UNITS, UNIT_FOR, NEEDS_TANK } from '../../shared/machine.js';

// Admin "Add machine": three steps on one screen. 1 layout, 2 the fuel of each nozzle, 3 opening readings and review. Each card turns green with a tick when done.
const slot = (o = {}) => ({ own: true, product_id: '', tank_id: '', nameEdit: null, master: null, ...o });
const mk = (n) => Array.from({ length: n }, () => slot());
const GROUPS = [['Petrol', 'Petrol'], ['Diesel', 'Diesel'], ['gas', 'mach.gas']];

function LayoutThumb({ l }) {                                  // a small top view of a quick-start layout
  const row = (n, y) => Array.from({ length: n }, (_, i) => <circle key={y + i} cx={14 + i * 14} cy={y} r="5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray={l.satellite && i === 1 ? '2 2' : ''} />);
  return (
    <svg viewBox="0 0 74 40" width="74" height="40" aria-hidden="true">
      {row(l.a, l.sides === 2 ? 9 : 13)}<rect x="6" y={l.sides === 2 ? 17 : 22} width="62" height="6" rx="3" fill="currentColor" opacity=".35" />{l.sides === 2 && row(l.b, 31)}
    </svg>
  );
}

export default function AddMachine({ d, act, onClose }) {
  const pump = d.pump;
  const products = d.products || [];
  const nextNo = d.machines.length + 1;
  const [name, setName] = useState(`Machine ${nextNo}`);
  const [brand, setBrand] = useState('Gilbarco');
  const [layoutId, setLayoutId] = useState('each1');
  const [sides, setSides] = useState(2);
  const [A, setA] = useState(mk(1));
  const [B, setB] = useState(mk(1));
  const [sameB, setSameB] = useState(true);
  const [rd, setRd] = useState({});                              // opening readings by nozzle key (A0, B1 …)
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState(null);                       // the "add fuel manually" sheet: the nozzle it was opened from
  const [showProducts, setShowProducts] = useState(false);

  useEffect(() => { if (!products.length) act({ action: 'seed_products', pump_id: pump.id }); }, []);        // eslint-disable-line react-hooks/exhaustive-deps

  const prod = (id) => products.find((p) => String(p.id) === String(id));
  const tanksOf = (base) => d.tanks.filter((t) => t.fuel === base);
  const pick = (l) => {
    setLayoutId(l.id); setSides(l.sides);
    const a = mk(l.a); if (l.satellite) { a[1] = slot({ own: false, master: 'A1' }); }
    setA(a); setB(mk(l.b)); setSameB(l.sides === 2);
  };
  const effB = sides === 2 ? (sameB ? A : B) : [];
  const setSide = (side) => (side === 'A' ? setA : setB);
  const upd = (side, i, patch) => {
    if (side === 'B' && sameB) return;
    setSide(side)((arr) => arr.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  };
  const addN = (side) => setSide(side)((arr) => (arr.length < MAX_PER_SIDE ? [...arr, slot()] : arr));
  const delN = (side, i) => setSide(side)((arr) => arr.filter((_, k) => k !== i));

  // every nozzle of the drawing, with its fuel and automatic name ("Petrol 3": the Nth nozzle of that fuel on this machine)
  const all = useMemo(() => {
    const out = []; const counts = {};
    for (const [side, arr] of [['A', A], ['B', effB]]) arr.forEach((s, i) => {
      const p = prod(s.product_id), key = p ? p.name : '';
      if (p) counts[key] = (counts[key] || 0) + 1;
      out.push({ ...s, reading: rd[side + i] ?? '', side, slot: i, key: side + i, product: p ? p.name : '', base: p ? p.base_type : '', fuel: p ? p.base_type : '', n: p ? counts[key] : 0 });
    });
    return out;
  }, [A, effB, products, rd]);                                       // eslint-disable-line react-hooks/exhaustive-deps
  const autoName = (n) => n.nameEdit ?? (n.product ? `${n.product} ${n.n}` : '');
  const tankOf = (n) => { const p = prod(n.product_id); if (!p || !p.tank_required) return ''; return n.tank_id || (tanksOf(p.base_type)[0] || {}).id || ''; };
  const errOf = (n) => {
    const p = prod(n.product_id);
    if (!p) return tr('mach.errFuel');
    if (p.tank_required && !tankOf(n)) return tr('mach.errTank', { fuel: p.name });
    if (!n.own && !all.some((m) => m.own)) return tr('mach.satNeed');
    return '';
  };
  const done1 = all.length > 0 && name.trim().length > 0;
  const done2 = all.length > 0 && all.every((n) => !errOf(n));
  const readingErr = (n) => (n.own && (n.reading === '' || !Number.isFinite(Number(n.reading)) || Number(n.reading) < 0) ? tr('mach.errReading') : '');
  const done3 = done2 && all.every((n) => !readingErr(n));
  const drawn = all.map((n) => ({ key: n.key, side: n.side, slot: n.slot, fuel: n.fuel || 'Other', product: n.product || '', master: !n.own ? n.master : null }));

  function setAll(base) { const p = products.find((x) => x.base_type === base && x.name === base && x.active); if (!p) return; setA((arr) => arr.map((s) => ({ ...s, product_id: p.id, tank_id: '' }))); if (!sameB) setB((arr) => arr.map((s) => ({ ...s, product_id: p.id, tank_id: '' }))); }
  function onFuel(side, i, v) {
    if (v === '__add') { setSheet({ side, i }); return; }
    upd(side, i, { product_id: v, tank_id: '' });
  }

  async function save(another) {
    setTried(true);
    if (!done3 || busy) return;
    setBusy(true);
    const nozzles = all.map((n) => ({ side: n.side, slot: n.slot, name: autoName(n), product_id: Number(n.product_id), tank_id: tankOf(n) || null, has_own_meter: n.own, master_slot: n.own ? null : n.master, opening_reading: n.own ? Number(n.reading) : null }));
    const r = await act({ action: 'save_machine', pump_id: pump.id, name: name.trim(), brand, layout_id: layoutId, nozzles });
    setBusy(false);
    if (!r) return;
    if (another) { setName(`Machine ${nextNo + 1}`); setTried(false); setRd({}); setA((arr) => arr.map((s) => ({ ...s, nameEdit: null }))); setB((arr) => arr.map((s) => ({ ...s, nameEdit: null }))); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    else onClose();
  }

  const slots = (side, arr, locked) => (
    <div className="mc-side">
      <b className="mc-sidename">{tr('mv.side', { s: side })}</b>
      <div className="mc-slots">
        {arr.map((s, i) => {
          const n = all.find((x) => x.key === side + i) || {};
          return (
            <div key={i} className="mc-slot">
              <span className="mc-slotno">{side}{i + 1}</span>
              <label className="mc-chk"><input type="checkbox" checked={s.own} disabled={locked} onChange={(e) => upd(side, i, { own: e.target.checked, master: e.target.checked ? null : 'A1' })} /> {tr('mach.ownMeter')}</label>
              {!s.own && !locked && <select aria-label={tr('mach.master')} value={s.master || 'A1'} onChange={(e) => upd(side, i, { master: e.target.value })}>{all.filter((m) => m.own).map((m) => <option key={m.key} value={`${m.side}${m.slot + 1}`}>{tr('mach.master')} {m.side}{m.slot + 1}</option>)}</select>}
              {!locked && arr.length > 1 && <button type="button" className="ac-x" aria-label={tr('mach.remove')} onClick={() => delN(side, i)}>×</button>}
            </div>);
        })}
      </div>
      {!locked && arr.length < MAX_PER_SIDE && <button type="button" className="ac-btn ghost sm" onClick={() => addN(side)}>{tr('mach.addNozzle')}</button>}
    </div>);

  const fuelRow = (n, locked) => {
    const p = prod(n.product_id), err = (tried || p) && errOf(n);
    return (
      <div className="mc-fuelrow">
        <span className="mc-slotno">{n.side}{n.slot + 1}</span>
        <select aria-label={tr('mach.fuel')} value={n.product_id} disabled={locked} onChange={(e) => onFuel(n.side, n.slot, e.target.value)}>
          <option value="">{tr('mach.pickBase')}…</option>
          {GROUPS.map(([g, label]) => { const ps = products.filter((x) => x.active && (g === 'gas' ? !['Petrol', 'Diesel'].includes(x.base_type) : x.base_type === g)); return ps.length ? <optgroup key={g} label={g === 'gas' ? tr(label) : label}>{ps.map((x) => <option key={x.id} value={x.id}>{x.name}{x.unit !== 'Litres' ? ` (${x.unit})` : ''}</option>)}</optgroup> : null; })}
          <option value="__add">{tr('mach.addFuel')}</option>
        </select>
        {p && p.tank_required && <select aria-label={tr('mach.tank')} value={tankOf(n)} disabled={locked} onChange={(e) => upd(n.side, n.slot, { tank_id: e.target.value })}>{tanksOf(p.base_type).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}
        {p && !p.tank_required && <small className="ac-muted">{tr('mach.noTank')}</small>}
        {p && <small className="ac-muted">{p.rate != null ? `₹${p.rate}/${p.unit === 'Litres' ? 'L' : p.unit}` : ''}</small>}
        <input aria-label="Nozzle name" className="mc-nname" value={autoName(n)} disabled={locked || !p} onChange={(e) => upd(n.side, n.slot, { nameEdit: e.target.value })} />
        {err && <small className="ac-err mc-err">{err}</small>}
      </div>);
  };

  return (
    <div className="mc">
      <div className={'ac-card mc-card' + (done1 ? ' ok' : '')}>
        <h3><i className="mc-tick">{done1 ? '✓' : '1'}</i>{tr('mach.step1')}</h3>
        <div className="ac-pair"><Field label={tr('mach.name')}><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label={tr('mach.brand')}><select value={brand} onChange={(e) => setBrand(e.target.value)}>{BRANDS.map((b) => <option key={b}>{b}</option>)}</select></Field></div>
        <b>{tr('mach.layouts')}</b>
        <div className="mc-layouts">{LAYOUTS.map((l) => <button key={l.id} type="button" className={'mc-layout' + (layoutId === l.id ? ' on' : '')} aria-pressed={layoutId === l.id} onClick={() => pick(l)}><LayoutThumb l={l} /><span>{tr('lay.' + l.id)}</span></button>)}</div>
        <div className="ac-seg">{[[1, 'mach.oneSide'], [2, 'mach.twoSides']].map(([n, k]) => <button key={n} type="button" className={sides === n ? 'on' : ''} onClick={() => { setSides(n); if (n === 2 && !B.length) setB(mk(A.length)); }}>{tr(k)}</button>)}</div>
        <div className="mc-sides">{slots('A', A)}{sides === 2 && <>
          <label className="ac-row mc-same"><Toggle on={sameB} label={tr('mach.sameB')} onChange={setSameB} /> {tr('mach.sameB')}</label>
          {slots('B', sameB ? A : B, sameB)}</>}</div>
        <MachineView name={name || '—'} brand={brand} nozzles={drawn} size="large" empty />
      </div>

      <div className={'ac-card mc-card' + (done2 ? ' ok' : '')}>
        <h3><i className="mc-tick">{done2 ? '✓' : '2'}</i>{tr('mach.step2')}</h3>
        <div className="ac-row wrap"><button type="button" className="ac-btn ghost sm" onClick={() => setAll('Petrol')}>{tr('mach.allPetrol')}</button><button type="button" className="ac-btn ghost sm" onClick={() => setAll('Diesel')}>{tr('mach.allDiesel')}</button>
          <button type="button" className="ac-btn ghost sm" onClick={() => setShowProducts(!showProducts)}>{tr('mach.products')} {showProducts ? '▴' : '▾'}</button></div>
        {showProducts && <div className="mc-products">{products.map((p) => <label key={p.id} className="mc-chk"><input type="checkbox" checked={p.active} onChange={(e) => act({ action: 'set_product_active', id: p.id, active: e.target.checked })} /> {p.name}{p.unit !== 'Litres' ? ` (${p.unit})` : ''}</label>)}</div>}
        {all.filter((n) => n.side === 'A').map((n) => <div key={n.key}>{fuelRow(n)}</div>)}
        {sides === 2 && all.filter((n) => n.side === 'B').map((n) => <div key={n.key}>{fuelRow(n, sameB)}</div>)}
      </div>

      <div className={'ac-card mc-card' + (done3 ? ' ok' : '')}>
        <h3><i className="mc-tick">{done3 ? '✓' : '3'}</i>{tr('mach.step3')}</h3>
        {all.filter((n) => n.own).map((n) => (
          <div key={n.key} className="mc-fuelrow"><span className="mc-slotno">{n.side}{n.slot + 1}</span><span>{autoName(n) || '—'}</span>
            <input inputMode="decimal" aria-label={tr('mach.opening')} placeholder={tr('mach.opening')} value={rd[n.key] ?? ''} onChange={(e) => setRd({ ...rd, [n.key]: e.target.value.replace(/[^\d.]/g, '') })} />
            {tried && readingErr(n) && <small className="ac-err mc-err">{readingErr(n)}</small>}</div>))}
        <b>{tr('mach.review')}</b>
        <MachineView name={name} brand={brand} nozzles={drawn} size="large" />
        <table className="mc-review"><tbody>{all.map((n) => <tr key={n.key}><td>{n.side}{n.slot + 1}</td><td>{autoName(n)}</td><td>{n.product}</td><td>{(d.tanks.find((t) => String(t.id) === String(tankOf(n))) || {}).name || ''}</td></tr>)}</tbody></table>
        <small className="ac-muted">{tr('mach.effective')}</small>
        <div className="ac-row wrap"><button type="button" className="ac-btn primary lg" disabled={busy} onClick={() => save(false)}>{tr('mach.save')}</button>
          <button type="button" className="ac-btn ghost" disabled={busy} onClick={() => save(true)}>{tr('mach.saveMore')}</button>
          <button type="button" className="ac-btn ghost" onClick={onClose}>{tr('mach.cancel')}</button></div>
      </div>

      {sheet && <FuelSheet d={d} act={act} onClose={() => setSheet(null)} onSaved={(id) => { upd(sheet.side, sheet.i, { product_id: id, tank_id: '' }); setSheet(null); }} />}
    </div>
  );
}

// "+ Add fuel manually": name, base type, unit, rate, tank. Saving adds it to the pump's products and selects it for the nozzle.
function FuelSheet({ d, act, onClose, onSaved }) {
  const [f, setF] = useState({ name: '', base_type: 'Petrol', unit: 'Litres', rate: '', tank_id: '', newTank: false, tankName: '', capacity: '' });
  const [busy, setBusy] = useState(false);
  const need = NEEDS_TANK[f.base_type], tanks = d.tanks.filter((t) => t.fuel === f.base_type);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const ok = f.name.trim() && Number(f.rate) > 0 && (!need || f.tank_id || f.newTank || tanks.length);
  async function save() {
    setBusy(true);
    const r = await act({ action: 'add_product', pump_id: d.pump.id, name: f.name, base_type: f.base_type, unit: f.unit, rate: Number(f.rate), tank_id: need && !f.newTank ? (f.tank_id || tanks[0]?.id || null) : null,
      new_tank: need && f.newTank ? { name: f.tankName, capacity_litres: f.capacity === '' ? null : Number(f.capacity) } : undefined });
    setBusy(false);
    if (r && r.created) onSaved(r.created.product_id);
  }
  return (
    <div className="photomodal" onClick={onClose}>
      <div className="ac-card mc-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={tr('mach.sheet')}>
        <h3>{tr('mach.sheet')}</h3>
        <Field label={tr('mach.fuelName')}><input autoFocus value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Power 99" /></Field>
        <div className="ac-pair">
          <Field label={tr('mach.baseType')}><select value={f.base_type} onChange={(e) => set({ base_type: e.target.value, unit: UNIT_FOR[e.target.value], tank_id: '', newTank: false })}>{BASE_TYPES.map((b) => <option key={b}>{b}</option>)}</select></Field>
          <Field label={tr('mach.unit')}><select value={f.unit} onChange={(e) => set({ unit: e.target.value })}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></Field></div>
        <Field label={tr('mach.rate')}><input inputMode="decimal" value={f.rate} onChange={(e) => set({ rate: e.target.value.replace(/[^\d.]/g, '') })} /></Field>
        {need && <Field label={tr('mach.tank')}><select value={f.newTank ? '__new' : f.tank_id || (tanks[0] && tanks[0].id) || ''} onChange={(e) => (e.target.value === '__new' ? set({ newTank: true }) : set({ newTank: false, tank_id: e.target.value }))}>
          {tanks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}<option value="__new">{tr('mach.newTank')}</option></select></Field>}
        {need && f.newTank && <div className="ac-pair"><Field label={tr('mach.tankName')}><input value={f.tankName} onChange={(e) => set({ tankName: e.target.value })} /></Field>
          <Field label={tr('mach.capacity')}><input inputMode="decimal" value={f.capacity} onChange={(e) => set({ capacity: e.target.value.replace(/[^\d.]/g, '') })} /></Field></div>}
        <div className="ac-row"><button type="button" className="ac-btn ghost" onClick={onClose}>{tr('mach.cancel')}</button><button type="button" className="ac-btn primary" disabled={!ok || busy} onClick={save}>{tr('mach.saveFuel')}</button></div>
      </div>
    </div>
  );
}
