import { useEffect, useMemo, useRef, useState } from 'react';
import { cached } from '../prefetch.js';
import { api } from '../api.js';
import { NOZZLES, TANKS, FUELS, ROLE_LABEL, BIG_JUMP_LITRES as BIG_DEFAULT } from '../config.js';
import { useSettings } from '../settings.js';
import { Icon } from '../components.jsx';
import { FieldMsg, toast } from '../ui.jsx';
import { SaveTick, stateOf } from '../touch/Motion.jsx';
import { PickerSheet } from '../touch/Pickers.jsx';
import NozzleAssign from './NozzleAssign.jsx';
import { fmtL, fmtR, num } from './fmt.js';
import { describeDip } from './dip.js';
import { resolveMeter } from './resolve.js';
import { DEFAULT_DIP_CHART } from '../../shared/dipchart.js';
import Scanner from '../pages/Scanner.jsx';
import PhotoThumb from './PhotoView.jsx';
import { shrinkJpeg } from './shrink.js';
import AddDebt from '../pages/AddDebt.jsx';
import { Person, shortName } from '../machine/MachineView.jsx';
import { tr } from '../i18n.js';
import { NotInUseSheet, codeOf } from './Testing.jsx';

const Fuel = ({ f }) => <span className={'fuel ' + f}>{f}</span>;

/* ---------- 1. Prices: the bar at the bottom confirms them; the pencil changes them ---------- */
export function PriceStep({ data, act, bind }) {
  const { shift } = data;
  const [edit, setEdit] = useState(false); const [focusF, setFocusF] = useState(null);
  const [r, setR] = useState({ Petrol: String(shift.rates.Petrol), Diesel: String(shift.rates.Diesel) });
  useEffect(() => setR({ Petrol: String(shift.rates.Petrol), Diesel: String(shift.rates.Diesel) }), [shift.rates.Petrol, shift.rates.Diesel]);
  const valid = num(r.Petrol) > 0 && num(r.Diesel) > 0;
  // the button at the bottom of the screen calls this: it saves the typed prices when they are being changed, else confirms the ones shown
  useEffect(() => {
    bind?.(async () => {
      if (edit) { if (!valid) return false; const d = await act({ action: 'prices', rates: { Petrol: num(r.Petrol), Diesel: num(r.Diesel) } }); if (d) setEdit(false); return !!d; }
      if (shift.prices_confirmed) return true;
      return !!(await act({ action: 'prices', keep: true }));
    });
  });
  return (
    <div className="card pricecard">
      <div className="step"><h3>{tr('price.title')}</h3>
        <span className="row" style={{ gap: 8 }}>{shift.prices_confirmed && !edit && <span className="badge ok">✓</span>}{edit && <button type="button" className="pencil" aria-label={tr('rem.cancel')} onClick={() => setEdit(false)}>✕</button>}</span></div>
      <div className="pricegrid">{FUELS.map((f) => (
        <div key={f} className="ratecard tapme" onClick={() => { if (!edit) { setFocusF(f); setEdit(true); } }}><Fuel f={f} />
          {edit ? <input type="number" inputMode="decimal" step="0.01" autoFocus={focusF === f} aria-label={f} value={r[f]} onChange={(e) => setR({ ...r, [f]: e.target.value })} /> : <b>{fmtR(shift.rates[f])}<small> /litre</small></b>}</div>))}</div>
      {shift.price_changed && !edit && <FieldMsg kind="idle">{tr('price.changed')}</FieldMsg>}
      {!shift.price_changed && !edit && <FieldMsg kind="ok">{tr('price.same')}</FieldMsg>}
    </div>
  );
}

/* ---------- 2. Dip: just the dip, and the stock it means ---------- */
function DipCard({ tank, data, act, chart, index, total, inputRef, onAdvance, onLocal }) {
  const d = data.dips.find((x) => x.tank === tank.id) || {};
  const [dip, setDip] = useState(d.dip != null ? String(d.dip) : '');
  const box = useRef(null);
  // take the saved value from the server, but never while the box is being typed in: a slow reply for an earlier digit used to replace the newer digits
  useEffect(() => { if (document.activeElement === box.current) return; if (Number(dip) !== d.dip) setDip(d.dip != null ? String(d.dip) : ''); }, [d.dip]);
  const info = dip !== '' ? describeDip(chart, dip) : null;
  const stock = info && !info.error ? info.litres : d.litres;
  // the next button knows as soon as a valid dip is typed (no need to click outside); `saved` says the server has it too
  useEffect(() => { onLocal?.(tank.id, { valid: !!info && !info.error, saved: !!info && !info.error && Number(dip) === d.dip && info.litres === d.litres }); });
  useEffect(() => {                         // saves by itself shortly after a valid dip is typed (no need to tap away)
    if (!info || info.error || (Number(dip) === d.dip && info.litres === d.litres)) return undefined;
    const t = setTimeout(() => act({ action: 'dip', tank: tank.id, dip: Number(dip), litres: info.litres, source: 'chart' }), 250);
    return () => clearTimeout(t);
  }, [dip]);
  return (
    <div className={'card tankcard ' + tank.fuel}>
      <div className="step"><h3>{tank.label}</h3><Fuel f={tank.fuel} /></div>
      <input ref={(el) => { box.current = el; inputRef?.(el); }} autoFocus={index === 0} className={'bigin' + (info && info.error ? ' invalid' : '')} type="text" inputMode="decimal" enterKeyHint={index === total - 1 ? 'done' : 'next'} placeholder="Dip" value={dip} onChange={(e) => setDip(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onAdvance(index); } }} />
      {info && info.error ? <FieldMsg kind="bad">{info.error}</FieldMsg> : dip !== '' ? (Number(dip) === d.dip ? <FieldMsg kind="ok">Saved</FieldMsg> : <FieldMsg kind="idle">Saving…</FieldMsg>) : null}
      <div className="stockbox"><small>Stock</small><b>{stock != null ? fmtL(stock) : '—'}<span> litres</span></b></div>
    </div>
  );
}

