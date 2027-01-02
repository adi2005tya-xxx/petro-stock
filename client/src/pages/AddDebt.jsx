import { useEffect, useRef, useState } from 'react';
import { api, inr, inrShort, queueEntry, flushPending, pendingCount } from '../api.js';
import { useRates } from '../rates.js';
import { debtPrefs } from './debtPrefs.js';
import { useBackStep } from '../nav.js';
import { tr } from '../i18n.js';
import { Avatar, PhotoAvatar } from '../components.jsx';
import { FUEL_CODE } from '../config.js';
import { toast } from '../ui.jsx';
const fuelName = (f) => (FUEL_CODE[f] ? f + ' · ' + FUEL_CODE[f] : f || '');          // Petrol · MS, Diesel · HSD: as the pump writes them
import { Slip } from '../touch/Premium.jsx';

const ls = (k, d = '') => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const r2 = (n) => Math.round(n * 100) / 100;
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'];

// The manager's "what to do now": continue a shift that is being closed, or close the shift that just ended
// Shrinks a camera picture to a small JPEG (max 900 px) so it saves quickly, even on a weak signal
function shrink(file) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { const k = Math.min(1, 900 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.6)); };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('bad image')); };
    img.src = url;
  });
}

function NowManager({ goClose }) {
  const [info, setInfo] = useState(null);
  useEffect(() => { api('shifts').then(setInfo).catch(() => setInfo(false)); }, []);
  if (info === null) return <div className="skel"><i className="card" /></div>;
  const draft = info && info.draft;
  return (
    <div className={'nowcard' + (info === false ? ' done' : '')} data-testid="now-card">
      <p className="nowt">{draft ? `Shift ${draft.shift.shift_no} is being closed` : 'Is the shift over?'}</p>
      <p>{draft ? 'You started closing it. Carry on from where you stopped.' : 'When the shift ends, close it here. For a credit sale, choose the customer below.'}</p>
      <button className="primary big" onClick={goClose}>{draft ? 'Continue closing' : 'Close the shift'}</button>
    </div>
  );
}

