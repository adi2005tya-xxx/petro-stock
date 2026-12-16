import { useState } from 'react';
import { fmtR, fmtSigned, signClass } from '../close/fmt.js';

export const DENOMS = [500, 200, 100, 50, 20, 10];
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
export const roman = (n) => ROMAN[n - 1] || String(n);
const time = (t) => new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const localNow = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const sumTotal = (cs) => Math.round(cs.reduce((a, c) => a + c.total, 0) * 100) / 100;

// The notes of one or several collections as a table: one row per note value, one column per collection.
export function NotesTable({ collections }) {
  const cs = collections, many = cs.length > 1;
  const cnt = (c, d) => (c.notes && c.notes[d]) || 0;
  const rows = DENOMS.filter((d) => cs.some((c) => cnt(c, d)));
  return (
    <table className="notestbl">
      <thead><tr><th>Note</th>{cs.map((c) => <th key={c.id}>{many ? roman(c.seq) : 'Count'}</th>)}{many && <th>Total</th>}</tr></thead>
      <tbody>
        {rows.map((d) => <tr key={d}><td>₹{d}</td>{cs.map((c) => <td key={c.id}>{cnt(c, d) || '-'}</td>)}{many && <td><b>{cs.reduce((a, c) => a + cnt(c, d), 0)}</b></td>}</tr>)}
        {cs.some((c) => c.other > 0) && <tr><td>Other ₹</td>{cs.map((c) => <td key={c.id}>{c.other > 0 ? c.other : '-'}</td>)}{many && <td><b>{cs.reduce((a, c) => a + (c.other || 0), 0)}</b></td>}</tr>}
        <tr className="nt-total"><td>Total</td>{cs.map((c) => <td key={c.id}>{fmtR(c.total)}</td>)}{many && <td>{fmtR(sumTotal(cs))}</td>}</tr>
        <tr className="nt-time"><td>When</td>{cs.map((c) => <td key={c.id}>{time(c.collected_at || c.created_at)}</td>)}{many && <td />}</tr>
      </tbody>
    </table>
  );
}

// An amount that shows its note-by-note table when the pointer rests on it (tap on a phone)
function Hover({ collections, children }) {
  const [on, setOn] = useState(false);
  if (!collections.length) return children;
  return (
    <span className="hov" onMouseEnter={() => setOn(true)} onMouseLeave={() => setOn(false)} onFocus={() => setOn(true)} onBlur={() => setOn(false)} onClick={() => setOn((v) => !v)} tabIndex={0}>
      {children}
      {on && <span className="pop" role="tooltip"><NotesTable collections={collections} /></span>}
    </span>
  );
}

// Count the notes of one collection (500, 200, 100, 50, 20, 10) and add loose money if there is any. Type a number and press Enter to go to the next box.
export function CollectForm({ remaining, busy, onSave, onCancel }) {
  const [n, setN] = useState({});
  const [other, setOther] = useState('');
  const [note, setNote] = useState('');
  const [when, setWhen] = useState(localNow);              // when the cash was really taken (change it for a late entry)
  const set = (d, v) => setN((x) => ({ ...x, [d]: Math.max(0, Math.min(9999, Math.floor(Number(String(v).replace(/\D/g, '')) || 0))) }));
  const total = DENOMS.reduce((a, d) => a + d * (n[d] || 0), 0) + (Number(other) || 0);
  const save = () => { if (busy || !(total > 0)) return; onSave({ notes: Object.fromEntries(DENOMS.filter((d) => n[d]).map((d) => [d, n[d]])), other: Number(other) || 0, note, collected_at: when ? new Date(when).toISOString() : undefined }); };
  // Enter = next box; Enter in the last box = save
  const next = (e) => {
    const el = e.target;
    if (e.key !== 'Enter' || el.tagName !== 'INPUT') return;
    e.preventDefault();
    const all = [...e.currentTarget.querySelectorAll('input')], i = all.indexOf(el);
    if (i < all.length - 1 && el.getAttribute('aria-label') !== 'Note') { all[i + 1].focus(); if (all[i + 1].select) all[i + 1].select(); } else save();
  };

  return (
    <div className="cform" onKeyDown={next}>
      <div className="cgrid">
        {DENOMS.map((d, i) => (
          <div key={d} className="crow"><b>₹{d}</b>
            <input autoFocus={i === 0} inputMode="numeric" aria-label={`${d} notes`} value={n[d] ? n[d] : ''} placeholder="0" onChange={(e) => set(d, e.target.value)} onFocus={(e) => e.target.select()} />
            <span className="camt">{n[d] ? fmtR(d * n[d]) : ''}</span></div>))}
        <div className="crow"><b>Other ₹</b><input className="cother" inputMode="decimal" aria-label="Other amount" placeholder="coins, loose or a total" value={other} onChange={(e) => setOther(e.target.value)} /><span /></div>
      </div>
      <input className="cnote" aria-label="Note" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <label className="cwhen"><span>Collected on</span><input type="datetime-local" value={when} max={localNow()} onChange={(e) => setWhen(e.target.value)} /></label>
      <div className="ctotal"><span>This collection</span><b>{fmtR(total)}</b></div>
      <div className="row">
        <button className="primary" disabled={busy || !(total > 0)} onClick={save}>{busy ? 'Saving…' : 'Save collection'}</button>
        <button type="button" onClick={onCancel}>Cancel</button>
        {remaining > 0 && <button type="button" className="mini" onClick={() => setOther(String(Math.round(remaining * 100) / 100))}>= remaining {fmtR(remaining)}</button>}
      </div>
    </div>
  );
}

