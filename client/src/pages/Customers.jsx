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
      {data && (() => {
        // newest first; the running balance after each entry is worked back from the customer's current balance
        let run = data.balance; const rows = [];
        for (const en of data.entries) { rows.push({ en, bal: run }); run -= en.voided ? 0 : en.kind === 'debt' ? en.amount : -en.amount; }
        const live = data.entries.filter((e) => !e.voided);
        const totDebt = live.filter((e) => e.kind === 'debt').reduce((x, e) => x + e.amount, 0), totCredit = live.filter((e) => e.kind !== 'debt').reduce((x, e) => x + e.amount, 0);
        const d8 = (t) => new Date(t).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' }), t8 = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
        if (!rows.length) return <p className="muted">No entries yet.</p>;
        return (
          <div className="ledgerwrap scrollx">
            <table className="ltbl">
              <thead><tr><th>Date</th><th>Description</th><th>Fuel</th><th>Salesman</th><th className="r">Qty (L)</th><th className="r">Amount</th><th className="r">Debt</th><th className="r">Credit</th><th className="r">Balance</th><th /></tr></thead>
              <tbody>
                {rows.map(({ en, bal }) => (
                  <tr key={en.id} className={en.voided ? 'void' : ''}>
                    <td className="nw"><b>{d8(en.created_at)}</b><small>{t8(en.created_at)}</small></td>
                    <td className="desc">{en.kind === 'debt' ? (en.note || en.vehicle || 'Credit sale') : `Payment received (${en.method})${en.note ? ' · ' + en.note : ''}`}{en.kind === 'debt' && en.note && en.vehicle ? <small>{en.vehicle}</small> : null}{en.voided && <small className="neg">VOID: {en.void_reason}</small>}</td>
                    <td>{en.fuel ? <span className={'fuel ' + en.fuel}>{en.fuel}</span> : <span className="muted">—</span>}</td>
                    <td>{en.by_name || ROLE_LABEL[en.by_role] || en.by_role}</td>
                    <td className="r">{en.litres ? en.litres : '—'}</td>
                    <td className="r">{inr(en.amount)}</td>
                    <td className="r neg">{en.kind === 'debt' ? inr(en.amount) : ''}</td>
                    <td className="r pos">{en.kind !== 'debt' ? inr(en.amount) : ''}</td>
                    <td className={'r bal ' + (bal > 0.005 ? 'neg' : bal < -0.005 ? 'pos' : '')}>{inr(Math.abs(bal))}{bal > 0.005 ? ' Dr' : bal < -0.005 ? ' Cr' : ''}</td>
                    <td className="r">{(role === 'owner' || (role === 'ledger' && en.kind === 'debt')) && !en.voided && <button className="mini" onClick={() => voidIt(en)}>Void</button>}</td>
                  </tr>))}
                <tr className="tot"><td colSpan={6}>Total{data.entries.length >= 200 ? ' (latest 200 entries)' : ''}</td><td className="r neg">{inr(totDebt)}</td><td className="r pos">{inr(totCredit)}</td><td className={'r ' + (data.balance > 0.005 ? 'neg' : 'pos')}>{inr(Math.abs(data.balance))}{data.balance > 0.005 ? ' Dr' : data.balance < -0.005 ? ' Cr' : ''}</td><td /></tr>
              </tbody>
            </table>
            <small className="muted">Debt = credit sale (customer owes) · Credit = payment received · Dr = customer owes, Cr = advance</small>
          </div>
        );
      })()}
    </div>
  );
}
