import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { NOZZLES, TANKS, FUELS, BIG_JUMP_LITRES } from '../config.js';
import { Icon } from '../components.jsx';
import { fmtL, fmtR, num } from './fmt.js';
import { describeDip } from './dip.js';
import { resolveMeter } from './resolve.js';
import { DEFAULT_DIP_CHART } from '../../shared/dipchart.js';
import Scanner from '../pages/Scanner.jsx';
import AddDebt from '../pages/AddDebt.jsx';

const Fuel = ({ f }) => <span className={'fuel ' + f}>{f}</span>;

/* ---------- 1. Prices ---------- */
export function PriceStep({ data, act }) {
  const { shift } = data;
  const [edit, setEdit] = useState(false);
  const [r, setR] = useState({ Petrol: String(shift.rates.Petrol), Diesel: String(shift.rates.Diesel) });
  useEffect(() => setR({ Petrol: String(shift.rates.Petrol), Diesel: String(shift.rates.Diesel) }), [shift.rates.Petrol, shift.rates.Diesel]);
  const save = async () => { const d = await act({ action: 'prices', rates: { Petrol: num(r.Petrol), Diesel: num(r.Diesel) } }); if (d) setEdit(false); };
  return (
    <div className="card">
      <h3>Prices for this shift</h3>
      <p className="muted" style={{ margin: 0 }}>{shift.prices_confirmed ? 'Prices are confirmed.' : 'Check the rates. Has the price changed since last shift?'}</p>
      {FUELS.map((f) => (
        <div key={f} className={'ratecard ' + f}><Fuel f={f} />
          {edit ? <input type="number" inputMode="decimal" step="0.01" value={r[f]} onChange={(e) => setR({ ...r, [f]: e.target.value })} /> : <b>{fmtR(shift.rates[f])}<small> /litre</small></b>}</div>))}
      {shift.price_changed && !edit && <span className="badge warn">Price changed this shift</span>}
      {!edit ? (<div className="row">
        {!shift.prices_confirmed && <button className="primary big" onClick={() => act({ action: 'prices', rates: shift.rates })}>✓ No change</button>}
        <button className="big" onClick={() => setEdit(true)}>{shift.prices_confirmed ? 'Edit prices' : 'Price changed'}</button></div>)
        : (<div className="row"><button onClick={() => setEdit(false)}>Cancel</button><button className="primary big" disabled={!(num(r.Petrol) > 0 && num(r.Diesel) > 0)} onClick={save}>Save new prices</button></div>)}
    </div>
  );
}

/* ---------- 2. Dip: just the dip, and the stock it means ---------- */
function DipCard({ tank, data, act, chart }) {
  const d = data.dips.find((x) => x.tank === tank.id) || {};
  const [dip, setDip] = useState(d.dip != null ? String(d.dip) : '');
  useEffect(() => { setDip(d.dip != null ? String(d.dip) : ''); }, [d.dip]);
  const info = dip !== '' ? describeDip(chart, dip) : null;
  const stock = info && !info.error ? info.litres : d.litres;
  const save = () => { if (dip !== '' && info && !info.error) act({ action: 'dip', tank: tank.id, dip: Number(dip), litres: info.litres, source: 'chart' }); };
  return (
    <div className={'card tankcard ' + tank.fuel}>
      <div className="step"><h3>{tank.label}</h3><Fuel f={tank.fuel} /></div>
      <input className="bigin" type="text" inputMode="decimal" placeholder="Dip in cm.mm, e.g. 150.7" value={dip} onChange={(e) => setDip(e.target.value)} onBlur={save} />
      {info && info.error && <div className="calcline bad">{info.error}</div>}
      <div className="stockbox"><small>Stock</small><b>{stock != null ? fmtL(stock) : '—'}<span> litres</span></b></div>
    </div>
  );
}

export function DipStep({ data, act }) {
  const [charts, setCharts] = useState({});
  useEffect(() => { api('dipchart').then((d) => setCharts(d.charts)).catch(() => {}); }, []);
  return <>{TANKS.map((t) => <DipCard key={t.id} tank={t} data={data} act={act} chart={(charts[t.id] || []).length >= 2 ? charts[t.id] : DEFAULT_DIP_CHART} />)}</>;
}