// One person: Needed, Collection 1, Collection 2 … (amount and time; the notes show on hover), and the Net.
export function WorkerBlock({ name, extra, needed: neededIn, collections, locked, busy, onAdd, onDel }) {
  const [open, setOpen] = useState(false);
  const needed = extra ? null : neededIn;                         // someone who was not on duty has nothing to hand in
  const sum = sumTotal(collections);
  const net = needed == null ? null : Math.round((sum - needed) * 100) / 100;
  return (
    <div className={'tw' + (open ? ' open' : '')}>
      <div className="tw-name">{name}</div>
      {extra && <small className="muted">Paid in · was not on duty this shift</small>}
      {needed != null && <div className="tw-line"><span>Needed</span><b>{fmtR(needed)}</b></div>}
      {collections.map((c, i) => (
        <div key={c.id} className="tw-line coll">
          <span>Collection {i + 1}</span>
          <span className="cval"><Hover collections={[c]}><b className="hv">{fmtR(c.total)}</b></Hover><small className="muted">{time(c.collected_at || c.created_at)}{c.note ? ` · “${c.note}”` : ''}</small>
            {!locked && <button className="ac-x" type="button" aria-label={`Remove collection ${i + 1} of ${name}`} onClick={() => window.confirm(`Remove collection ${i + 1} (${fmtR(c.total)}) of ${name}?`) && onDel(c)}>✕</button>}</span>
        </div>))}
      {collections.length > 1 && <div className="tw-line sub"><span>Total collected</span><Hover collections={collections}><b className="hv">{fmtR(sum)}</b></Hover></div>}
      {needed != null && <div className="tw-line net"><span>Net</span><b className={net == null || !collections.length ? '' : signClass(net)}>{collections.length ? fmtSigned(net) : '—'}</b></div>}
      {!locked && (open
        ? <CollectForm busy={busy} remaining={needed != null ? needed - sum : 0} onCancel={() => setOpen(false)} onSave={async (v) => { if (await onAdd(name, v)) setOpen(false); }} />
        : <button type="button" className="addcoll" onClick={() => setOpen(true)}>＋ Add collection {collections.length + 1}</button>)}
    </div>
  );
}

// Someone who paid in but is not listed (for example a person who covered a few hours): the name first, then the notes
export function AnotherPerson({ busy, onAdd }) {
  const [open, setOpen] = useState(false), [who, setWho] = useState(''), [ready, setReady] = useState(false);
  const reset = () => { setOpen(false); setReady(false); setWho(''); };
  if (!open) return <button type="button" className="addcoll" onClick={() => setOpen(true)}>＋ Collection from someone else</button>;
  return (
    <div className="tw open">
      {!ready ? (
        <>
          <input className="cnote" aria-label="Name" placeholder="Name of the person" value={who} onChange={(e) => setWho(e.target.value)} autoFocus onKeyDown={(e) => { if (e.key === 'Enter' && who.trim().length > 1) setReady(true); }} />
          <div className="row"><button className="primary" disabled={who.trim().length < 2} onClick={() => setReady(true)}>Next</button><button type="button" onClick={reset}>Cancel</button></div>
        </>
      ) : (
        <>
          <div className="tw-name">{who.trim()}</div>
          <CollectForm busy={busy} remaining={0} onCancel={reset} onSave={async (v) => { if (await onAdd(who.trim(), v)) reset(); }} />
        </>)}
    </div>
  );
}
