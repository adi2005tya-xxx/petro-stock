import { useState } from 'react';
import { fmtR } from '../close/fmt.js';

export const DENOMS = [500, 200, 100, 50, 20, 10];
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
export const roman = (n) => ROMAN[n - 1] || String(n);
const time = (t) => new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const localNow = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const noteText = (c) => [...DENOMS.filter((d) => c.notes && c.notes[d]).map((d) => `${d}×${c.notes[d]}`), c.other ? `+₹${c.other}` : ''].filter(Boolean).join('  ');

// Count the notes of one collection (500, 200, 100, 50, 20, 10) and add loose money if there is any. The total adds itself up.
export function CollectForm({ remaining, busy, onSave, onCancel }) {
  const [n, setN] = useState({});
  const [other, setOther] = useState('');
  const [note, setNote] = useState('');
  const [when, setWhen] = useState(localNow);              // when the cash was really taken (change it for a late entry)
  const set = (d, v) => setN((x) => ({ ...x, [d]: Math.max(0, Math.min(9999, Math.floor(Number(v) || 0))) }));
  const total = DENOMS.reduce((a, d) => a + d * (n[d] || 0), 0) + (Number(other) || 0);
  return (
    <div className="cform">
      <div className="cgrid">
        {DENOMS.map((d) => (
          <div key={d} className="crow"><b>₹{d}</b>
            <span className="cstep"><button type="button" aria-label={`Fewer ${d} notes`} onClick={() => set(d, (n[d] || 0) - 1)}>−</button>
              <input inputMode="numeric" aria-label={`${d} notes`} value={n[d] ? n[d] : ''} placeholder="0" onChange={(e) => set(d, e.target.value)} />
              <button type="button" aria-label={`More ${d} notes`} onClick={() => set(d, (n[d] || 0) + 1)}>+</button></span>
            <span className="camt">{n[d] ? fmtR(d * n[d]) : ''}</span></div>))}
        <div className="crow"><b>Other ₹</b><input className="cother" inputMode="decimal" aria-label="Other amount" placeholder="coins, loose or a total" value={other} onChange={(e) => setOther(e.target.value)} /><span /></div>
      </div>
      <input className="cnote" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <label className="cwhen"><span>Collected on</span><input type="datetime-local" value={when} max={localNow()} onChange={(e) => setWhen(e.target.value)} /></label>
      <div className="ctotal"><span>This collection</span><b>{fmtR(total)}</b></div>
      <div className="row">
        <button className="primary" disabled={busy || !(total > 0)} onClick={() => onSave({ notes: Object.fromEntries(DENOMS.filter((d) => n[d]).map((d) => [d, n[d]])), other: Number(other) || 0, note, collected_at: when ? new Date(when).toISOString() : undefined })}>{busy ? 'Saving…' : 'Save collection'}</button>
        <button type="button" onClick={onCancel}>Cancel</button>
        {remaining > 0 && <button type="button" className="mini" onClick={() => setOther(String(Math.round(remaining * 100) / 100))}>= remaining {fmtR(remaining)}</button>}
      </div>
    </div>
  );
}

// One person: what is needed (when the shift is closed), every collection so far (i, ii, iii…), the total and the net.
export function WorkerBlock({ name, needed, collections, locked, busy, onAdd, onDel }) {
  const [open, setOpen] = useState(false);
  const sum = Math.round(collections.reduce((a, c) => a + c.total, 0) * 100) / 100;
  const net = needed == null ? null : Math.round((sum - needed) * 100) / 100;
  const netText = net == null ? '' : Math.abs(net) < 0.005 ? 'Matches' : net < 0 ? `Short ${fmtR(-net)}` : `Excess ${fmtR(net)}`;
  return (
    <div className="tw">
      <div className="tw-name">{name}</div>
      {needed != null && <div className="tw-line"><span>Needed</span><b>{fmtR(needed)}</b></div>}
      {collections.length > 0 && (
        <div className="insts">
          {collections.map((c) => (
            <div key={c.id} className="inst"><span className="iroman">{roman(c.seq)}</span>
              <span className="iamt">{fmtR(c.total)}</span>
              <span className="imeta">{time(c.collected_at || c.created_at)}{noteText(c) ? ' · ' + noteText(c) : ''}{c.note ? ` · “${c.note}”` : ''}</span>
              {!locked && <button className="ac-x" type="button" aria-label={`Remove collection ${roman(c.seq)} of ${name}`} onClick={() => window.confirm(`Remove collection ${roman(c.seq)} (${fmtR(c.total)}) of ${name}?`) && onDel(c)}>✕</button>}
            </div>))}
        </div>)}
      <div className="tw-line"><span>Collected</span><b>{collections.length ? fmtR(sum) : '—'}</b></div>
      {needed != null && <div className="tw-line net"><span>Net</span><b className={net == null || !collections.length ? '' : Math.abs(net) < 0.005 ? 'ok' : net < 0 ? 'short' : 'excess'}>{collections.length ? netText : '—'}</b></div>}
      {!locked && (open
        ? <CollectForm busy={busy} remaining={needed != null ? needed - sum : 0} onCancel={() => setOpen(false)} onSave={async (v) => { if (await onAdd(name, v)) setOpen(false); }} />
        : <button type="button" className="addcoll" onClick={() => setOpen(true)}>＋ Add collection{collections.length ? ' ' + roman(collections.length + 1) : ''}</button>)}
    </div>
  );
}

// Someone who paid in but is not listed (for example a person who covered a few hours)
export function AnotherPerson({ busy, onAdd }) {
  const [open, setOpen] = useState(false), [who, setWho] = useState('');
  if (!open) return <button type="button" className="addcoll" onClick={() => setOpen(true)}>＋ Collection from someone else</button>;
  return (
    <div className="tw"><input className="cnote" placeholder="Name" value={who} onChange={(e) => setWho(e.target.value)} />
      {who.trim().length > 1 && <CollectForm busy={busy} remaining={0} onCancel={() => setOpen(false)} onSave={async (v) => { if (await onAdd(who.trim(), v)) { setOpen(false); setWho(''); } }} />}
      {who.trim().length <= 1 && <button type="button" onClick={() => setOpen(false)}>Cancel</button>}</div>
  );
}