/* ---------- 3. Meter readings ---------- */
const LABELS = 'nozzle-labels-v1';
const getLabels = () => { try { return JSON.parse(localStorage.getItem(LABELS)) || {}; } catch { return {}; } };
const setLabel = (label, id) => { try { localStorage.setItem(LABELS, JSON.stringify({ ...getLabels(), [label]: id })); } catch { /* ignore */ } };

function NozzleCard({ n, m, rate, prevLitres, act, onScan, onScanOpening, acked, setAck }) {
  const [cl, setCl] = useState(m.closing ?? '');
  const [op, setOp] = useState(m.opening ?? '');
  const [openEdit, setOpenEdit] = useState(false);
  useEffect(() => { setCl(m.closing ?? ''); setOp(m.opening ?? ''); }, [m.closing, m.opening]);
  const closing = num(cl), litres = closing != null && m.opening != null ? Math.round((closing - m.opening) * 1000) / 1000 : null;
  const lower = litres !== null && litres < 0;
  const unusual = litres !== null && litres >= 0 && (litres > BIG_JUMP_LITRES || (prevLitres != null && prevLitres > 0 && litres > prevLitres * 3 + 200));
  const saveClosing = () => { if (closing !== m.closing && (closing !== null || m.closing != null)) act({ action: 'meter', nozzle_id: n.id, closing, source: 'manual' }); };
  return (
    <div className={'card nozzlecard ' + n.fuel}>
      <div className="step"><h3>{n.label}</h3><Fuel f={n.fuel} /></div>
      <div className="kv"><span>Opening {m.opening_source === 'assumed' && <span className="badge warn">assumed</span>}</span>
        {m.opening == null || openEdit
          ? <span className="inl"><input type="number" inputMode="decimal" placeholder="opening reading" value={op} onChange={(e) => setOp(e.target.value)} />
            <button disabled={num(op) === null} onClick={async () => { await act({ action: 'meter', nozzle_id: n.id, opening: num(op) }); setOpenEdit(false); }}>Save</button></span>
          : <b>{fmtL(m.opening)} <button className="mini" aria-label="Edit opening" onClick={() => setOpenEdit(true)}>✎</button> <button className="mini" aria-label="Scan opening" onClick={onScanOpening}>📷</button></b>}</div>
      <div className="row">
        <input className="bigin" type="number" inputMode="decimal" step="0.001" placeholder="Closing reading" value={cl} onChange={(e) => { setCl(e.target.value); setAck(false); }} onBlur={saveClosing} />
        <button className="scanbtn" aria-label={'Scan ' + n.label} onClick={onScan}><Icon name="camera" size={22} /></button>
      </div>
      {litres !== null && (
        <div className={'calcline' + (lower ? ' bad' : '')}>{lower ? `Closing is lower than opening (${fmtL(m.opening)})`
          : <>{fmtL(closing)} − {fmtL(m.opening)} = <b>{fmtL(litres)} L</b> × {fmtR(rate)} = <b>{fmtR(Math.round(litres * rate * 100) / 100)}</b></>}</div>)}
      {unusual && !acked && <div className="warnbox">That is a lot of fuel ({fmtL(litres)} L{prevLitres ? `, last shift ${fmtL(prevLitres)} L` : ''}). Check the digits. <button onClick={() => setAck(true)}>Yes, it is correct</button></div>}
      {unusual && acked && <small className="pos">✓ Confirmed as correct</small>}
    </div>
  );
}

