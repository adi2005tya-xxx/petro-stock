import { useEffect, useRef, useState } from 'react';
import { toast } from '../ui.jsx';
import { PickerSheet } from '../touch/Pickers.jsx';
import { tr } from '../i18n.js';
import { api, queueCash, cashPending, flushCash, getAuth } from '../api.js';

// Cash count: a note counter for the manager and the owner. A plain record of what was counted and who gave it; it is not part of any shift calculation.
const ROWS = [500, 200, 100, 50, 20, 10];
const MAXN = 99999;
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const rs = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const clock = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
const dayText = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
const META = 'cashcount-meta-v1';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };

export default function CashCount({ role }) {
  const owner = role === 'owner';
  const [meta, setMeta] = useState(() => read(META, { on_duty: [], workers: [] }));
  const [who, setWho] = useState(''); const [other, setOther] = useState('');          // who: '' | 'w:<id>' | 'other'
  const [pickWho, setPickWho] = useState(false);
  const [n, setN] = useState({}); const [coins, setCoins] = useState(''); const [note, setNote] = useState('');
  const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [pend, setPend] = useState(cashPending());
  const [sel, setSel] = useState(() => new Set()); const [adding, setAdding] = useState(false); const [recs, setRecs] = useState(null); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [q, setQ] = useState(''); const [by, setBy] = useState(''); const [showF, setShowF] = useState(false); const [open, setOpen] = useState({});
  const refs = useRef([]);
  const [mk, setMk] = useState(null);                 // the 'Create entry' form: a payment received from a creditor

  const loadRecs = () => api('shifts?cashcount=list' + (owner ? `&from=${from}&to=${to}&name=${encodeURIComponent(q)}&by=${encodeURIComponent(by)}` : '')).then((r) => setRecs(r.records)).catch(() => {});
  useEffect(() => { api('shifts?cashcount=meta').then((m2) => { setMeta(m2); try { localStorage.setItem(META, JSON.stringify(m2)); } catch { /* ignore */ } }).catch(() => {}); }, []);
  useEffect(() => { loadRecs(); }, [from, to, q, by]);                      // eslint-disable-line react-hooks/exhaustive-deps
  async function sync() { if (!cashPending()) return; const r = await flushCash(); setPend(r.left); if (r.sent) { setMsg(`${r.sent} saved offline count${r.sent === 1 ? ' was' : 's were'} sent.`); loadRecs(); } }
  useEffect(() => { sync(); window.addEventListener('online', sync); return () => window.removeEventListener('online', sync); }, []);      // eslint-disable-line react-hooks/exhaustive-deps

  const count = (d) => Number(n[d] || 0);
  const setCount = (d, v) => setN((x) => ({ ...x, [d]: Math.max(0, Math.min(MAXN, Math.floor(Number(String(v).replace(/\D/g, '')) || 0))) }));
  const coinAmt = Math.max(0, Number(coins) || 0);
  const total = ROWS.reduce((a, d) => a + d * count(d), 0) + coinAmt;
  const onDuty = (meta.on_duty || []);
  const names = (meta.workers || []);
  const dutyWorkers = names.filter((w) => onDuty.includes(w.name));
  const restWorkers = names.filter((w) => !onDuty.includes(w.name));
  const creditors = owner ? (meta.customers || []) : [];
  const creditor = who.startsWith('c:') ? creditors.find((c) => 'c:' + c.id === who) : null;
  const worker = role === 'sales';                                         // a worker counts their own cash: their name is the default, nothing to choose
  const myName = (getAuth() && getAuth().name) || '';
  const givenName = worker ? myName : who === 'other' ? other.trim() : creditor ? creditor.name : (names.find((w) => 'w:' + w.id === who) || {}).name || '';
  const canSave = total > 0 && givenName.length >= 2 && !busy;

  function nextRow(i) { const nx = refs.current[i + 1]; if (nx) { nx.focus(); nx.select?.(); } else document.getElementById('cc-note')?.focus(); }
  async function save() {
    if (!canSave) return;
    setBusy(true); setErr(''); setMsg('');
    const den = Object.fromEntries(ROWS.filter((d) => count(d)).map((d) => [d, count(d)])); if (coinAmt) den.coins = coinAmt;
    const entry = { client_id: uuid(), ...(worker ? { given_by_name: myName } : who.startsWith('w:') ? { given_by_worker_id: Number(who.slice(2)) } : who.startsWith('c:') ? { given_by_customer_id: Number(who.slice(2)) } : { given_by_name: other.trim() }), denominations: den, note: note.trim() || undefined };
    const name = givenName, sum = total;
    try {
      const r = await api('shifts', { method: 'POST', body: { action: 'cashcount_add', ...entry } });
      setMsg(`${rs(r.record.total)} from ${name} saved · ${clock(r.record.created_at)}`); toast(`${rs(r.record.total)} from ${name} saved`, 'ok'); loadRecs();
    } catch (e) {
      if (e.status) { setErr(e.message); setBusy(false); return; }
      queueCash(entry); setPend(cashPending()); setMsg(`${rs(sum)} from ${name} saved on this phone · ${clock(Date.now())}. It will be sent when the internet is back.`);       // no signal
    }
    setN({}); setCoins(''); setNote(''); setWho(''); setOther(''); setBusy(false);
    setAdding(false);                                                  // the count is saved: the form closes by itself
  }
  async function cancel(r) {
    const reason = window.prompt(`Cancel the count of ${rs(r.total)} from ${r.given_by_name}? Reason:`); if (!reason) return;
    try { await api('shifts', { method: 'POST', body: { action: 'cashcount_cancel', id: r.id, reason } }); loadRecs(); } catch (e) { setErr(e.message); }
  }

  // the owner double-taps a count to add it to the running total, and double-taps again to take it out
  const toggleSel = (r) => { if (!owner || r.cancelled_at) return; setSel((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; }); };
  const picked = (recs || []).filter((r) => sel.has(r.id) && !r.cancelled_at);
  const pickedTotal = picked.reduce((a, r) => a + r.total, 0);
  const pickedNotes = {}; for (const r of picked) for (const [k, v] of Object.entries(r.denominations || {})) pickedNotes[k] = (pickedNotes[k] || 0) + Number(v);
  const groups = []; for (const r of recs || []) { let g = groups[groups.length - 1]; if (!g || g.day !== r.day) { g = { day: r.day, rows: [] }; groups.push(g); } g.rows.push(r); }
  return (
    <div className="cashcount">
      <div className="cchead">
        <div><h3 style={{ margin: 0 }}>Cash count</h3><small className="muted">{owner ? 'Every count that was saved' : "Your counts of today"}</small></div>
        {owner && <button type="button" className="ccfilterbtn" data-testid="cc-filter" aria-expanded={showF} onClick={() => setShowF(!showF)}>Filter{(from || to || q || by) ? ' ●' : ''}</button>}
              </div>
      <button type="button" className="primary big ccaddbig" data-need={recs && !recs.length ? '1' : undefined} data-testid="cc-add" onClick={() => { setAdding(true); setMsg(''); setErr(''); }}>Add cash count</button>
      {pend > 0 && <p className="warn-s">📴 {pend} count{pend === 1 ? '' : 's'} waiting for internet <button onClick={sync}>Send now</button></p>}
      {msg && !adding && <p className="ccok" role="status">✓ {msg}</p>}

      {owner && showF && (
        <div className="row ccfilter">
          <label className="lbl">From<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="lbl">To<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
          <label className="lbl" style={{ flex: 2 }}>Given by<input placeholder="Search a name" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <label className="lbl" style={{ flex: 2 }}>Counted by<input placeholder="Manager name" value={by} onChange={(e) => setBy(e.target.value)} /></label>
          <button type="button" onClick={() => { setFrom(''); setTo(''); setQ(''); setBy(''); }}>Clear</button>
        </div>)}
      {owner && recs && recs.length > 0 && !picked.length && <small className="muted">Double-tap a count to select it. The selected counts are added up below.</small>}
      {recs === null && <div className="skel"><i className="card" /><i className="card" /></div>}
      {recs && !recs.length && <div className="card empty" data-testid="cc-empty"><b>💵</b>No cash counts yet.</div>}
      {groups.map((g) => (
        <section key={g.day} className="ccday">
          <div className="ccdayhead"><b>{dayText(g.day)}</b><span>Day total {rs(g.rows.filter((r) => !r.cancelled_at).reduce((a, r) => a + r.total, 0))}</span></div>
          <div className="cccards">
            {g.rows.map((r) => (
              <article key={r.id} className={'cccard' + (r.cancelled_at ? ' void' : '') + (sel.has(r.id) && !r.cancelled_at ? ' picked' : '') + (owner && !r.cancelled_at ? ' selectable' : '')} data-testid="cc-rec" data-id={r.id} aria-pressed={owner && !r.cancelled_at ? sel.has(r.id) : undefined} tabIndex={owner && !r.cancelled_at ? 0 : undefined} onDoubleClick={() => toggleSel(r)} onKeyDown={(e) => { if (e.key === ' ' && e.target === e.currentTarget) { e.preventDefault(); toggleSel(r); } }}>
                <div className="cc-when">{dayText(r.day)} · {clock(r.created_at)}</div>
                <h4 className="cc-name">{r.given_by_name}</h4>
                <div className="cc-spec">
                  {ROWS.filter((d) => r.denominations[d]).map((d) => <div key={d}><span>₹{d} × {r.denominations[d]}</span><b>{rs(d * r.denominations[d])}</b></div>)}
                  {r.denominations.coins ? <div><span>Coins</span><b>{rs(r.denominations.coins)}</b></div> : null}
                </div>
                <div className="cc-total"><span>Total</span><b className="ccrec-amt">{rs(r.total)}</b></div>
                {r.entry_text && <div className="ccentry" data-testid="cc-entry">✓ Entry created: {r.entry_text}</div>}
                <small className="muted">counted by {r.counted_by_name || '—'}{r.note ? ` · “${r.note}”` : ''}</small>
                {r.cancelled_at && <small className="err">Cancelled by {r.cancelled_by}: {r.cancel_reason}</small>}
                {r.can_cancel && <button type="button" className="mini" onClick={() => cancel(r)}>Cancel this count</button>}
              </article>))}
          </div>
        </section>))}

      {picked.length > 0 && (
        <div className="ccsum" data-testid="cc-sum" role="status">
          <div className="ccsum-top"><span>{picked.length} selected</span><b className="num">{'₹' + Number(pickedTotal).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</b><button type="button" className="mini" data-testid="cc-sum-clear" onClick={() => setSel(new Set())}>Clear</button></div>
          {owner && <button type="button" className="primary ccmk" data-testid="cc-make" onClick={() => { const ids = [...new Set(picked.map((r) => r.given_by_customer_id).filter(Boolean))]; setMk({ cid: ids.length === 1 ? String(ids[0]) : '', amt: String(pickedTotal), method: 'cash', note: '', busy: false, err: '' }); }}>Create entry</button>}
          <div className="ccsum-notes">{ROWS.filter((d) => pickedNotes[d]).map((d) => <span key={d}><i>₹{d}</i><i>× {pickedNotes[d]}</i><b>= ₹{(d * pickedNotes[d]).toLocaleString('en-IN')}</b></span>)}{pickedNotes.coins ? <span><i>Coins</i><i /><b>= ₹{Number(pickedNotes.coins).toLocaleString('en-IN')}</b></span> : null}</div>
        </div>)}

      {mk && (
        <div className="modal ccmodal" onClick={(e) => { if (e.target === e.currentTarget) setMk(null); }}>
          <form className="ccsheet ccmkform" data-testid="cc-make-form" onSubmit={async (e) => {
            e.preventDefault(); setMk((m) => ({ ...m, busy: true, err: '' }));
            try {
              const made = await api('ledger', { method: 'POST', body: { customer_id: Number(mk.cid), kind: 'payment', method: mk.method, amount: +mk.amt, note: mk.note || 'From cash count', client_id: uuid() } });
              const who = (creditors.find((c) => String(c.id) === String(mk.cid)) || {}).name || 'Customer';
              await api('shifts', { method: 'POST', body: { action: 'cashcount_entry', ids: picked.map((r) => r.id), entry_id: made.entry && made.entry.id, text: who + ' · ' + rs(+mk.amt) } });
              setMk(null); setSel(new Set()); loadRecs(); toast('Entry created: ' + who + ' ' + rs(+mk.amt));
            }
            catch (x) { setMk((m) => ({ ...m, busy: false, err: x.message })); }
          }}>
            <div className="step"><h3>Create entry</h3><button type="button" className="mini" onClick={() => setMk(null)}>Close</button></div>
            <div className="lbl">Payment received from
              {mk.cid ? <button type="button" className="crewpick wide" data-testid="cc-make-cust" onClick={() => setMk({ ...mk, cid: '', q: '' })}>{(creditors.find((c) => String(c.id) === String(mk.cid)) || {}).name || 'Customer'} <small className="muted">· change</small></button>
                : <><input data-testid="cc-make-search" autoFocus placeholder="Type a name to search…" value={mk.q || ''} onChange={(e) => setMk({ ...mk, q: e.target.value })} />
                  <div className="ccmklist" role="listbox">{creditors.filter((c) => c.name.toLowerCase().includes((mk.q || '').trim().toLowerCase())).slice(0, 40).map((c) => <button type="button" role="option" key={c.id} onClick={() => setMk({ ...mk, cid: String(c.id) })}>{c.name}</button>)}</div></>}</div>
            <label className="lbl">Amount ₹<input data-testid="cc-make-amt" inputMode="decimal" value={mk.amt} onChange={(e) => setMk({ ...mk, amt: e.target.value.replace(/[^\d.]/g, '') })} /></label>
            <label className="lbl">Note<input maxLength={60} placeholder="Optional" value={mk.note} onChange={(e) => setMk({ ...mk, note: e.target.value })} /></label>
            {mk.err && <small className="err">{mk.err}</small>}
            <button className="primary" data-testid="cc-make-save" disabled={!mk.cid || !(+mk.amt > 0) || mk.busy}>Save entry</button>
          </form>
        </div>)}

      {adding && (
        <div className="modal ccmodal" onClick={(e) => { if (e.target === e.currentTarget) setAdding(false); }}>
          <div className="ccsheet" role="dialog" aria-label="Add a cash count">
            <div className="step"><h3>New cash count</h3><button type="button" className="mini" data-testid="cc-close" onClick={() => setAdding(false)}>Close</button></div>
        {pend > 0 && <p className="warn-s">📴 {pend} count{pend === 1 ? '' : 's'} waiting for internet <button onClick={sync}>Send now</button></p>}
                {!worker && <div className="lbl">Given by
              <button type="button" className="crewpick wide" data-testid="cc-who" data-need={who ? undefined : '1'} onClick={() => setPickWho(true)}>{(() => { if (who === 'other') return 'Other…'; const w = [...dutyWorkers, ...restWorkers, ...names].find((x) => 'w:' + x.id === who); const z = creditor || w; return z ? <><span className="tav sm">{z.name.slice(0, 1).toUpperCase()}</span>{z.name}</> : 'Choose…'; })()}</button></div>}
            {!worker && pickWho && <PickerSheet title="Given by" items={[...dutyWorkers.map((w) => ({ id: 'w:' + w.id, name: w.name, sub: 'On duty today' })), ...(dutyWorkers.length ? restWorkers : names).map((w) => ({ id: 'w:' + w.id, name: w.name })), ...creditors.map((c) => ({ id: 'c:' + c.id, name: c.name, sub: tr('cc.creditor') })), { id: 'other', name: 'Other…' }]} onPick={(x) => setWho(x.id)} onClose={() => setPickWho(false)} />}
            {!worker && who === 'other' && <input data-testid="cc-other" maxLength={40} placeholder="Name (max 40 letters)" value={other} onChange={(e) => setOther(e.target.value)} autoFocus />}

            <div className="ccrows">
              {ROWS.map((d, i) => (
                <div key={d} className="ccrow">
                  <b className="ccd">₹{d}</b>
                  <button type="button" aria-label={`one less ${d}`} onClick={() => setCount(d, count(d) - 1)}>−</button>
                  <input ref={(el) => (refs.current[i] = el)} data-testid={'cc-' + d} inputMode="numeric" placeholder="0" value={n[d] ? n[d] : ''} onFocus={(e) => e.target.select()} onChange={(e) => setCount(d, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); nextRow(i); } }} />
                  <button type="button" aria-label={`one more ${d}`} onClick={() => setCount(d, count(d) + 1)}>+</button>
                  <span className="cct">{count(d) ? rs(d * count(d)) : ''}</span>
                </div>))}
              <div className="ccrow">
                <b className="ccd">Coins ₹</b>
                <input ref={(el) => (refs.current[ROWS.length] = el)} className="cccoins" data-testid="cc-coins" inputMode="decimal" placeholder="amount" value={coins} onFocus={(e) => e.target.select()} onChange={(e) => setCoins(e.target.value.replace(/[^0-9.]/g, '').replace(/^(\d*\.\d{0,2}).*$/, '$1'))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); nextRow(ROWS.length); } }} />
                <span className="cct">{coinAmt ? rs(coinAmt) : ''}</span>
              </div>
            </div>
            <div className="cctotal"><span>Total</span><b data-testid="cc-total">{rs(total)}</b></div>
            <input id="cc-note" data-testid="cc-note" maxLength={100} placeholder="Note (optional, max 100 letters)" value={note} onChange={(e) => setNote(e.target.value)} />
            {err && <p className="err" role="alert">{err}</p>}
            {msg && <p className="ccok" role="status" data-testid="cc-msg">✓ {msg}</p>}
            <button className="primary big" data-testid="cc-save" disabled={!canSave} onClick={save}>{busy ? 'Saving…' : total > 0 ? `Save ${rs(total)}` : 'Save'}</button>
      
          </div>
        </div>)}
    </div>
  );
}
