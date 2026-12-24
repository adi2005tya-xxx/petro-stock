import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { NOZZLES, TANKS, FUELS, ROLE_LABEL, BIG_JUMP_LITRES as BIG_DEFAULT } from '../config.js';
import { useSettings } from '../settings.js';
import { Icon } from '../components.jsx';
import { FieldMsg, toast } from '../ui.jsx';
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
  const [edit, setEdit] = useState(false);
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
        <span className="row" style={{ gap: 8 }}>{shift.prices_confirmed && !edit && <span className="badge ok">✓</span>}
          <button type="button" className="pencil" data-testid="change-prices" aria-label={tr('price.edit')} title={tr('price.edit')} onClick={() => setEdit(!edit)}>{edit ? '✕' : '✎'}</button></span></div>
      <div className="pricegrid">{FUELS.map((f) => (
        <div key={f} className="ratecard"><Fuel f={f} />
          {edit ? <input type="number" inputMode="decimal" step="0.01" aria-label={f} value={r[f]} onChange={(e) => setR({ ...r, [f]: e.target.value })} /> : <b>{fmtR(shift.rates[f])}<small> /litre</small></b>}</div>))}</div>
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
  useEffect(() => { api('dipchart').then((d) => setCharts(d.charts)).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(() => { if (!document.activeElement || document.activeElement === document.body) refs.current[0]?.focus(); }, 250); return () => clearTimeout(t); }, []);       // the keyboard opens on the first dip
  const next = (i) => { if (i < TANKS.length - 1) refs.current[i + 1]?.focus(); else { refs.current[i]?.blur(); onAdvance?.(); } };     // → on the keyboard: next dip, then next step
  return <div className="dipgrid">{TANKS.map((t, i) => <DipCard key={t.id} tank={t} data={data} act={act} onLocal={onLocal} index={i} total={TANKS.length} inputRef={(el) => (refs.current[i] = el)} onAdvance={next}
    chart={(charts[t.id] || []).length >= 2 ? charts[t.id] : DEFAULT_DIP_CHART} />)}</div>;
}

/* ---------- 3. Meter readings: see MeterReadings.jsx ---------- */
export { MeterStep } from './MeterReadings.jsx';

/* every machine as [nozzles on side A] machine name [nozzles on side B], a fuel-coloured short code above each dropdown (used for this shift and for the next shift's people) */
export function CrewGrid({ sp, value, onPick, control, unused }) {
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
            {unused && unused(Number(z.key)) ? <span className="badge crewoff">{tr('unused.tag')}</span> : control ? control(z) : (() => { const w = sp.find((x) => String(x.id) === String(value(Number(z.key)))); return <button type="button" id={'crew-' + z.key} className={'crewpick' + (w ? ' set' : '')} aria-label={z.label + ': ' + (w ? w.name : tr('crew.choose'))} onClick={() => setPf(z)}>{w ? w.name : tr('crew.choose')}</button>; })()}</div>);
        return (
          <div key={mc.no} className="card crewgrid2">
            <div className="crewhead">{mc.name}</div>
            <div className="crewcols"><div className="crewface">{L.map(cell)}</div><div className="crewface">{R.map(cell)}</div></div>
          </div>);
      })}
      {pf && <PickerSheet title={pf.label} items={[...sp.map((w) => ({ id: w.id, name: w.name, sub: w.role === 'manager' ? tr('rem.a.manager') : undefined })), { id: '', name: tr('crew.none') }]} onPick={(w) => onPick(Number(pf.key), String(w.id))} onClose={() => setPf(null)} />}
  </>;
}

/* ---------- 4. Salesperson per nozzle: the machines drawn from above, a list to choose who is on each nozzle ---------- */
export function CrewStep({ data, act, workers, goWorkers }) {
  const sp = workers.filter((w) => w.active && w.role !== 'other');
  const m = (id) => data.meters.find((x) => x.nozzle_id === id) || {};
  const live = NOZZLES.filter((n) => !m(n.id).not_in_use);
  const done = live.filter((n) => m(n.id).worker_id).length;
  const choose = (id, wid) => act({ action: 'meter', nozzle_id: id, worker_id: wid || null });
  const same = async () => { for (const n of live) { const w = data.prev_crew && data.prev_crew[n.id]; await act({ action: 'meter', nozzle_id: n.id, worker_id: w && sp.some((x) => String(x.id) === String(w)) ? w : null }); } };
  if (!sp.length) return <div className="card"><h3>{tr('crew.title')}</h3><button className="big" onClick={goWorkers}>{tr('crew.first')}</button></div>;
  return (
    <>
      <div className="na-top"><span className="muted na-prog">{tr('na.progress', { a: done, t: live.length })}</span><button type="button" className="na-pill" onClick={same}>{tr('na.same')}</button></div>
      <CrewGrid sp={sp} value={(id) => m(id).worker_id || ''} onPick={choose} unused={(id) => !!m(id).not_in_use} />
    </>
  );
}

/* ---------- 5. Debt confirmation ---------- */
const time = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
export function DebtStep({ data, act, role, reload }) {
  const [add, setAdd] = useState(false);
  const [edit, setEdit] = useState(null);                 // {id, amount, fuel, note, kind}
  const [msg, setMsg] = useState('');
  const addRef = useRef();
  useEffect(() => { if (add) setTimeout(() => addRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80); }, [add]);
  const entries = data.entries.filter((e) => !(e.kind === 'payment' && e.by_role === 'owner')), open = entries.filter((e) => !e.confirmed);
  const onDuty = new Set(data.meters.map((m) => String(m.worker || '').trim().toLowerCase()).filter(Boolean));
  const offDuty = (e) => e.by_role === 'sales' && onDuty.size > 0 && !!e.by_name && !onDuty.has(String(e.by_name).trim().toLowerCase());       // added by a salesperson who is not on this shift
  const offCount = entries.filter(offDuty).length;      // the owner's cash intake does not show to the manager
  const conf = entries.filter((e) => e.confirmed && e.kind === 'debt');
  const tot = (f) => conf.filter((e) => e.fuel === f).reduce((s, e) => s + e.amount, 0);
  async function voidIt(e) { const reason = window.prompt(`Delete this ${e.kind} of ${fmtR(e.amount)} for ${e.name}? Reason:`); if (!reason) return;
    try { await api('ledger', { method: 'PATCH', body: { id: e.id, reason } }); reload(); } catch (x) { alert(x.message); } }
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
          <div key={e.id} className={'entryrow2' + (e.confirmed ? ' done' : '') + (offDuty(e) ? ' offduty' : '')} data-offduty={offDuty(e) ? '1' : undefined}>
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
      {add && <div ref={addRef} className="scrollhere"><AddDebt role={role} onSaved={() => { reload(); setAdd(false); }} /></div>}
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
