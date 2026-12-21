import { useEffect, useRef, useState } from 'react';
import { api, inr, inrShort, queueEntry, flushPending, pendingCount } from '../api.js';
import { useRates } from '../rates.js';
import { debtPrefs } from './debtPrefs.js';
import { useBackStep } from '../nav.js';
import { Avatar, PhotoAvatar, Icon, SignOut } from '../components.jsx';
import { ThemeSwitch } from '../themeMode.jsx';

const ls = (k, d = '') => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const r2 = (n) => Math.round(n * 100) / 100;
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'];

// The manager's "what to do now": continue a shift that is being closed, or close the shift that just ended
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
  const [fuel, setFuel] = useState('Petrol');                 // Petrol and rupees unless this customer's last 5 credits were all the same
  const [mode, setMode] = useState('amount');                // amount | litres
  const [val, setVal] = useState('');
  const [note, setNote] = useState('');
  const [method, setMethod] = useState('online');
  const [nn, setNn] = useState(null);                        // new customer form {name, phone}
  const [saved, setSaved] = useState(null);
  const [undoLeft, setUndoLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [pend, setPend] = useState(pendingCount());
  const timer = useRef();
  const top = useRef();                          // the card: brought into view after picking a customer, so you never scroll up

  const canPay = true;                                       // sales: online only, ledger: cash or online, stock: no payments
  const kinds = ['debt'];                                    // only the owner records payments (from the customer's page)

  async function load() {
    try { setCustomers((await api('customers')).customers); setLoadErr(''); }
    catch (e) { setLoadErr(e.status ? e.message : 'No internet. You can still pick a recent customer below.'); }
  }
  async function sync() {
    if (!pendingCount()) return;
    const r = await flushPending(); setPend(r.left);
    if (r.sent) { setMsg(`${r.sent} saved offline ${r.sent === 1 ? 'entry was' : 'entries were'} sent.`); load(); }
  }
  useEffect(() => { load(); sync(); window.addEventListener('online', sync); return () => { window.removeEventListener('online', sync); clearInterval(timer.current); }; }, []);

  const rate = RATES[fuel];
  useBackStep(!!cust, () => { setCust(null); setSaved(null); setNn(null); setVal(''); });     // phone Back = back to the customer list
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
  async function addCustomer(e) {
    e.preventDefault(); setMsg('');
    try { const { customer } = await api('customers', { method: 'POST', body: nn }); setNn(null); setCustomers([customer, ...customers]); pick(customer); }
    catch (x) { setMsg(x.message); }
  }

  async function save() {
    if (!cust || !(amount > 0)) return;
    setBusy(true); setMsg('');
    const entry = {
      customer_id: cust.id, kind, client_id: uuid(), amount, entered_in: kind === 'debt' ? mode : null,
      fuel: kind === 'debt' ? fuel : null, litres: kind === 'debt' ? litres : null, rate: kind === 'debt' ? rate : null,
      method: kind === 'payment' ? (role === 'ledger' ? method : 'online') : null,
      note: note.trim() || null,
    };
    try {
      const r = await api('ledger', { method: 'POST', body: entry });
      if (onSaved) { onSaved(r.entry); setBusy(false); return; }          // inside the shift close: just refresh the list (no success screen, no undo)
      navigator.vibrate?.(80);
      setSaved({ id: r.entry.id, name: cust.name, kind, amount, balance: r.balance });
      setUndoLeft(60); clearInterval(timer.current);
      timer.current = setInterval(() => setUndoLeft((n) => { if (n <= 1) clearInterval(timer.current); return n - 1; }), 1000);
      load();
    } catch (e) {
      if (e.status) setMsg(e.message);
      else { queueEntry(entry); setPend(pendingCount()); setSaved({ offline: true, name: cust.name, kind, amount }); }       // no signal: keep and send later
    }
    setBusy(false);
  }
  async function undo() {
    try { await api('ledger', { method: 'PATCH', body: { id: saved.id, undo: true } }); clearInterval(timer.current); setSaved({ undone: true }); load(); }
    catch (e) { setMsg(e.message); }
  }
  function again() { setSaved(null); setCust(null); setVal(''); setNote(''); setKind('debt'); setMsg(''); }

  const list = q ? customers.filter((c) => (c.name + ' ' + (c.phone || '')).toLowerCase().includes(q.toLowerCase())).slice(0, 8) : customers.slice(0, 6);

  if (saved) return (
    <div className="card center">
      {saved.undone ? <h3>↩ Entry undone</h3> : saved.offline ? (<>
        <h3>📴 Saved on this phone</h3><p>{inr(saved.amount)} for {saved.name} will be sent when the internet is back.</p></>) : (<>
        <div className="okmark"><Icon name="check" size={42} /></div><h2>Saved</h2>
        <p><b>{saved.name}</b> · {saved.kind === 'debt' ? 'credit sale' : 'payment'} {inr(saved.amount)}</p>
        <p className="bal">{saved.balance > 0 ? `${saved.name} owes ${inr(saved.balance)}` : saved.balance < 0 ? `Advance of ${inr(-saved.balance)}` : 'No balance'}</p>
        {undoLeft > 0 && <button onClick={undo}>↩ Undo ({undoLeft}s)</button>}</>)}
      {msg && <p className="err">{msg}</p>}
      <button className="primary big" onClick={again}>+ Add another</button>
    </div>
  );

  return (
    <div className="card compact" ref={top}>
      {kinds.length > 1 && (
        <div className="seg">{kinds.map((k) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => { setKind(k); setVal(''); }}>{k === 'debt' ? 'Credit sale' : 'Payment received'}</button>)}</div>)}
      {pend > 0 && <p className="warn-s">📴 {pend} entr{pend === 1 ? 'y' : 'ies'} waiting for internet <button onClick={sync}>Send now</button></p>}

      {!cust ? (<>
        {goClose && !onSaved && <NowManager goClose={goClose} />}
        <div className="step"><h3>Who is it for?</h3><small className="muted">tap a photo</small></div>
        <input className="search" placeholder="Search name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
        {loadErr && <p className="err">{loadErr}</p>}
        <div className="chips">
          {list.map((c) => <button key={c.id} className="chip" onClick={() => pick(c)}><Avatar c={c} size={72} /><span className="cname">{c.name}</span>{c.balance > 0 && <small>{c.balance >= 1e5 ? inrShort(c.balance) : inr(c.balance)}</small>}</button>)}
          <button className="chip add" onClick={() => setNn({ name: q, phone: '' })}>New customer</button>
        </div>
        {nn && (
          <form className="card inner" onSubmit={addCustomer}>
            <div className="row" style={{ alignItems: 'center' }}>
              <PhotoAvatar c={{ name: nn.name || '?', photo: nn.photo }} size={84} onPick={(photo) => setNn({ ...nn, photo })} />
              <small className="muted" style={{ flex: 2 }}>{nn.photo ? 'Tap the photo to change it' : 'Tap the circle to add a photo'}</small>
            </div>
            <input autoFocus required placeholder="Customer name" value={nn.name} onChange={(e) => setNn({ ...nn, name: e.target.value })} />
            <input inputMode="tel" placeholder="Phone (optional)" value={nn.phone} onChange={(e) => setNn({ ...nn, phone: e.target.value })} />
            <div className="row"><button className="primary" disabled={nn.name.trim().length < 2}>Add customer</button><button type="button" onClick={() => setNn(null)}>Cancel</button></div>
          </form>)}
        {msg && <p className="err">{msg}</p>}
        {goAttendance && <button type="button" className="ghost" onClick={goAttendance}>My attendance</button>}
        {role === 'sales' && <><ThemeSwitch /><SignOut role={role} /></>}
      </>) : (<>
        <div className="picked"><PhotoAvatar c={cust} size={46} onPick={async (photo) => { try { await api('customers', { method: 'PATCH', body: { id: cust.id, photo } }); setCust({ ...cust, photo }); load(); } catch (x) { setMsg(x.message); } }} /><span style={{ flex: 1 }}><b>{cust.name}</b>{cust.balance > 0 && <small> owes {inr(cust.balance)}</small>}</span>
          <button className="ghost" onClick={() => { setCust(null); setVal(''); }}>← Back</button></div>

        {kind === 'debt' && (<div className="two">
          <div className="seg">{['Petrol', 'Diesel'].map((f) => <button key={f} data-f={f} className={'fuelbtn' + (fuel === f ? ' on' : '')} onClick={() => setFuel(f)}>{f}</button>)}</div>
          <div className="seg">{[['amount', '₹', 'Enter amount in rupees'], ['litres', 'L', 'Enter litres']].map(([m, l, t]) => <button key={m} aria-label={t} title={t} className={'modebtn' + (mode === m ? ' on' : '')} onClick={() => { setMode(m); setVal(''); }}>{l}</button>)}</div>
        </div>)}
        {kind === 'payment' && role === 'ledger' && (
          <div className="seg small">{['online', 'cash'].map((m) => <button key={m} className={method === m ? 'on' : ''} onClick={() => setMethod(m)}>{m === 'online' ? 'Online' : 'Cash'}</button>)}</div>)}
        {kind === 'payment' && role !== 'ledger' && <small className="muted">Online payment</small>}

        <div className="display">
          <span className="big-num">{kind === 'debt' && mode === 'litres' ? (val || '0') + ' L' : '₹' + (val || '0')}</span>
          {kind === 'debt' && num > 0 && <span className="calc">{mode === 'amount' ? `= ${litres} L` : `= ${inr(amount)}`}</span>}
        </div>
        <div className="keypad">{KEYS.map((k) => <button key={k} onClick={() => press(k)}>{k}</button>)}</div>

        <input className="veh" placeholder="Note (optional)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        {msg && <p className="err">{msg}</p>}
        <div className="savebar">
          <button className="primary big" disabled={!(amount > 0) || busy} onClick={save}>
            {busy ? 'Saving…' : kind === 'debt' ? `Save debt${amount > 0 ? ' · ' + inr(amount) : ''}` : `Save payment${amount > 0 ? ' · ' + inr(amount) : ''}`}</button>
        </div>
      </>)}
    </div>
  );
}
