import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { NOZZLES, TANKS, FUELS, BIG_JUMP_LITRES } from '../config.js';
import { Icon } from '../components.jsx';
import { fmtL, fmtR, num } from './fmt.js';
import { litresFromDip } from './dip.js';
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

/* ---------- 2. Dip & stock ---------- */
function DipCard({ tank, data, act, chart, openChart }) {
  const d = data.dips.find((x) => x.tank === tank.id) || {};
  const receipts = data.receipts.filter((x) => x.tank === tank.id);
  const [dip, setDip] = useState(d.dip ?? '');
  const [lit, setLit] = useState(d.litres ?? '');
  const [direct, setDirect] = useState(!chart || chart.length < 2);
  const [openEdit, setOpenEdit] = useState(false);
  const [op, setOp] = useState(d.opening_litres ?? '');
  const [rc, setRc] = useState({ litres: '', note: '' });
  const [msg, setMsg] = useState('');
  useEffect(() => { setDip(d.dip ?? ''); setLit(d.litres ?? ''); setOp(d.opening_litres ?? ''); }, [d.dip, d.litres, d.opening_litres]);
  useEffect(() => { if (chart && chart.length >= 2 && d.source !== 'manual') setDirect(false); }, [chart]);

  const fromChart = !direct && chart ? litresFromDip(chart, num(dip)) : null;
  async function saveDip() {
    setMsg('');
    if (direct) { const l = num(lit); if (l === null || l < 0) return setMsg('Enter the litres'); await act({ action: 'dip', tank: tank.id, litres: l, dip: null, source: 'manual' }); }
    else { const dv = num(dip); if (dv === null) return setMsg('Enter the dip'); const l = litresFromDip(chart, dv);
      if (l === null) return setMsg(`This dip is outside the chart (${chart[0][0]} to ${chart[chart.length - 1][0]})`); await act({ action: 'dip', tank: tank.id, dip: dv, litres: l, source: 'chart' }); }
  }
  const have = (d.opening_litres ?? 0) + receipts.reduce((s, x) => s + x.litres, 0);
  return (
    <div className={'card tankcard ' + tank.fuel}>
      <div className="step"><h3>{tank.label}</h3><Fuel f={tank.fuel} /></div>
      <div className="kv"><span>Opening stock {d.opening_source === 'assumed' && <span className="badge warn">assumed</span>}</span>
        {d.opening_litres == null || openEdit
          ? <span className="inl"><input type="number" inputMode="decimal" placeholder="litres" value={op} onChange={(e) => setOp(e.target.value)} />
            <button disabled={num(op) === null} onClick={async () => { await act({ action: 'dip', tank: tank.id, opening_litres: num(op) }); setOpenEdit(false); }}>Save</button></span>
          : <b>{fmtL(d.opening_litres)} L <button className="mini" aria-label="Edit opening stock" onClick={() => setOpenEdit(true)}>✎</button></b>}</div>
      {d.opening_litres == null && <small className="muted">Type the stock you have now. Later shifts fill this in automatically.</small>}
      {d.opening_source === 'assumed' && <small className="muted">Assumed for the first shift. Tap ✎ and type the real stock.</small>}

      <div className="kv"><span>Fuel received</span><b>{fmtL(receipts.reduce((s, x) => s + x.litres, 0))} L</b></div>
      {receipts.map((x) => <div key={x.id} className="kv sub"><span>＋ {fmtL(x.litres)} L {x.note || ''}</span><button className="mini" onClick={() => act({ action: 'del_receipt', receipt_id: x.id })}>✕</button></div>)}
      <div className="row"><input type="number" inputMode="decimal" placeholder="Received litres" value={rc.litres} onChange={(e) => setRc({ ...rc, litres: e.target.value })} />
        <input placeholder="Invoice / note" value={rc.note} onChange={(e) => setRc({ ...rc, note: e.target.value })} />
        <button className="addbtn" disabled={!(num(rc.litres) > 0)} onClick={async () => { await act({ action: 'add_receipt', tank: tank.id, litres: num(rc.litres), note: rc.note }); setRc({ litres: '', note: '' }); }}>Add</button></div>

      <div className="kv"><span>Dip now</span>{d.litres != null && <b>{fmtL(d.litres)} L</b>}</div>
      {direct ? (<>
        <input type="number" inputMode="decimal" placeholder="Litres in the tank now" value={lit} onChange={(e) => setLit(e.target.value)} onBlur={saveDip} />
        {chart && chart.length >= 2 && <button className="ghost" onClick={() => setDirect(false)}>Use the dip chart instead</button>}
        {(!chart || chart.length < 2) && <button className="ghost" onClick={openChart}>No dip chart yet. Add one</button>}
      </>) : (<>
        <input type="number" inputMode="decimal" placeholder="Dip reading (as on your dip stick)" value={dip} onChange={(e) => setDip(e.target.value)} onBlur={saveDip} />
        {fromChart != null && <div className="calcline">= <b>{fmtL(fromChart)} litres</b></div>}
        <button className="ghost" onClick={() => setDirect(true)}>Type litres directly</button>
      </>)}
      {msg && <p className="err">{msg}</p>}
      <small className="muted">Opening + received = {fmtL(have)} L (before sales). The shift report compares this with the dip.</small>
    </div>
  );
}