export function DipStep({ data, act, onAdvance, onReady }) {
  const [charts, setCharts] = useState({});
  const [loc, setLoc] = useState({});
  const onLocal = (id, v) => setLoc((p) => (p[id] && p[id].valid === v.valid && p[id].saved === v.saved ? p : { ...p, [id]: v }));
  const opened = data.dips.every((x) => x.opening_litres != null);
  useEffect(() => { onReady?.({ ready: opened && TANKS.every((t) => loc[t.id]?.valid), saved: opened && TANKS.every((t) => loc[t.id]?.saved) }); });
  const refs = useRef([]);
  useEffect(() => { cached('dipchart').then((d) => setCharts(d.charts)).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(() => { if (!document.activeElement || document.activeElement === document.body) refs.current[0]?.focus(); }, 250); return () => clearTimeout(t); }, []);       // the keyboard opens on the first dip
  const next = (i) => { if (i < TANKS.length - 1) refs.current[i + 1]?.focus(); else { refs.current[i]?.blur(); onAdvance?.(); } };     // → on the keyboard: next dip, then next step
  return <div className="dipgrid">{TANKS.map((t, i) => <DipCard key={t.id} tank={t} data={data} act={act} onLocal={onLocal} index={i} total={TANKS.length} inputRef={(el) => (refs.current[i] = el)} onAdvance={next}
    chart={(charts[t.id] || []).length >= 2 ? charts[t.id] : DEFAULT_DIP_CHART} />)}</div>;
}

/* ---------- 3. Meter readings ---------- */
const LABELS = 'nozzle-labels-v1';
const getLabels = () => { try { return JSON.parse(localStorage.getItem(LABELS)) || {}; } catch { return {}; } };
const setLabel = (label, id) => { try { localStorage.setItem(LABELS, JSON.stringify({ ...getLabels(), [label]: id })); } catch { /* ignore */ } };