export function MeterStep({ data, act, onReady }) {
  const [scan, setScan] = useState(null);          // {nozzle: id | 'any', kind?: 'opening'}
  const [pick, setPick] = useState(null);          // {reading, label}: scanned but the meter is unclear
  const [acks, setAcks] = useState({});
  const rates = data.shift.rates;
  const m = (id) => data.meters.find((x) => x.nozzle_id === id) || {};
  const doneCount = NOZZLES.filter((n) => m(n.id).closing != null).length;

  const unusual = (id) => { const x = m(id); if (x.closing == null || x.opening == null) return false; const l = x.closing - x.opening; const p = data.prev_litres?.[id];
    return l >= 0 && (l > BIG_JUMP_LITRES || (p != null && p > 0 && l > p * 3 + 200)); };
  useEffect(() => { onReady(NOZZLES.every((n) => { const x = m(n.id); return x.opening != null && x.closing != null && x.closing >= x.opening && (!unusual(n.id) || acks[n.id]); })); });

  const saveClosing = (id, reading, label) => { setAcks((a) => ({ ...a, [id]: false })); if (label) setLabel(label, id); return act({ action: 'meter', nozzle_id: id, closing: Number(reading), source: 'scan' }); };
  const applyOpening = (id, reading, label) => { act({ action: 'meter', nozzle_id: id, opening: Number(reading), opening_source: 'scan' }); if (label) setLabel(label, id); setScan(null); };

  // One scan session reads meter after meter and puts each reading on the right meter.
  async function onScanResult({ reading, label }) {
    if (scan.kind === 'opening') { applyOpening(scan.nozzle, reading, label); return { done: true }; }
    if (scan.nozzle !== 'any') { await saveClosing(scan.nozzle, reading, label); setScan(null); return { done: true }; }
    const id = resolveMeter({ meters: data.meters, reading, label, labels: getLabels(), maxJump: BIG_JUMP_LITRES });
    if (!id) { setScan(null); setPick({ reading, label }); return { done: true }; }
    const n = NOZZLES.find((x) => x.id === id);
    const d = await saveClosing(id, reading, label);
    const left = NOZZLES.filter((x) => !(d ? d.meters : data.meters).find((y) => y.nozzle_id === x.id && y.closing != null));
    return left.length ? { message: `✓ ${n.label}: ${fmtL(Number(reading))} saved. Now scan the ${left[0].label}.` } : { message: `✓ ${n.label}: ${fmtL(Number(reading))} saved. All meters done.`, done: true };
  }
  const validate = (id) => (reading) => { const o = m(id).opening; return o != null && Number(reading) < o ? `lower than the opening (${fmtL(o)})` : null; };

  return (
    <>
      <div className="card scancard">
        <button className="primary big" onClick={() => setScan({ nozzle: 'any' })}><Icon name="camera" size={20} /> {doneCount === 0 ? 'Scan the meters' : doneCount < NOZZLES.length ? 'Scan the remaining meters' : 'Scan again'}</button>
        <div className="chipsrow">{NOZZLES.map((n) => <span key={n.id} className={'scanchip ' + n.fuel + (m(n.id).closing != null ? ' ok' : '')}>{m(n.id).closing != null ? '✓' : '○'} {n.label}{m(n.id).closing != null ? ': ' + fmtL(m(n.id).closing) : ''}</span>)}</div>
        <small className="muted">Point the camera at each meter, one after the other. The app finds which meter it is from the last closing readings and saves it.</small>
      </div>
      {data.meters.some((x) => x.opening_source === 'assumed') && <div className="warnbox">First shift: the opening readings are <b>assumed</b>. Replace each with the real reading: tap 📷 (scan) or ✎ (type) next to “Opening”. From the next shift they fill in by themselves from the last closing.</div>}
      {NOZZLES.map((n) => <NozzleCard key={n.id} n={n} m={m(n.id)} rate={rates[n.fuel]} prevLitres={data.prev_litres?.[n.id]} act={act}
        onScan={() => setScan({ nozzle: n.id })} onScanOpening={() => setScan({ nozzle: n.id, kind: 'opening' })} acked={!!acks[n.id]} setAck={(v) => setAcks({ ...acks, [n.id]: v })} />)}
      {scan && <Scanner multi={scan.nozzle === 'any'} title={scan.nozzle === 'any' ? 'Scan the meters' : (scan.kind === 'opening' ? 'Scan the OPENING of ' : 'Scan the closing of ') + NOZZLES.find((n) => n.id === scan.nozzle).label}
        validate={scan.nozzle === 'any' || scan.kind === 'opening' ? null : validate(scan.nozzle)} onResult={onScanResult} onClose={() => setScan(null)} />}
      {pick && (
        <div className="modal"><div className="modalcard"><h3>Which meter is this?</h3>
          <p className="muted" style={{ margin: 0 }}>Read <b>{pick.reading}</b>{pick.label ? ` (tag ${pick.label})` : ''}. It did not match a last closing reading, so please choose. The app will remember the tag.</p>
          <div className="row" style={{ flexWrap: 'wrap' }}>{NOZZLES.map((n) => <button key={n.id} style={{ flex: '1 1 40%' }} onClick={async () => { await saveClosing(n.id, pick.reading, pick.label); setPick(null); }}>{n.label}<br /><small>{n.fuel}</small></button>)}</div>
          <button onClick={() => setPick(null)}>Cancel</button></div></div>)}
    </>
  );
}