export function DipStep({ data, act }) {
  const [charts, setCharts] = useState({});
  const [edit, setEdit] = useState(null);       // tank id whose chart is being pasted
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const load = () => api('dipchart').then((d) => setCharts(d.charts)).catch(() => {});
  useEffect(() => { load(); }, []);
  async function saveChart() { setErr(''); try { await api('dipchart', { method: 'POST', body: { tank: edit, text } }); setEdit(null); setText(''); load(); } catch (e) { setErr(e.message); } }
  return (
    <>
      {TANKS.map((t) => <DipCard key={t.id} tank={t} data={data} act={act} chart={charts[t.id]} openChart={() => { setEdit(t.id); setText(''); }} />)}
      {edit && (
        <div className="card"><h3>Dip chart · {TANKS.find((t) => t.id === edit).label}</h3>
          <p className="muted" style={{ margin: 0 }}>Paste the chart: one line per row, <b>dip</b> then <b>litres</b> (spaces, commas or tabs).</p>
          <textarea rows={8} placeholder={'10  1500\n20  3200\n30  5100'} value={text} onChange={(e) => setText(e.target.value)} />
          {err && <p className="err">{err}</p>}
          <div className="row"><button onClick={() => setEdit(null)}>Cancel</button><button className="primary" onClick={saveChart}>Save chart</button></div></div>)}
      {!edit && TANKS.some((t) => (charts[t.id] || []).length >= 2) && <button className="ghost" onClick={() => { setEdit(TANKS[0].id); setText(''); }}>Replace a dip chart</button>}
    </>
  );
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
  const [scan, setScan] = useState(null);          // {nozzle: id | 'any'}
  const [pick, setPick] = useState(null);          // {reading, label}: scanned but nozzle unknown
  const [acks, setAcks] = useState({});
  const rates = data.shift.rates;
  const m = (id) => data.meters.find((x) => x.nozzle_id === id) || {};

  const unusual = (id) => { const x = m(id); if (x.closing == null || x.opening == null) return false; const l = x.closing - x.opening; const p = data.prev_litres?.[id];
    return l >= 0 && (l > BIG_JUMP_LITRES || (p != null && p > 0 && l > p * 3 + 200)); };
  useEffect(() => { onReady(NOZZLES.every((n) => { const x = m(n.id); return x.opening != null && x.closing != null && x.closing >= x.opening && (!unusual(n.id) || acks[n.id]); })); });

  const apply = (id, reading, label) => { act({ action: 'meter', nozzle_id: id, closing: Number(reading), source: 'scan' }); setAcks({ ...acks, [id]: false }); if (label) setLabel(label, id); setScan(null); setPick(null); };
  const applyOpening = (id, reading, label) => { act({ action: 'meter', nozzle_id: id, opening: Number(reading), opening_source: 'scan' }); if (label) setLabel(label, id); setScan(null); };
  function onResult({ reading, label }) {
    const val = Number(reading);
    if (scan.kind === 'opening') return applyOpening(scan.nozzle, reading, label);
    if (scan.nozzle !== 'any') return apply(scan.nozzle, reading, label);
    const byLabel = label ? getLabels()[label] : null;
    if (byLabel) return apply(byLabel, reading, label);
    const near = NOZZLES.filter((n) => { const o = m(n.id).opening; return o != null && val >= o && val - o <= BIG_JUMP_LITRES; });
    if (near.length === 1) return apply(near[0].id, reading, label);
    setScan(null); setPick({ reading, label });
  }
  const validate = (id) => (reading) => { const o = m(id).opening; return o != null && Number(reading) < o ? `lower than the opening (${fmtL(o)})` : null; };

  return (
    <>
      {data.meters.some((x) => x.opening_source === 'assumed') && <div className="warnbox">First shift: the opening readings are <b>assumed</b>. Replace each with the real reading: tap 📷 (scan) or ✎ (type) next to “Opening”. From the next shift they fill in by themselves from the last closing.</div>}
      <button className="primary big" onClick={() => setScan({ nozzle: 'any' })}><Icon name="camera" size={20} /> Scan a meter (petrol or diesel detected automatically)</button>
      {NOZZLES.map((n) => <NozzleCard key={n.id} n={n} m={m(n.id)} rate={rates[n.fuel]} prevLitres={data.prev_litres?.[n.id]} act={act}
        onScan={() => setScan({ nozzle: n.id })} onScanOpening={() => setScan({ nozzle: n.id, kind: 'opening' })} acked={!!acks[n.id]} setAck={(v) => setAcks({ ...acks, [n.id]: v })} />)}
      {scan && <Scanner title={scan.nozzle === 'any' ? 'Scan any meter' : (scan.kind === 'opening' ? 'Scan the OPENING of ' : 'Scan the closing of ') + NOZZLES.find((n) => n.id === scan.nozzle).label}
        validate={scan.nozzle === 'any' || scan.kind === 'opening' ? null : validate(scan.nozzle)} onResult={onResult} onClose={() => setScan(null)} />}
      {pick && (
        <div className="modal"><div className="modalcard"><h3>Which nozzle is this?</h3>
          <p className="muted" style={{ margin: 0 }}>Read <b>{pick.reading}</b>{pick.label ? ` (tag ${pick.label})` : ''}. The app will remember the tag.</p>
          <div className="row" style={{ flexWrap: 'wrap' }}>{NOZZLES.map((n) => <button key={n.id} style={{ flex: '1 1 40%' }} onClick={() => apply(n.id, pick.reading, pick.label)}>{n.label}<br /><small>{n.fuel}</small></button>)}</div>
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