function MeterRow({ n, m, rate, prevLitres, act, acked, setAck, index, total, inputRef, onEnter, onLocal, shiftId }) {
  const BIG_JUMP_LITRES = useSettings().calc.big_jump;
  const [cl, setCl] = useState(m.closing ?? '');
  const mbox = useRef(null);
  const [typing, setTyping] = useState(false);
  useEffect(() => { if (document.activeElement === mbox.current) return; setCl(m.closing ?? ''); }, [m.closing]);       // not while typing: an older saved value must not replace newer digits
  const closing = num(cl);
  const lower = closing != null && m.opening != null && closing < m.opening;                 // below the opening reading: refused, unless the meter was reset
  const reset = !!m.reset_reason && lower;
  const litres = closing != null && m.opening != null ? (reset ? Math.round(closing * 1000) / 1000 : lower ? null : Math.round((closing - m.opening) * 1000) / 1000) : null;
  const unusual = litres !== null && litres >= 0 && !reset && (litres > BIG_JUMP_LITRES || (prevLitres != null && prevLitres > 0 && litres > prevLitres * 3 + 200));
  const canSave = closing === null || !lower || !!m.reset_reason;
  const [st, setSt] = useState('idle');                       // what the server (or the phone's queue) said about this reading
  const save = async () => { if (!(canSave && closing !== m.closing && (closing !== null || m.closing != null))) return; setSt('saving'); const d = await act({ action: 'meter', nozzle_id: n.id, closing, source: 'manual' }); setSt(stateOf(d)); };
  useEffect(() => { const f = () => setSt((x) => (x === 'offline' ? 'saved' : x)); window.addEventListener('cq-flushed', f); return () => window.removeEventListener('cq-flushed', f); }, []);
  const tick = lower || closing === null ? 'idle' : st === 'failed' || st === 'offline' ? st : closing === m.closing ? (st === 'saved' ? 'saved' : 'idle') : 'saving';
  const flushRef = useRef(null); flushRef.current = () => { if (canSave && closing !== null && closing !== m.closing) act({ action: 'meter', nozzle_id: n.id, closing, source: 'manual' }); };
  useEffect(() => () => flushRef.current && flushRef.current(), []);                  // leaving the step saves a reading that is still waiting
  useEffect(() => { onLocal?.(n.id, closing); }, [cl]);                                                      // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (closing === null || closing === m.closing || !canSave) return undefined; const t = setTimeout(save, 450); return () => clearTimeout(t); }, [cl]);      // saves by itself shortly after typing: no need to click outside   // eslint-disable-line react-hooks/exhaustive-deps
  async function markReset() {
    const reason = window.prompt(`${n.label}: why is the closing reading lower than the opening one? (meter reset or rolled over; kept in the history)`); if (!reason || reason.trim().length < 3) return;
    await act({ action: 'meter', nozzle_id: n.id, closing, rollover: true, reason: reason.trim(), source: 'manual' });
  }
  return (
    <div className={'mrow ' + n.fuel}>
      <div className="mrow-top"><span className={'fdot ' + n.fuel + (typing ? ' typing' : '')} /><b className="mname1">{n.label}</b>
        <input ref={(el) => { mbox.current = el; inputRef?.(el); }} onFocus={() => setTyping(true)} className={'mval' + (lower && !m.reset_reason ? ' invalid' : '')} type="number" inputMode="decimal" step="0.001" enterKeyHint={index === total - 1 ? 'done' : 'next'} placeholder="Closing" value={cl}
          onChange={(e) => { setCl(e.target.value); setAck(false); }} onBlur={() => { setTyping(false); save(); }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Go' || e.key === 'Next' || e.key === 'Done' || e.keyCode === 13) { e.preventDefault(); e.currentTarget.blur(); onEnter(index); } }} />
        <PhotoThumb shiftId={shiftId} nozzleId={n.id} has={!!m.has_photo} label={n.label} /></div>
      <div className="mrow-sub"><span>Opening {fmtL(m.opening)}{m.opening_source === 'assumed' && <span className="badge warn" style={{ marginLeft: 6 }}>assumed</span>}{m.closing != null && <span className="srctag" style={{ marginLeft: 6 }} title={m.source === 'scan' ? 'Read from the camera' : 'Typed by hand'}>{m.source === 'scan' ? 'scanned' : 'typed'}</span>}</span>
        {litres !== null && <span><b>{fmtL(litres)} L</b> × {fmtR(rate)} = <b>{fmtR(Math.round(litres * rate * 100) / 100)}</b></span>}</div>
      <SaveTick state={tick} onRetry={save} />
      {lower && !m.reset_reason && <div className="lowmsg" role="alert" data-testid={'low-' + n.id}><span>Closing reading cannot be less than opening ({fmtL(m.opening)}). If the meter was reset, tap “Meter reset / rolled over”.</span><button type="button" data-testid={'reset-' + n.id} onClick={markReset}>Meter reset / rolled over</button></div>}
      {m.reset_reason && lower && <div className="warnbox">Meter reset: {m.reset_reason}{m.reset_by ? ` (${m.reset_by})` : ''}. It counts again from zero.</div>}
      {unusual && !acked && <div className="warnbox">{fmtL(litres)} L is high{prevLitres ? ` (last shift ${fmtL(prevLitres)} L)` : ''}. <button onClick={() => setAck(true)}>It is correct</button></div>}
    </div>
  );
}

export function MeterStep({ data, act, onReady, onAdvance }) {
  const BIG_JUMP_LITRES = useSettings().calc.big_jump;
  const [scanning, setScanning] = useState(() => NOZZLES.every((n) => ((data.meters.find((x) => x.nozzle_id === n.id) || {}).closing ?? null) === null));     // opens by itself while no reading is in
  const refs = useRef([]);
  const nextRow = (i) => { const nx = NOZZLES.findIndex((n, k) => k > i && refs.current[k] && !(data.meters.find((x) => x.nozzle_id === n.id) || {}).not_in_use); if (nx >= 0) refs.current[nx].focus(); else onAdvance?.(); };     // → on the keyboard: next meter, then next step
  const [unusedFor, setUnusedFor] = useState(null);       // the nozzle being marked "Not in use this shift"
  const [pick, setPick] = useState(null);          // {reading, label}: scanned but the meter is unclear
  const [acks, setAcks] = useState({});
  const rates = data.shift.rates;
  const m = (id) => data.meters.find((x) => x.nozzle_id === id) || {};
  const doneCount = NOZZLES.filter((n) => m(n.id).closing != null).length;

  const [loc, setLoc] = useState({});           // what is typed in each closing box right now (before it is saved)
  const onLocal = (id, v) => setLoc((p) => (p[id] === v ? p : { ...p, [id]: v }));
  const closingOf = (id) => (loc[id] !== undefined ? loc[id] : m(id).closing);
  const unusual = (id) => { const x = m(id), c = closingOf(id); if (c == null || x.opening == null) return false; const l = c - x.opening; const p = data.prev_litres?.[id];
    return l >= 0 && (l > BIG_JUMP_LITRES || (p != null && p > 0 && l > p * 3 + 200)); };
  useEffect(() => {
    const ready = NOZZLES.every((n) => { const x = m(n.id), c = closingOf(n.id); return x.opening != null && c != null && (c >= x.opening || (!!x.reset_reason && (loc[n.id] === undefined || loc[n.id] === x.closing))) && (!unusual(n.id) || acks[n.id]); });
    const saved = NOZZLES.every((n) => loc[n.id] === undefined || loc[n.id] === m(n.id).closing || (loc[n.id] === null && m(n.id).closing == null));
    onReady({ ready, saved });
  });

  const [scanned, setScanned] = useState(() => new Set()); const scannedRef = useRef(scanned);       // meters read in this scan: ticked at once, saved in the background
  // one short tag per meter, grouped by machine; it lights up with a tick when that meter's reading is in
  const chips = [...new Set(NOZZLES.map((n) => n.machine))].map((no) => { const list = NOZZLES.filter((n) => n.machine === no && !m(n.id).not_in_use); return { key: no, name: NOZZLES.length > 2 && (list[0] || {}).machine_name, items: list.map((n) => ({ id: n.id, code: codeOf(n), done: m(n.id).closing != null || scanned.has(n.id) })) }; }).filter((g) => g.items.length);
  const saveClosing = async (id, reading, label, image) => {
    setAcks((a) => ({ ...a, [id]: false })); if (label) setLabel(label, id);
    let photo; try { photo = image ? await shrinkJpeg(image) : undefined; } catch { photo = undefined; }                  // the picture is kept with the reading (a small copy)
    return act({ action: 'meter', nozzle_id: id, closing: Number(reading), source: 'scan', ...(photo ? { photo } : {}) });
  };

  // One scan session reads meter after meter and puts each reading on the right meter (matched against the previous readings).
  async function onScanResult({ reading, label, image }) {
    const id = resolveMeter({ meters: data.meters, reading, label, labels: getLabels(), maxJump: BIG_JUMP_LITRES, tags: Object.fromEntries(NOZZLES.map((n) => [n.id, n.tag])) });
    if (!id) { setScanning(false); setPick({ reading, label, image }); return { done: true }; }
    const n = NOZZLES.find((x) => x.id === id);
    scannedRef.current = new Set(scannedRef.current).add(id); setScanned(scannedRef.current);
    saveClosing(id, reading, label, image);                  // not waited for: the next meter can be read straight away
    const left = NOZZLES.filter((x) => !m(x.id).not_in_use && !scannedRef.current.has(x.id) && m(x.id).closing == null);
    return left.length ? { message: `✓ ${n.label} ${fmtL(Number(reading))}. Next: ${left[0].label}` } : { message: `✓ ${n.label} ${fmtL(Number(reading))}`, done: true };
  }

  return (
    <>
      <div className="scanhalf">
        {scanning
          ? <Scanner inline multi chips={chips} onResult={onScanResult} onClose={() => setScanning(false)} />
          : <button className="scanstart" onClick={() => setScanning(true)}><Icon name="camera" size={34} /><b>{doneCount === NOZZLES.length ? 'Scan again' : 'Scan meters'}</b></button>}
      </div>
      {[...new Set(NOZZLES.map((x) => x.machine))].map((mno) => (
      <div key={mno} className="card readings">
        <div className="machhead"><span><b>{(NOZZLES.find((x) => x.machine === mno) || {}).machine_name || tr('meter.machineOne')}</b><small>{tr('meter.last')}</small></span><span>{tr('meter.present')}</span></div>
        {NOZZLES.map((n, i) => (n.machine !== mno ? null : m(n.id).not_in_use ? (
          <div key={n.id} className="meterrow unusedrow"><span className="fcode sm grey">{codeOf(n)}</span><b>{n.label}</b><span className="badge">{tr('unused.tag')}</span>
            <button type="button" className="linkbtn" onClick={() => act({ action: 'nozzle_status', nozzle_id: n.id, status: 'in_use' })}>{tr('unused.use')}</button></div>
        ) : <div key={n.id}><MeterRow index={i} total={NOZZLES.length} inputRef={(el) => (refs.current[i] = el)} onEnter={nextRow} n={n} m={m(n.id)} rate={rates[n.fuel]} prevLitres={data.prev_litres?.[n.id]} act={act} onLocal={onLocal} shiftId={data.shift.id} acked={!!acks[n.id]} setAck={(v) => setAcks({ ...acks, [n.id]: v })} /><button type="button" className="linkbtn unusedbtn" onClick={() => setUnusedFor(n)}>{tr('unused.btn')}</button></div>))}
      </div>))}
      {unusedFor && <NotInUseSheet n={unusedFor} act={act} onClose={() => setUnusedFor(null)} />}
      {pick && (
        <div className="modal"><div className="modalcard"><h3>Which meter?</h3>
          <p style={{ margin: 0 }}><b>{pick.reading}</b>{pick.label ? ` (tag ${pick.label})` : ''}</p>
          <div className="row" style={{ flexWrap: 'wrap' }}>{NOZZLES.map((n) => <button key={n.id} style={{ flex: '1 1 40%' }} onClick={async () => { await saveClosing(n.id, pick.reading, pick.label, pick.image); setPick(null); }}>{n.label}</button>)}</div>
          <button onClick={() => setPick(null)}>Cancel</button></div></div>)}
    </>
  );
}

/* every machine as [nozzles on side A] machine name [nozzles on side B], a fuel-coloured short code above each dropdown (used for this shift and for the next shift's people) */
export function CrewGrid({ sp, value, onPick, control, unused, none }) {
  const [pf, setPf] = useState(null);                       // the nozzle whose person is being chosen
  // the nozzles of each machine, in the machine's order; a pump set up without sides is drawn as one side
  const machines = [...new Set(NOZZLES.map((n) => n.machine))].map((no) => {
    const list = NOZZLES.filter((n) => n.machine === no);
    return { no, name: (list[0] && list[0].machine_name) || tr('crew.machine', { n: no }), list };
  });
  const draw = (list) => list.map((n, i) => ({ key: String(n.id), side: n.side || 'A', slot: n.slot ?? i, fuel: n.fuel, label: n.label }));
  // a machine has a face on each side: side A on the left, side B on the right; a one-sided machine is split in two so the screen stays balanced
  const faces = (d) => { const A = d.filter((x) => x.side === 'A'), B = d.filter((x) => x.side === 'B'); if (B.length) return [A, B]; const k = Math.ceil(d.length / 2); return [d.slice(0, k), d.slice(k)]; };
  return <>
      {machines.map((mc) => {
        const dl = draw(mc.list), [L, R] = faces(dl);
        const cell = (z) => (
          <div key={z.key} className="crewcell"><span className={'fcode sm ' + z.fuel} title={z.label}>{shortName(z, dl)}</span>
            {unused && unused(Number(z.key)) ? <span className="badge crewoff">{tr('unused.tag')}</span> : control ? control(z) : (() => { const w = sp.find((x) => String(x.id) === String(value(Number(z.key)))); return <button type="button" id={'crew-' + z.key} className={'crewpick' + (w || (none && none(Number(z.key))) ? ' set' : '')} aria-label={z.label + ': ' + (w ? w.name : tr('crew.choose'))} onClick={() => setPf(z)}>{w ? w.name : none && none(Number(z.key)) ? tr('crew.none') : tr('crew.choose')}</button>; })()}</div>);
        return (
          <div key={mc.no} className="card crewgrid2">
            <div className="crewhead">{mc.name}</div>
            <div className="crewcols"><div className="crewface">{L.map(cell)}</div><div className="crewface">{R.map(cell)}</div></div>
          </div>);
      })}
      {pf && <PickerSheet title={pf.label} items={[...sp.map((w) => ({ id: w.id, name: w.name, sub: w.role === 'manager' ? tr('rem.a.manager') : undefined })), { id: '', name: tr('crew.none') }]} search={false} onPick={(w) => onPick(Number(pf.key), String(w.id))} onClose={() => setPf(null)} />}
  </>;
}

/* ---------- 4. Salesperson per nozzle: the machines drawn from above, a list to choose who is on each nozzle ---------- */
// Who came to this shift: as many boxes as the owner's default for Day / Night, extra workers for this shift only, no one twice. Present = different people chosen.
function CrewAttendance({ data, act, workers }) {
  const c = data.crew; const [pick, setPick] = useState(null);                       // {slot: i} or {extra: true}
  if (!c || c.default == null || !c.slots) return null;
  const list = workers.filter((w) => w.active);
  const nameOf = (id) => (list.find((w) => w.id === id) || workers.find((w) => w.id === id) || {}).name || '…';
  const taken = new Set([...c.slots.filter((x) => x > 0), ...c.extra]);
  const save = (slots, extra, confirmed) => act({ action: 'crew_att', slots, extra, confirmed });
  const setSlot = (i, v) => save(c.slots.map((x, k) => (k === i ? v : x)), c.extra, true);                  // choosing a name yourself counts as checking it
  const items = (mine) => [{ id: '0', name: tr('att.none') }, ...list.filter((w) => !taken.has(w.id) || w.id === mine).map((w) => ({ id: String(w.id), name: w.name }))];
  const need = !c.complete;
  return (
    <div className="card crewatt" data-testid="crew-att">
      <div className="step"><h3>{tr('att.title')}</h3><b className={'attcount' + (c.present < c.default ? ' low' : '')} data-testid="att-count">{tr('att.of', { p: c.present, d: c.default })}{c.extraCount > 0 ? ' ' + tr('att.extra', { n: c.extraCount }) : ''}</b></div>
      {c.prefilled && !c.confirmed && <small className="muted">{tr('att.check')}</small>}
      {c.slots.map((v, i) => (
        <div key={i} className="attrow"><span>{tr('att.worker', { n: i + 1 })}</span>
          <button type="button" className={'crewpick wide' + (v === null ? ' empty' : '')} data-testid={'att-slot-' + i} onClick={() => setPick({ slot: i })}>{v === 0 ? tr('att.none') : v ? nameOf(v) : tr('att.choose')}</button></div>))}
      {c.extra.map((id) => (
        <div key={id} className="attrow extra"><span>{tr('att.extraBox')}</span>
          <button type="button" className="crewpick wide" data-testid={'att-extra-' + id} disabled>{nameOf(id)}</button>
          <button type="button" className="mini" aria-label={tr('att.remove')} data-testid={'att-remove-' + id} onClick={() => save(c.slots, c.extra.filter((x) => x !== id), true)}>✕</button></div>))}
      <div className="attact">
        <button type="button" className="ghost" data-testid="att-add" onClick={() => setPick({ extra: true })}>{tr('att.addWorker')}</button>
        {c.complete && !c.confirmed && <button type="button" className="primary" data-testid="att-confirm" onClick={() => save(c.slots, c.extra, true)}>{tr('att.confirm')} ✓</button>}
        {c.complete && c.confirmed && <span className="badge ok" data-testid="att-confirmed">✓ {tr('att.confirmed')}</span>}
      </div>
      {need && <small className="err" data-testid="att-need">{tr('att.need')}</small>}
      {pick && <PickerSheet title={pick.extra ? tr('att.addWorker') : tr('att.worker', { n: pick.slot + 1 })} items={pick.extra ? items(null).slice(1) : items(c.slots[pick.slot])} onClose={() => setPick(null)}
        onPick={(x) => { if (pick.extra) save(c.slots, [...c.extra, Number(x.id)], true); else setSlot(pick.slot, Number(x.id)); }} />}
    </div>
  );
}

export function CrewStep({ data, act, workers, goWorkers }) {
  const sp = workers.filter((w) => w.active && w.role !== 'other');
  const m = (id) => data.meters.find((x) => x.nozzle_id === id) || {};
  const live = NOZZLES.filter((n) => !m(n.id).not_in_use);
  const done = live.filter((n) => m(n.id).worker_id).length;
  const idle = (x) => x.closing != null && x.closing === x.opening;                 // nothing went through the meter: nobody needed on it
  const choose = (id, wid) => { return act({ action: 'meter', nozzle_id: id, worker_id: wid || null }); };
  const same = async () => { for (const n of live) { const w = data.prev_crew && data.prev_crew[n.id]; await act({ action: 'meter', nozzle_id: n.id, worker_id: w && sp.some((x) => String(x.id) === String(w)) ? w : null }); } };
  if (!sp.length) return <div className="card"><h3>{tr('crew.title')}</h3><button className="big" onClick={goWorkers}>{tr('crew.first')}</button></div>;
  return (
    <>
      <CrewAttendance data={data} act={act} workers={workers} />
      <div className="na-top"><span className="muted na-prog">{tr('na.progress', { a: done, t: live.length })}</span><button type="button" className="na-pill" onClick={same}>{tr('na.same')}</button></div>
      <CrewGrid sp={sp} value={(id) => m(id).worker_id || ''} onPick={choose} unused={(id) => !!m(id).not_in_use} none={(id) => !m(id).worker_id} />
    </>
  );
}

/* ---------- 5. Debt confirmation ---------- */
const time = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
export function DebtStep({ data, act, role, reload }) {
  const [add, setAdd] = useState(false);
  const [edit, setEdit] = useState(null);                 // {id, amount, fuel, note, kind}
  const [msg, setMsg] = useState('');
  const [fresh, setFresh] = useState(null);           // the entry that was just saved: it slides in like a printed slip
  const addRef = useRef();
  useEffect(() => { if (add) setTimeout(() => addRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80); }, [add]);
  const entries = data.entries.filter((e) => !(e.kind === 'payment' && e.by_role === 'owner')), open = entries.filter((e) => !e.confirmed);
  const onDuty = new Set(data.meters.map((m) => String(m.worker || '').trim().toLowerCase()).filter(Boolean));
  const offDuty = (e) => e.by_role === 'sales' && onDuty.size > 0 && !!e.by_name && !onDuty.has(String(e.by_name).trim().toLowerCase());       // added by a salesperson who is not on this shift
  const offCount = entries.filter(offDuty).length;      // the owner's cash intake does not show to the manager
  const conf = entries.filter((e) => e.confirmed && e.kind === 'debt');
  const tot = (f) => conf.filter((e) => e.fuel === f).reduce((s, e) => s + e.amount, 0);
  async function voidIt(e) { const reason = window.prompt(`Delete this ${e.kind} of ${fmtR(e.amount)} for ${e.name}? Reason:`); if (!reason) return;
    try { await api('ledger', { method: 'PATCH', body: { id: e.id, reason } }); reload(); toast(tr('cust.deleted'), 'ok', { ms: 5000, action: { label: tr('rem.undo'), run: async () => { try { await api('ledger', { method: 'PATCH', body: { id: e.id, restore: true } }); reload(); toast(tr('cust.restored')); } catch (z) { toast(z.message, 'bad'); } } } }); } catch (x) { alert(x.message); } }
  async function saveEdit() {
    setMsg('');
    const rate = data.shift.rates[edit.fuel];
    const body = { id: edit.id, edit: edit.kind === 'debt' ? { amount: num(edit.amount), fuel: edit.fuel, litres: rate ? Math.round((num(edit.amount) / rate) * 100) / 100 : null, rate, note: edit.note } : { amount: num(edit.amount), note: edit.note } };
    try { await api('ledger', { method: 'PATCH', body }); setEdit(null); reload(); } catch (x) { setMsg(x.message); }
  }
  return (
    <>
      <div className="card">
        <div className="step"><h3>Credit</h3>{open.length > 0 && <button className="primary" onClick={() => act({ action: 'confirm', all: true })}>Confirm all ({open.length})</button>}</div>
        {offCount > 0 && <div className="warnbox" data-testid="offduty-note">⚠ {offCount} entr{offCount === 1 ? 'y was' : 'ies were'} added by someone who is not on duty this shift. Check {offCount === 1 ? 'it' : 'them'} before confirming.</div>}
        {!entries.length && <div className="empty"><b>🧾</b>No entries</div>}
        {msg && <p className="err">{msg}</p>}
        {entries.map((e) => edit && edit.id === e.id ? (
          <div key={e.id} className="editbox">
            <b>{e.name}</b>
            {e.kind === 'debt' && <div className="seg">{['Petrol', 'Diesel'].map((f) => <button key={f} data-f={f} className={'fuelbtn' + (edit.fuel === f ? ' on' : '')} onClick={() => setEdit({ ...edit, fuel: f })}>{f}</button>)}</div>}
            <input type="number" inputMode="decimal" placeholder="Amount ₹" value={edit.amount} onChange={(x) => setEdit({ ...edit, amount: x.target.value })} />
            <input placeholder="Note" value={edit.note} onChange={(x) => setEdit({ ...edit, note: x.target.value })} />
            <div className="row"><button onClick={() => { setEdit(null); setMsg(''); }}>Cancel</button><button className="primary" disabled={!(num(edit.amount) > 0)} onClick={saveEdit}>Confirm edit</button></div>
          </div>
        ) : (
          <div key={e.id} className={'entryrow2' + (fresh === e.id ? ' slipnew' : '') + (e.confirmed ? ' done' : '') + (offDuty(e) ? ' offduty' : '')} data-offduty={offDuty(e) ? '1' : undefined}>
            <div className="er-top"><b className="er-name">{e.name}</b><b className={'er-amt ' + (e.kind === 'debt' ? 'neg' : 'pos')}>{e.kind === 'debt' ? '' : '− '}{fmtR(e.amount)}</b></div>
            <div className="er-meta"><span className={'tag ' + e.kind}>{e.kind === 'debt' ? 'Credit' : 'Paid ' + e.method}</span>{e.fuel && <Fuel f={e.fuel} />}{e.edited && <span className="tag">edited</span>}{offDuty(e) && <span className="tag warnt">not on duty</span>}
              <small>{e.litres ? fmtL(e.litres) + ' L · ' : ''}{time(e.created_at)} · {e.by_name || ROLE_LABEL[e.by_role] || e.by_role}</small></div>
            {e.note && <small className="er-note">“{e.note}”</small>}
            <div className="er-act">
              {e.kind === 'debt' && <button className="mini" onClick={() => setEdit({ id: e.id, kind: e.kind, amount: String(e.amount), fuel: e.fuel || 'Petrol', note: e.note || '' })}>Edit</button>}
              {e.confirmed ? <button className="mini ok" onClick={() => act({ action: 'unconfirm', entry_id: e.id })}>✓ Confirmed</button>
                : <>{role === 'ledger' && e.kind === 'debt' && <button className="mini" onClick={() => voidIt(e)}>Delete</button>}<button className="primary" onClick={() => act({ action: 'confirm', ids: [e.id] })}>Confirm</button></>}
            </div>
          </div>))}
        {conf.length > 0 && <div className="kv"><span>Confirmed credit</span><b><span className="fuel Petrol">P</span> {fmtR(tot('Petrol'))} &nbsp; <span className="fuel Diesel">D</span> {fmtR(tot('Diesel'))}</b></div>}
      </div>
      <button className="big" onClick={() => setAdd(!add)}>{add ? 'Close' : '＋ Add entry'}</button>
      {add && <div ref={addRef} className="scrollhere"><AddDebt role={role} onSaved={(en) => { setFresh(en && en.id); reload(); setAdd(false); }} /></div>}
    </>
  );
}

/* ---------- 6. Additional sales ---------- */
const QUICK = ['Engine oil', 'Lubricant', '2T oil', 'Coolant', 'Grease'];
export function ExtrasStep({ data, act, workers }) {
  const [f, setF] = useState({ item: '', amount: '', worker_id: '' });
  const sp = workers.filter((w) => w.active && w.role !== 'other');
  const total = data.extras.reduce((s, x) => s + x.amount, 0);
  return (
    <div className="card">
      <h3>Other sales</h3>
      {data.extras.map((x) => <div key={x.id} className="kv"><span>{x.item} <small className="muted">by {x.worker || '—'}</small></span><b>{fmtR(x.amount)} <button className="mini" onClick={() => act({ action: 'del_extra', extra_id: x.id })}>✕</button></b></div>)}
      {data.extras.length > 0 && <div className="kv"><span>Total</span><b>{fmtR(total)}</b></div>}
      <div className="chipsrow">{QUICK.map((q) => <button key={q} className={f.item === q ? 'on' : ''} onClick={() => setF({ ...f, item: q })}>{q}</button>)}</div>
      <input placeholder="Item" value={f.item} onChange={(e) => setF({ ...f, item: e.target.value })} />
      <div className="row"><input type="number" inputMode="decimal" placeholder="Amount ₹" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        <select value={f.worker_id} onChange={(e) => setF({ ...f, worker_id: e.target.value })}><option value="">Sold by…</option>{sp.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></div>
      <button className="primary big" disabled={!f.item.trim() || !(num(f.amount) > 0) || !f.worker_id}
        onClick={async () => { if (await act({ action: 'add_extra', item: f.item, amount: num(f.amount), worker_id: f.worker_id })) setF({ item: '', amount: '', worker_id: '' }); }}>Add sale</button>
    </div>
  );
}

/* ---------- Fuel load: asked only when a tank's stock rose more than the sales explain ---------- */
const LOAD_CHOICES = [3000, 6000, 9000, 12000, 15000, 18000, 21000, 24000];
// A bold tanker, one compartment per 3 kL of the chosen quantity
function Tanker({ litres }) {
  const n = Math.max(1, Math.min(8, Math.ceil(litres / 3000))), w = 150 / n;
  return (
    <svg className="tanker bold" viewBox="0 0 230 70" role="img" aria-label={`${fmtL(litres)} L`}>
      <rect x="4" y="8" width="170" height="38" rx="14" fill="none" stroke="var(--text)" strokeWidth="5" />
      {Array.from({ length: n }, (_, i) => <rect key={i} x={12 + i * w + 2} y="16" width={w - 4} height="22" rx="5" fill="var(--text)" />)}
      <path d="M178 20h26l16 14v12h-42z" fill="var(--text)" /><rect x="196" y="24" width="14" height="9" rx="2" fill="var(--surface)" />
      <circle cx="40" cy="55" r="9" fill="var(--text)" /><circle cx="70" cy="55" r="9" fill="var(--text)" /><circle cx="196" cy="55" r="9" fill="var(--text)" />
    </svg>
  );
}

export function LoadStep({ data, act, suggestions, onNoLoad }) {
  const [qty, setQty] = useState({}); const [busy, setBusy] = useState('');
  const tank = (id) => TANKS.find((t) => t.id === id) || { label: id, fuel: '' };
  const yes = async (t, q) => { setBusy(t.tank); await act({ action: 'add_receipt', tank: t.tank, litres: q, note: 'tanker load' }); setBusy(''); };
  return (
    <>
      <div className="card"><div className="step"><h3>{tr('load.title')}</h3></div></div>
      <div className="dipgrid">
        {suggestions.map((t) => { const q = qty[t.tank] ?? t.suggested; return (
          <div key={t.tank} className="card tankcard" data-testid={'load-' + t.tank}>
            <div className="step"><h3>{t.label}</h3></div>
            <Tanker litres={q} />
            <b>{tr('load.expected')}</b>
            <div className="loadchips">{LOAD_CHOICES.map((v) => <button type="button" key={v} className={q === v ? 'on' : ''} onClick={() => setQty({ ...qty, [t.tank]: v })}>{v / 1000} kL</button>)}</div>
            <input inputMode="numeric" placeholder={tr('load.other')} value={LOAD_CHOICES.includes(q) ? '' : q} onChange={(e) => setQty({ ...qty, [t.tank]: Math.max(0, Math.floor(Number(e.target.value.replace(/\D/g, '')) || 0)) })} />
            <div className="row"><button type="button" onClick={() => onNoLoad(t.tank)}>{tr('load.none')}</button><button type="button" className="primary" disabled={busy === t.tank || !(q > 0)} data-testid={'load-yes-' + t.tank} onClick={() => yes(t, q)}>{busy === t.tank ? tr('load.saving') : tr('load.yes', { l: fmtL(q) })}</button></div>
          </div>); })}
      </div>
      {(data.receipts || []).length > 0 && (
        <div className="card">
          <b>{tr('load.received')}</b>
          {data.receipts.map((r) => <div key={r.id} className="rowbtn" style={{ cursor: 'default' }}><span>{tank(r.tank).label}</span><b>{fmtL(r.litres)} L <button type="button" className="mini" aria-label="Remove this load" onClick={() => act({ action: 'del_receipt', receipt_id: r.id })}>✕</button></b></div>)}
        </div>)}
      {suggestions.length === 0 && <div className="card empty"><b>✓</b>{tr('load.done')}</div>}
    </>
  );
}

/* ---------- Testing: see Testing.jsx ---------- */
export { default as TestingStep } from './Testing.jsx';
