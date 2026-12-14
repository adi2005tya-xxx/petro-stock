import { useEffect, useState } from 'react';
import { api, inr } from '../api.js';
import { Avatar, PhotoAvatar } from '../components.jsx';
import { useBackStep } from '../nav.js';
import { ROLE_LABEL } from '../config.js';

const when = (t) => new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function Customers({ role }) {
  const [list, setList] = useState([]);
  const [sum, setSum] = useState(null);
  const [q, setQ] = useState('');
  const [owing, setOwing] = useState(true);
  const [open, setOpen] = useState(null);               // selected customer
  const [err, setErr] = useState('');
  const load = () => { api('customers').then((d) => setList(d.customers)).catch((e) => setErr(e.message)); api('summary').then(setSum).catch(() => {}); };
  useEffect(load, []);
  useBackStep(!!open, () => { setOpen(null); load(); });          // phone Back from a customer = back to the list

  if (open) return <Detail c={open} role={role} onBack={() => { setOpen(null); load(); }} />;
  const shown = list.filter((c) => (!owing || c.balance > 0) && (c.name + (c.phone || '')).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.balance - a.balance);
  return (
    <div>
      {sum && (
        <div className="tiles">
          <div className="card tile debt"><small>Debt today</small><b>{inr(sum.debt_today)}</b><small>{sum.debt_litres_today} L</small></div>
          <div className="card tile paid"><small>Paid today</small><b>{inr(sum.cash_today + sum.online_today)}</b><small>cash {inr(sum.cash_today)} · online {inr(sum.online_today)}</small></div>
          <div className="card tile"><small>Outstanding</small><b>{inr(sum.outstanding)}</b></div>
        </div>)}
      <div className="card">
        <input className="search" placeholder="Search customer" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="seg small"><button className={owing ? 'on' : ''} onClick={() => setOwing(true)}>Owing</button><button className={!owing ? 'on' : ''} onClick={() => setOwing(false)}>All</button></div>
        {err && <p className="err">{err}</p>}
        {shown.map((c) => (
          <button key={c.id} className="rowbtn" onClick={() => setOpen(c)}>
            <span className="who"><Avatar c={c} size={48} /><span>{c.name}<small>{c.phone || ''}</small></span></span><b className={c.balance > 0 ? 'neg' : ''}>{inr(c.balance)}</b>
          </button>))}
        {!shown.length && <div className="empty"><b>{owing ? '🎉' : '👥'}</b>{owing ? 'Nobody owes money.' : 'No customers yet.'}</div>}
      </div>
    </div>
  );
}

function Detail({ c, role, onBack }) {
  const [data, setData] = useState(null);
  const [amt, setAmt] = useState('');
  const [method, setMethod] = useState('cash');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [photo, setPhoto] = useState(null);
  const load = () => api('ledger?customer=' + c.id).then(setData).catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, []);

  async function pay(e) {
    e.preventDefault(); setMsg('');
    try { await api('ledger', { method: 'POST', body: { customer_id: c.id, kind: 'payment', method, amount: +amt, note, client_id: crypto.randomUUID?.() || String(Date.now()) } }); setAmt(''); setNote(''); load(); }
    catch (x) { setMsg(x.message); }
  }
  async function voidIt(en) {
    const reason = window.prompt(`Void this ${en.kind} of ${inr(en.amount)}? Reason:`);
    if (!reason) return;
    try { await api('ledger', { method: 'PATCH', body: { id: en.id, reason } }); load(); } catch (x) { setMsg(x.message); }
  }
  return (
    <div className="card">
      <button className="ghost" onClick={onBack}>← Back</button>
      <div className="picked"><PhotoAvatar c={photo ? { ...c, photo } : c} size={76} onPick={async (p) => { try { await api('customers', { method: 'PATCH', body: { id: c.id, photo: p } }); setPhoto(p); } catch (x) { setMsg(x.message); } }} /><div style={{ flex: 1, minWidth: 0 }}><h3>{c.name}</h3><small className="muted">{c.phone}</small></div></div>
      {data && <h2 className={data.balance > 0 ? 'neg' : ''}>{data.balance > 0 ? 'Owes ' : data.balance < 0 ? 'Advance ' : ''}{inr(Math.abs(data.balance))}</h2>}
      {role === 'owner' && (
        <form className="card inner" onSubmit={pay}>
          <b>Record payment</b>
          <input required type="number" inputMode="decimal" min="1" step="0.01" placeholder="Amount received ₹" value={amt} onChange={(e) => setAmt(e.target.value)} />
          <div className="seg small">{['cash', 'online'].map((m) => <button type="button" key={m} className={method === m ? 'on' : ''} onClick={() => setMethod(m)}>{m === 'cash' ? 'Cash' : 'Online'}</button>)}</div>
          <input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="primary big" disabled={!(+amt > 0)}>Save payment</button>
        </form>)}
      {msg && <p className="err">{msg}</p>}
      {data?.entries.map((en) => (
        <div key={en.id} className={'entry' + (en.voided ? ' void' : '')}>
          <div><b className={en.kind === 'debt' ? 'neg' : 'pos'}>{en.kind === 'debt' ? '+' : '−'}{inr(en.amount)}</b>
            <small> {en.kind === 'debt' ? <>{en.fuel && <span className={'fuel ' + en.fuel}>{en.fuel}</span>} {en.litres ? en.litres + ' L' : ''} {en.vehicle || ''}</> : `paid ${en.method}`}</small>
            {en.note && <small>“{en.note}”</small>}
            <small className="muted">{when(en.created_at)} · {en.by_name || ROLE_LABEL[en.by_role] || en.by_role}{en.voided ? ` · VOID: ${en.void_reason}` : ''}</small></div>
          {(role === 'owner' || (role === 'ledger' && en.kind === 'debt')) && !en.voided && <button onClick={() => voidIt(en)}>Void</button>}
        </div>))}
    </div>
  );
}
