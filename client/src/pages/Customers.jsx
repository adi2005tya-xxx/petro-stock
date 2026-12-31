import { useEffect, useState } from 'react';
import { api, inr } from '../api.js';
import { Avatar, PhotoAvatar } from '../components.jsx';
import { useBackStep } from '../nav.js';
import { ROLE_LABEL } from '../config.js';
import { tr } from '../i18n.js';
import { waNumber, paymentMessage } from '../dayend.js';
import { useSettings, pumpName } from '../settings.js';
import { useTemplates } from '../templates.js';
import Sheet from '../touch/Sheet.jsx';
import { BalancePreview } from '../touch/Premium.jsx';
import Chips from '../touch/Chips.jsx';
import { LongPressRow, SwipeRow, useRefresh } from '../touch/gestures.jsx';

const when = (t) => new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function Customers({ role }) {
  const [list, setList] = useState([]);
  const [sum, setSum] = useState(null);
  const [q, setQ] = useState('');
  // one list: everybody, the biggest debt first
  const [open, setOpen] = useState(null);               // selected customer
  const [err, setErr] = useState('');
  const [hideRemind, setHideRemind] = useState(false);
  const [nn, setNn] = useState(null);                // new customer form {name, phone, photo}
  const canAdd = role === 'owner' || role === 'ledger';
  const canPin = role === 'owner' || role === 'ledger';
  const load = () => { api('customers').then((d) => setList(d.customers)).catch((e) => setErr(e.message)); api('summary').then(setSum).catch(() => {}); };
  useEffect(load, []);
  useRefresh(load);                                              // pull down to refresh
  useBackStep(!!open, () => { setOpen(null); load(); });          // phone Back from a customer = back to the list
  async function pin(c, e) {
    e.stopPropagation();
    setList((l) => l.map((x) => (x.id === c.id ? { ...x, pinned: !c.pinned } : x)));
    try { await api('customers', { method: 'PATCH', body: { id: c.id, pinned: !c.pinned } }); } catch (x) { setErr(x.message); load(); }
  }

  async function addCustomer(e) {
    e.preventDefault(); setErr('');
    try { const { customer } = await api('customers', { method: 'POST', body: nn }); setNn(null); setList((l) => [customer, ...l]); }
    catch (x) { setErr(x.message); }
  }

  if (open) return <Detail c={open} role={role} onBack={() => { setOpen(null); load(); }} />;
  // the people who owe the most come first
  const byDebt = [...list].sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));
  const shown = byDebt.filter((c) => (c.name + (c.phone || '')).toLowerCase().includes(q.toLowerCase()));
  const rank = new Map(byDebt.filter((c) => c.balance > 0).slice(0, 3).map((c, i) => [c.id, i + 1]));
  const reminders = list.filter((c) => c.pinned && c.balance > 0).sort((a, b) => b.balance - a.balance);
  return (
    <div>
      {reminders.length > 0 && !hideRemind && (
        <div className="remind" role="status" data-testid="pin-reminder">
          <span className="remind-t"><b>📌 Reminder</b><button type="button" className="remind-x" aria-label="Dismiss" onClick={() => setHideRemind(true)}>✕</button></span>
          <span className="remind-l">{reminders.map((c) => <button key={c.id} type="button" onClick={() => setOpen(c)}>{c.name} <b>{inr(c.balance)}</b></button>)}</span>
        </div>)}
      {sum && role === 'owner' && (
        <div className="tiles">
          <div className="card tile debt"><small>Debt today</small><b>{inr(sum.debt_today)}</b><small>{sum.debt_litres_today} L</small></div>
          <div className="card tile paid"><small>Paid today</small><b>{inr(sum.cash_today + sum.online_today)}</b><small>cash {inr(sum.cash_today)} · online {inr(sum.online_today)}</small></div>
          <div className="card tile"><small>Outstanding</small><b>{inr(sum.outstanding)}</b></div>
        </div>)}
      <div className="card">
        <div className="row searchrow"><input className="search" placeholder="Search customer" value={q} onChange={(e) => setQ(e.target.value)} />{canAdd && <button type="button" className="addplus" data-testid="new-customer" aria-label="Add customer" title="Add customer" onClick={() => setNn({ name: '', phone: '' })}>+</button>}</div>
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

        {err && <p className="err">{err}</p>}
        {shown.length > 0 && <div className="ccards">{shown.map((c) => (
          <SwipeRow key={c.id} className="swcard" onRight={() => setOpen(c)} rightLabel="→" actions={canPin ? [{ label: c.pinned ? 'Unpin' : 'Pin', onClick: () => pin(c, { stopPropagation() {} }) }] : []}>
          <div className={'ccard' + (c.pinned ? ' pinned' : '') + (rank.has(c.id) ? ' top' : '')} data-testid={'cust-' + c.id}>
            <button type="button" className="ccard-main" onClick={() => setOpen(c)}>
              {rank.has(c.id) && <i className="crank" title="Highest debt">#{rank.get(c.id)}</i>}
              <Avatar c={c} size={64} />
              <b className="nm">{c.name}</b>
              <span className={'tot' + (c.balance > 0 ? ' neg' : '')}>{c.balance > 0 ? inr(c.balance) : 'Settled'}</span>
              <small>{c.balance > 0 ? '' : (c.phone || '')}</small>
              {c.no_credit && <small className="nocredit">{tr('nc.tag')}</small>}
            </button>
            {canPin && <button type="button" className={'pinbtn' + (c.pinned ? ' on' : '')} aria-pressed={!!c.pinned} aria-label={c.pinned ? `Unpin ${c.name}` : `Pin ${c.name}`} title={c.pinned ? 'Pinned: you are reminded when this section opens' : 'Pin to be reminded'} data-testid={'pin-' + c.id} onClick={(e) => pin(c, e)}>📌</button>}
          </div></SwipeRow>))}</div>}
        {!list.length && !err && <div className="skel"><i className="card" /><i className="card" /></div>}
        {list.length > 0 && !shown.length && <div className="empty2"><span className="ico" aria-hidden="true">👥</span><b>No customer found</b><p>Try another name.</p></div>}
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
  const [shot, setShot] = useState(null);
  async function openShot(en) {
    setShot({ en, src: null, src2: null });
    const get = async (n) => { try { return (await api('ledger?photo=' + en.id + (n === 2 ? '&n=2' : ''))).photo; } catch { return ''; } };
    const [a, b2] = await Promise.all([en.has_photo ? get(1) : '', en.has_photo2 ? get(2) : '']);
    setShot({ en, src: a, src2: b2 });
  }
  const [pinned, setPinned] = useState(!!c.pinned);
  const canPin = role === 'owner' || role === 'ledger';
  async function togglePin() { const next = !pinned; setPinned(next); try { await api('customers', { method: 'PATCH', body: { id: c.id, pinned: next } }); } catch (x) { setPinned(!next); setMsg(x.message); } }
  // columns the owner chose to hide in the ledger table (kept on this device)
  const [hide, setHide] = useState(() => { try { const h = JSON.parse(localStorage.getItem('ledger-hide-v1')); return Array.isArray(h) ? h : []; } catch { return []; } });
  const [pick, setPick] = useState(false);
  const toggleCol = (k) => setHide((h) => { const n = h.includes(k) ? h.filter((x) => x !== k) : [...h, k]; try { localStorage.setItem('ledger-hide-v1', JSON.stringify(n)); } catch { /* ignore */ } return n; });
  const cfg = useSettings(); const { active } = useTemplates();
  const load = () => api('ledger?customer=' + c.id).then(setData).catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, []);

  async function pay(e) {
    e.preventDefault(); setMsg('');
    try { await api('ledger', { method: 'POST', body: { customer_id: c.id, kind: 'payment', method, amount: +amt, note, client_id: crypto.randomUUID?.() || String(Date.now()) } }); setAmt(''); setNote(''); load(); }
    catch (x) { setMsg(x.message); }
  }
  // the payment message goes to the customer's WhatsApp; the icon is faint once it has been sent
  async function sendPay(en) {
    const num = waNumber(c.phone); if (!num) return setMsg(tr('wa.noPhone'));
    window.open(`https://wa.me/${num}?text=${encodeURIComponent(paymentMessage(en, c.name, cfg.heading || pumpName() || undefined, active('payment')))}`, '_blank');
    setData((d) => ({ ...d, entries: d.entries.map((x) => (x.id === en.id ? { ...x, notified: true } : x)) }));
    try { await api('ledger', { method: 'PATCH', body: { id: en.id, notified: true } }); } catch (x) { setMsg(x.message); }
  }
  // delete an entry: a sheet with the reason as chips (long-press a row or tap Delete); no typing needed
  const [delFor, setDelFor] = useState(null); const [why, setWhy] = useState('mistake'); const [whyText, setWhyText] = useState('');
  const voidIt = (en) => { setWhy('mistake'); setWhyText(''); setDelFor(en); };
  async function doVoid() {
    const en = delFor, reason = why === 'other' ? whyText.trim() : tr('cust.r.' + why); if (!reason) return;
    setDelFor(null);
    try { await api('ledger', { method: 'PATCH', body: { id: en.id, reason } }); toast(tr('cust.deleted'), 'ok', { ms: 5000, action: { label: tr('rem.undo'), run: async () => { try { await api('ledger', { method: 'PATCH', body: { id: en.id, restore: true } }); load(); toast(tr('cust.restored')); } catch (e) { toast(e.message, 'bad'); } } } }); load(); } catch (x) { setMsg(x.message); }
  }
  return (
    <div className="card">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <button className="ghost" onClick={onBack}>← Back</button>
        {canPin && <button type="button" className={'pinline' + (pinned ? ' on' : '')} aria-pressed={pinned} data-testid="pin-detail" onClick={togglePin} title="Pinned customers are shown as a reminder whenever the credit section opens">📌 {pinned ? 'Pinned' : 'Pin this customer'}</button>}
      </div>
      <div className="picked"><PhotoAvatar c={photo ? { ...c, photo } : c} size={76} onPick={async (p) => { try { await api('customers', { method: 'PATCH', body: { id: c.id, photo: p } }); setPhoto(p); } catch (x) { setMsg(x.message); } }} /><div style={{ flex: 1, minWidth: 0 }}><h3>{c.name}</h3><small className="muted">{c.phone}</small></div></div>
      {c.phone && waNumber(c.phone) && <div className="callrow"><a className="btnlink call" href={`tel:${c.phone}`}>📞 {tr('cust.call')}</a><a className="btnlink wa" href={`https://wa.me/${waNumber(c.phone)}`} target="_blank" rel="noreferrer">WhatsApp</a></div>}
      {data && <h2 className={data.balance > 0 ? 'neg' : ''}>{data.balance > 0 ? 'Owes ' : data.balance < 0 ? 'Advance ' : ''}{inr(Math.abs(data.balance))}</h2>}
      {role === 'owner' && (
        <form className="card inner" onSubmit={pay}>
          <b>Record payment</b>
          {data && <BalancePreview balance={data.balance} amount={+amt} kind="payment" />}
          <div className="payline">
            <input required className="pay-amt" type="text" inputMode="decimal" autoComplete="off" placeholder="Amount ₹" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, '').replace(/^(\d*\.\d{0,2}).*$/, '$1'))} />
            <div className="seg small">{['cash', 'online'].map((m) => <button type="button" key={m} className={method === m ? 'on' : ''} onClick={() => setMethod(m)}>{m === 'cash' ? 'Cash' : 'Online'}</button>)}</div>
            <input className="pay-note" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="primary" disabled={!(+amt > 0)}>Save payment</button>
          </div>
        </form>)}
      {msg && <p className="err">{msg}</p>}
      {delFor && <Sheet title={tr('cust.delTitle')} onClose={() => setDelFor(null)} footer={<button type="button" className="primary big bad" disabled={why === 'other' && !whyText.trim()} onClick={doVoid}>{tr('cust.delete')}</button>}><p style={{ margin: 0 }}><b>{inr(delFor.amount)}</b> · {delFor.kind === 'debt' ? 'Credit sale' : 'Payment'}</p><b>{tr('cust.reason')}</b><Chips label={tr('cust.reason')} value={why} onChange={setWhy} options={['mistake', 'wrongCust', 'wrongAmt', 'dup', 'other'].map((k) => ({ value: k, label: tr('cust.r.' + k) }))} />{why === 'other' && <input autoFocus maxLength={120} value={whyText} onChange={(e) => setWhyText(e.target.value)} aria-label={tr('cust.reason')} />}</Sheet>}
      {shot && <div className="photomodal" onClick={() => setShot(null)}><div className="card" onClick={(e) => e.stopPropagation()}><b>{shot.en.kind === 'debt' ? 'Credit sale' : 'Payment'} · {inr(shot.en.amount)}</b>{shot.src === null ? <p className="muted">Loading…</p> : <>{shot.src && <><small className="muted">{tr('cred.photoWho')}</small><img src={shot.src} alt={tr('cred.photoWho')} style={{ width: '100%', borderRadius: 10 }} /></>}{shot.src2 && <><small className="muted">{tr('cred.photoFill')}</small><img src={shot.src2} alt={tr('cred.photoFill')} style={{ width: '100%', borderRadius: 10 }} /></>}{!shot.src && !shot.src2 && <p className="err">Photo not available</p>}</>}<button type="button" onClick={() => setShot(null)}>Close</button></div></div>}
      {data && (() => {
        // newest first; the running balance after each entry is worked back from the customer's current balance
        let run = data.balance; const rows = [];
        for (const en of data.entries) { rows.push({ en, bal: run }); run -= en.voided ? 0 : en.kind === 'debt' ? en.amount : -en.amount; }
        const live = data.entries.filter((e) => !e.voided);
        const totDebt = live.filter((e) => e.kind === 'debt').reduce((x, e) => x + e.amount, 0), totCredit = live.filter((e) => e.kind !== 'debt').reduce((x, e) => x + e.amount, 0);
        const d8 = (t) => new Date(t).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' }), t8 = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
        if (!rows.length) return <p className="muted">No entries yet.</p>;
        const LC = [['desc', 'Description'], ['fuel', 'Fuel'], ['man', 'Salesman'], ['qty', 'Qty (L)'], ['amt', 'Amount'], ['debt', 'Debt'], ['credit', 'Credit'], ['bal', 'Balance']];
        const on = (k) => !hide.includes(k);
        const lead = 1 + ['desc', 'fuel', 'man', 'qty', 'amt'].filter(on).length;      // columns the Total label spans (Date is always shown)
        return (
          <>
            <div className="colpick">
              <button className="mini" onClick={() => setPick(!pick)}>Columns {pick ? '▴' : '▾'}{hide.length ? ` · ${hide.length} hidden` : ''}</button>
              {pick && <div className="colchips">{LC.map(([k, l]) => <button key={k} type="button" className={'chip' + (on(k) ? ' on' : '')} onClick={() => toggleCol(k)}>{on(k) ? '✓ ' : ''}{l}</button>)}
                {hide.length > 0 && <button type="button" className="mini" onClick={() => { setHide([]); try { localStorage.removeItem('ledger-hide-v1'); } catch { /* ignore */ } }}>Show all</button>}</div>}
            </div>
            <div className="ledgerwrap scrollx">
              <table className="ltbl">
                <thead><tr><th>Date</th>{on('desc') && <th>Description</th>}{on('fuel') && <th>Fuel</th>}{on('man') && <th>Salesman</th>}{on('qty') && <th className="r">Qty (L)</th>}{on('amt') && <th className="r">Amount</th>}{on('debt') && <th className="r">Debt</th>}{on('credit') && <th className="r">Credit</th>}{on('bal') && <th className="r">Balance</th>}<th /></tr></thead>
                <tbody>
                  {rows.map(({ en, bal }) => (
                    <LongPressRow key={en.id} onLong={() => { if (role === 'owner' && !en.voided) voidIt(en); }} className={(en.voided ? 'void ' : '') + (en.kind === 'payment' ? 'lg-pay' : en.fuel === 'Diesel' ? 'lg-diesel' : en.fuel === 'Petrol' ? 'lg-petrol' : 'lg-debt')}>
                      <td className="nw"><b>{d8(en.created_at)}</b><small>{t8(en.created_at)}</small></td>
                      {on('desc') && <td className="desc">{en.kind === 'debt' ? (en.note || en.vehicle || 'Credit sale') : `Payment received (${en.method})${en.note ? ' · ' + en.note : ''}`}{en.kind === 'debt' && en.note && en.vehicle ? <small>{en.vehicle}</small> : null}{en.voided && <small className="neg">DELETED: {en.void_reason}</small>}{(en.has_photo || en.has_photo2) && <button type="button" className="mini" aria-label="See photo" onClick={() => openShot(en)}>📷</button>}</td>}
                      {on('fuel') && <td>{en.fuel ? <span className={'fuel ' + en.fuel}>{en.fuel}</span> : <span className="muted">—</span>}</td>}
                      {on('man') && <td>{en.by_name || ROLE_LABEL[en.by_role] || en.by_role}</td>}
                      {on('qty') && <td className="r">{en.litres ? en.litres : '—'}</td>}
                      {on('amt') && <td className="r">{inr(en.amount)}</td>}
                      {on('debt') && <td className="r neg">{en.kind === 'debt' ? inr(en.amount) : ''}</td>}
                      {on('credit') && <td className="r pos">{en.kind !== 'debt' ? inr(en.amount) : ''}</td>}
                      {on('bal') && <td className={'r bal ' + (bal > 0.005 ? 'neg' : bal < -0.005 ? 'pos' : '')}>{inr(Math.abs(bal))}{bal > 0.005 ? ' Dr' : bal < -0.005 ? ' Cr' : ''}</td>}
                      <td className="r nw">{role === 'owner' && en.kind === 'payment' && !en.voided && <button type="button" className={'wabtn' + (en.notified ? ' sent' : '')} aria-label={tr(en.notified ? 'wa.sent' : 'wa.send')} title={tr(en.notified ? 'wa.sent' : 'wa.send')} onClick={() => sendPay(en)}><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 2.5a9.5 9.5 0 0 0-8.2 14.3L2.5 21.5l4.8-1.3A9.5 9.5 0 1 0 12 2.5zm0 1.8a7.7 7.7 0 1 1-3.9 14.3l-.3-.2-2.8.8.8-2.7-.2-.3A7.7 7.7 0 0 1 12 4.3zM8.9 7.6c-.2 0-.5.1-.7.3-.3.3-.9.9-.9 2.1s.9 2.4 1 2.6c.1.2 1.8 2.8 4.4 3.8 2.2.8 2.6.7 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2l-.4-.2-1.6-.8c-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1-.7-.3-1.9-.9-2.9-2.2-.2-.3-.5-.7-.6-1-.1-.2 0-.4.1-.5l.4-.5.2-.4v-.4l-.7-1.7c-.2-.4-.4-.4-.6-.4z"/></svg></button>}{role === 'owner' && !en.voided && <button className="mini" onClick={() => voidIt(en)}>Delete</button>}</td>
                    </LongPressRow>))}
                  <tr className="tot"><td colSpan={lead}>Total{data.entries.length >= 200 ? ' (latest 200 entries)' : ''}</td>{on('debt') && <td className="r neg">{inr(totDebt)}</td>}{on('credit') && <td className="r pos">{inr(totCredit)}</td>}{on('bal') && <td className={'r ' + (data.balance > 0.005 ? 'neg' : 'pos')}>{inr(Math.abs(data.balance))}{data.balance > 0.005 ? ' Dr' : data.balance < -0.005 ? ' Cr' : ''}</td>}<td /></tr>
                </tbody>
              </table>
              <small className="muted">Debt = credit sale (customer owes) · Credit = payment received · Dr = customer owes, Cr = advance</small>
            </div>
          </>
        );
      })()}
    </div>
  );
}