export default function AddDebt({ role, onSaved, goAttendance, goClose }) {
  const RATES = useRates();
  const [customers, setCustomers] = useState([]);
  const [loadErr, setLoadErr] = useState('');
  const [q, setQ] = useState('');
  const [cust, setCust] = useState(null);
  const [kind, setKind] = useState('debt');                  // debt | payment
  const [fuel, setFuel] = useState('Diesel');                 // Petrol and rupees unless this customer's last 5 credits were all the same
  const [mode, setMode] = useState('amount');                // amount | litres
  const [val, setVal] = useState('');
  const [note, setNote] = useState('');
  const [shot, setShot] = useState(null);                    // photo 1: the person who took the credit
  const [shot2, setShot2] = useState(null);                  // photo 2: how much he filled
  const [mine, setMine] = useState(null), [showMine, setShowMine] = useState(false);       // a worker's own entries of this and the last shift
  const [method, setMethod] = useState('online');
  const [slips, setSlips] = useState([]);                   // the printed slips of this session, newest first
  const savingRef = useRef(false);                       // a second tap while one save is running does nothing
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [pend, setPend] = useState(pendingCount());
  const timer = useRef();
  const top = useRef();                          // the card: brought into view after picking a customer, so you never scroll up

  const loadMine = () => api('ledger?mine=1').then((d) => setMine(d.entries)).catch(() => {});
  useEffect(() => { loadMine(); }, [slips.length]);                    // everyone sees the recent credits: a worker their own, the manager all of them        // eslint-disable-line react-hooks/exhaustive-deps
  const canPay = true;                                       // sales: online only, ledger: cash or online, stock: no payments
  const kinds = ['debt'];                                    // only the owner records payments (from the customer's page)

  async function load() {
    try { setCustomers((await api('customers')).customers.filter((c) => !c.no_credit)); setLoadErr(''); }
    catch (e) { setLoadErr(e.status ? e.message : 'No internet. You can still pick a recent customer below.'); }
  }
  async function sync() {
    if (!pendingCount()) return;
    const r = await flushPending(); setPend(r.left);
    if (r.sent) { setMsg(`${r.sent} saved offline ${r.sent === 1 ? 'entry was' : 'entries were'} sent.`); let k = r.sent; setSlips((l) => [...l].reverse().map((x) => (k > 0 && x.state === 'waiting' ? (k--, { ...x, state: 'synced' }) : x)).reverse()); load(); }
  }
  useEffect(() => { load(); sync(); window.addEventListener('online', sync); return () => { window.removeEventListener('online', sync); clearInterval(timer.current); }; }, []);

  useEffect(() => {                                       // a slip waiting for the signal turns to 'Synced' as soon as the phone has nothing left to send (whoever sent it)
    if (!slips.some((x) => x.state === 'waiting')) return undefined;
    const t = setInterval(() => { if (!pendingCount()) { setPend(0); setSlips((l) => l.map((x) => (x.state === 'waiting' ? { ...x, state: 'synced' } : x))); load(); } }, 1500);
    return () => clearInterval(t);
  }, [slips]);                                           // eslint-disable-line react-hooks/exhaustive-deps

  const rate = RATES[fuel];
  useBackStep(!!cust, () => { setCust(null); setVal(''); });     // phone Back = back to the customer list
  useEffect(() => {                      // the whole app takes the fuel's colour: Petrol = orange, Diesel = dark blue
    if (kind === 'debt') document.documentElement.dataset.fuel = fuel; else delete document.documentElement.dataset.fuel;
    return () => { delete document.documentElement.dataset.fuel; };
  }, [fuel, kind]);
  const num = parseFloat(val) || 0;
  const amount = kind === 'payment' || mode === 'amount' ? num : r2(num * rate);
  const litres = kind === 'debt' ? (mode === 'litres' ? num : r2(num / rate)) : null;

  function press(k) {
    setMsg('');
    if (k === '⌫') return setVal(val.slice(0, -1));
    if (k === '.') return val.includes('.') ? null : setVal((val || '0') + '.');
    if (val.replace('.', '').length >= 8 || /\.\d\d$/.test(val)) return;
    setVal(val === '0' ? k : val + k);
  }
  function pick(c) {
    const p = debtPrefs(c.last5); setFuel(p.fuel); setMode(p.mode);
    setCust(c); setQ(''); setVal(''); setMsg('');
    setTimeout(() => top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  }

  async function save() {
    if (!cust || !(amount > 0) || savingRef.current) return;
    savingRef.current = true; setBusy(true); setMsg('');
    const entry = {
      customer_id: cust.id, kind, client_id: uuid(), amount, entered_in: kind === 'debt' ? mode : null,
      fuel: kind === 'debt' ? fuel : null, litres: kind === 'debt' ? litres : null, rate: kind === 'debt' ? rate : null,
      method: kind === 'payment' ? (role === 'ledger' ? method : 'online') : null,
      note: note.trim() || null, photo: shot, photo2: shot2,
    };
    const slip = { key: entry.client_id, name: cust.name, kind, fuel: entry.fuel, litres: entry.litres, amount, at: Date.now() };
    const next = () => { setCust(null); setVal(''); setNote(''); setShot(null); setShot2(null); setKind('debt'); };           // the form is ready for the next entry at once
    try {
      const r = await api('ledger', { method: 'POST', body: entry });
      navigator.vibrate?.(30);
      setSlips((l) => [{ ...slip, id: r.entry.id, state: 'synced', balance: r.balance }, ...l].slice(0, 5));
      if (onSaved) { onSaved(r.entry); } else { next(); load(); }
    } catch (e) {
      if (e.status) setMsg(e.message);
      else { queueEntry(entry); setPend(pendingCount()); setSlips((l) => [{ ...slip, state: 'waiting' }, ...l].slice(0, 5)); next(); }       // no signal: kept on the phone, sent later
    }
    savingRef.current = false; setBusy(false);
  }
  async function removeEntry(e) {                                      // the manager deletes a credit entry (it can be brought back for a few seconds)
    if (!window.confirm(`${tr('cred.del')} ${inr(e.amount)} · ${e.name}?`)) return;
    try { await api('ledger', { method: 'PATCH', body: { id: e.id, reason: 'Deleted by the manager' } }); loadMine(); load(); toast(tr('cust.deleted'), 'ok', { ms: 5000, action: { label: tr('rem.undo'), run: async () => { try { await api('ledger', { method: 'PATCH', body: { id: e.id, restore: true } }); loadMine(); load(); } catch (x) { toast(x.message, 'bad'); } } } }); }
    catch (x) { setMsg(x.message); }
  }
  async function undo(sl) {
    try { await api('ledger', { method: 'PATCH', body: { id: sl.id, undo: true } }); setSlips((l) => l.map((x) => (x.key === sl.key ? { ...x, state: 'undone' } : x))); load(); }
    catch (e) { setMsg(e.message); }
  }

  const [all, setAll] = useState(false); const TOP = 12;
  const found = q ? customers.filter((c) => (c.name + ' ' + (c.phone || '')).toLowerCase().includes(q.toLowerCase())) : customers;
  const list = q || all ? found : found.slice(0, TOP);           // every credit account, the most recent first

  return (
    <div className="card compact" ref={top}>
      {kinds.length > 1 && (
        <div className="seg">{kinds.map((k) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => { setKind(k); setVal(''); }}>{k === 'debt' ? 'Credit sale' : 'Payment received'}</button>)}</div>)}
      {slips.length > 0 && !cust && <div className="slips" data-testid="slips">{slips.map((sl) => <Slip key={sl.key} slip={sl} onUndo={role !== 'ledger' && !onSaved ? undo : undefined} />)}</div>}
      {pend > 0 && <p className="warn-s">📴 {pend} entr{pend === 1 ? 'y' : 'ies'} waiting for internet <button onClick={sync}>Send now</button></p>}

      {!cust ? (<>
        <input className="search" placeholder="Search name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
        {loadErr && <p className="err">{loadErr}</p>}
        <div className="chips">
          {list.map((c) => <button key={c.id} className="chip" onClick={() => pick(c)}><Avatar c={c} size={72} /><span className="cname">{c.name}</span></button>)}
        </div>
        {!q && found.length > TOP && <button type="button" className="ghost" data-testid="show-all" onClick={() => setAll(!all)}>{all ? tr("cred.showLess") : tr("cred.showAll", { n: found.length })}</button>}
        {msg && <p className="err">{msg}</p>}
        {mine && mine.length > 0 && <div className="myent"><button type="button" className="ghost myentbtn" aria-expanded={showMine} onClick={() => setShowMine(!showMine)}>{tr(role === 'sales' ? 'cred.mine' : 'cred.recent', { n: mine.length })} {showMine ? '▴' : '▾'}</button>
          {showMine && mine.map((e) => <div key={e.id} className="kv"><span>{e.name}<small className="muted"> · {e.kind === 'payment' ? tr('cred.payment') : fuelName(e.fuel)} · {new Date(e.created_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })}</small></span><b>{inr(e.amount)}</b>{role !== 'sales' && e.kind === 'debt' && !e.closed && <button type="button" className="mini" data-testid="del-past" aria-label={tr('cred.del')} onClick={() => removeEntry(e)}>🗑</button>}</div>)}</div>}
      </>) : (<>
        <div className="picked"><button className="credback" onClick={() => { setCust(null); setVal(''); }}>← Back</button><span style={{ flex: 1, minWidth: 0, textAlign: 'right' }}><b>{cust.name}</b></span>{role === 'sales' ? <Avatar c={cust} size={46} /> : <PhotoAvatar c={cust} size={46} onPick={async (photo) => { try { await api('customers', { method: 'PATCH', body: { id: cust.id, photo } }); setCust({ ...cust, photo }); load(); } catch (x) { setMsg(x.message); } }} />}</div>

        {kind === 'debt' && (<div className="two">
          <div className="seg">{['Petrol', 'Diesel'].map((f) => <button key={f} data-f={f} className={'fuelbtn' + (fuel === f ? ' on' : '')} onClick={() => setFuel(f)} aria-label={fuelName(f)}>{FUEL_CODE[f] ? <><b className="fcode">{FUEL_CODE[f]}</b><small className="fname">{f}</small></> : f}</button>)}</div>
          <div className="seg">{[['amount', '₹', 'Enter amount in rupees'], ['litres', 'L', 'Enter litres']].map(([m, l, t]) => <button key={m} aria-label={t} title={t} className={'modebtn' + (mode === m ? ' on' : '')} onClick={() => { setMode(m); setVal(''); }}>{l}</button>)}</div>
        </div>)}
        {kind === 'payment' && role === 'ledger' && (
          <div className="seg small">{['online', 'cash'].map((m) => <button key={m} className={method === m ? 'on' : ''} onClick={() => setMethod(m)}>{m === 'online' ? 'Online' : 'Cash'}</button>)}</div>)}
        {kind === 'payment' && role !== 'ledger' && <small className="muted">Online payment</small>}

        <div className="display">
          <span className="big-num">{kind === 'debt' && mode === 'litres' ? (val ? val + ' L' : '') : (val ? '₹' + val : '')}<i className="caret" aria-hidden="true" /></span>
          {kind === 'debt' && num > 0 && <span className="calc">{mode === 'amount' ? `= ${litres} L` : `= ${inr(amount)}`}</span>}
        </div>
        <div className="keypad">{KEYS.map((k) => <button key={k} onClick={() => press(k)}>{k}</button>)}</div>

        <div className="noterow"><input className="veh" data-noguide placeholder="Note (optional)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
          {[[shot, setShot, tr('cred.photoWho')], [shot2, setShot2, tr('cred.photoFill')]].map(([v, set, label], i) => (
            <span key={i} className="photoslot"><label className={'camBtn' + (v ? ' has' : '')} aria-label={label} title={label}>
              {v ? <img src={v} alt={label} /> : '📷'}
              <input type="file" accept="image/*" capture="environment" hidden onChange={async (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) { try { set(await shrink(f)); } catch { setMsg('Could not read the photo'); } } }} /></label>
              <small>{label}{v && <button type="button" className="mini" aria-label={tr('cred.photoRemove')} onClick={() => set(null)}>✕</button>}</small></span>))}</div>
        {msg && <p className="err">{msg}</p>}
        <div className="savebar">
          <button className="primary big" disabled={!(amount > 0) || busy} onClick={save}>
            {busy ? 'Saving…' : kind === 'debt' ? `Save debt${amount > 0 ? ' · ' + inr(amount) : ''}` : `Save payment${amount > 0 ? ' · ' + inr(amount) : ''}`}</button>
        </div>
      </>)}
    </div>
  );
}