/* ---------- 4. Salesperson per nozzle ---------- */
export function CrewStep({ data, act, workers, addWorker }) {
  const [nw, setNw] = useState('');
  const sp = workers.filter((w) => w.active && w.role !== 'other');
  return (
    <div className="card">
      <h3>Who was on each nozzle?</h3>
      {NOZZLES.map((n) => { const m = data.meters.find((x) => x.nozzle_id === n.id) || {};
        return (<div key={n.id} className="kv"><span>{n.label} <Fuel f={n.fuel} /></span>
          <select value={m.worker_id || ''} onChange={(e) => act({ action: 'meter', nozzle_id: n.id, worker_id: e.target.value || null })}>
            <option value="">Choose salesperson</option>{sp.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></div>); })}
      <div className="row"><input placeholder="New salesperson name" value={nw} onChange={(e) => setNw(e.target.value)} />
        <button disabled={nw.trim().length < 2} onClick={async () => { if (await addWorker(nw)) setNw(''); }}>＋ Add</button></div>
    </div>
  );
}

/* ---------- 5. Debt confirmation ---------- */
const time = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
export function DebtStep({ data, act, role, reload }) {
  const [add, setAdd] = useState(false);
  const entries = data.entries, open = entries.filter((e) => !e.confirmed);
  const conf = entries.filter((e) => e.confirmed && e.kind === 'debt');
  const tot = (f) => conf.filter((e) => e.fuel === f).reduce((s, e) => s + e.amount, 0);
  async function voidIt(e) { const reason = window.prompt(`Void this ${e.kind} of ${fmtR(e.amount)} for ${e.name}? Reason:`); if (!reason) return;
    try { await api('ledger', { method: 'PATCH', body: { id: e.id, reason } }); reload(); } catch (x) { alert(x.message); } }
  return (
    <>
      <div className="card">
        <div className="step"><h3>Confirm credit sales</h3>{open.length > 0 && <button className="primary" onClick={() => act({ action: 'confirm', all: true })}>Confirm all ({open.length})</button>}</div>
        {!entries.length && <div className="empty"><b>🧾</b>No credit or payment entries in this shift.</div>}
        {entries.map((e) => (
          <div key={e.id} className={'entryrow' + (e.confirmed ? ' done' : '')}>
            <div><b>{e.name}</b> <span className={'tag ' + e.kind}>{e.kind === 'debt' ? 'Credit' : 'Paid ' + e.method}</span> {e.fuel && <Fuel f={e.fuel} />}
              <small>{e.litres ? fmtL(e.litres) + ' L · ' : ''}{time(e.created_at)} · {e.by_role}{e.note ? ' · “' + e.note + '”' : ''}</small></div>
            <div className="entryact"><b className={e.kind === 'debt' ? 'neg' : 'pos'}>{e.kind === 'debt' ? '' : '−'}{fmtR(e.amount)}</b>
              {e.confirmed ? <button className="mini ok" onClick={() => act({ action: 'unconfirm', entry_id: e.id })}>✓ Confirmed</button>
                : <><button className="primary" onClick={() => act({ action: 'confirm', ids: [e.id] })}>Confirm</button>
                  {role === 'ledger' && <button className="mini" onClick={() => voidIt(e)}>Void</button>}</>}</div>
          </div>))}
        {conf.length > 0 && <div className="kv"><span>Confirmed credit</span><b><span className="fuel Petrol">P</span> {fmtR(tot('Petrol'))} &nbsp; <span className="fuel Diesel">D</span> {fmtR(tot('Diesel'))}</b></div>}
        {open.length > 0 && role !== 'ledger' && <small className="muted">A wrong entry? Ask the ledger manager to void it, or confirm it and fix it from Customers.</small>}
      </div>
      <button className="big" onClick={() => setAdd(!add)}>{add ? 'Close' : '＋ Add a missed entry'}</button>
      {add && <AddDebt role={role} onSaved={reload} />}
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
      <h3>Any other sales?</h3>
      <p className="muted" style={{ margin: 0 }}>Lubricant, oil, etc. If there are none, just tap Next.</p>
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
