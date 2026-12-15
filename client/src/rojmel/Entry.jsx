import { useEffect, useRef, useState } from 'react';
import { rj, KIND } from './rapi.js';

// Add or edit one entry. `preset` pre-fills kind / party / date.
export default function Entry({ entry, preset = {}, heads = [], parties, today, onClose, onSaved, onPartyAdded }) {
  const edit = !!entry;
  const [f, setF] = useState(() => entry ? { kind: entry.kind, amount: String(entry.amount), date: entry.date, mode: entry.mode, head: entry.head || '', party_id: entry.party_id || '', note: entry.note || '' }
    : { kind: preset.kind || 'in', amount: '', date: preset.date || today, mode: 'cash', head: '', party_id: preset.party_id || '', note: '' });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [np, setNp] = useState(null);
  const amt = useRef(null);
  useEffect(() => { amt.current?.focus(); }, []);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const credit = f.kind === 'given' || f.kind === 'taken';

  async function addParty() {
    if (!np?.name?.trim()) return;
    try { const r = await rj('party_add', {}, { name: np.name, kind: 'customer' }); await onPartyAdded?.(); set('party_id', r.id); setNp(null); }
    catch (e) { setErr(e.message); }
  }
  async function save(again) {
    setErr(''); setBusy(true);
    try {
      await rj(edit ? 'edit' : 'add', {}, { ...f, id: entry?.id, party_id: f.party_id || null });
      if (again) { setF((x) => ({ ...x, amount: '', note: '' })); amt.current?.focus(); onSaved(false); } else onSaved(true);
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  async function cancelEntry() {
    const reason = window.prompt('Why is this entry being cancelled? (optional)', ''); if (reason === null) return;
    try { await rj('void', {}, { id: entry.id, reason }); onSaved(true); } catch (e) { setErr(e.message); }
  }
  const enter = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'date') { e.preventDefault(); save(false); } };

  return (
    <div className="rj-modal" role="dialog" aria-modal="true" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rj-sheet" onKeyDown={enter}>
        <div className="rj-sheet-h"><b>{edit ? 'Edit entry' : 'New entry'}</b><button className="rj-x" onClick={onClose} aria-label="Close">×</button></div>
        <div className="rj-seg">
          {['in', 'out', 'given', 'taken'].map((k) => <button key={k} className={(f.kind === k ? 'on ' : '') + 'k-' + k} onClick={() => set('kind', k)}>{KIND[k]}</button>)}
        </div>
        {credit && <p className="rj-hint">{f.kind === 'given' ? 'Goods or services given on credit: the party now owes you. No cash moves today.' : 'Goods or services taken on credit: you now owe the party. No cash moves today.'}</p>}
        <label>Amount<input ref={amt} className="rj-amt" inputMode="decimal" placeholder="0" value={f.amount} onChange={(e) => set('amount', e.target.value.replace(/[^0-9.]/g, ''))} /></label>
        <div className="rj-two">
          <label>Date<input type="date" value={f.date} max="2100-01-01" onChange={(e) => set('date', e.target.value)} /></label>
          {!credit && <div><span className="rj-lab">Paid through</span><div className="rj-seg sm">{['cash', 'bank'].map((m) => <button key={m} className={f.mode === m ? 'on' : ''} onClick={() => set('mode', m)}>{m === 'cash' ? 'Cash' : 'Bank / UPI'}</button>)}</div></div>}
        </div>
        <label>{credit ? 'Party' : 'Party (optional)'}
          {np ? (
            <span className="rj-newparty"><input autoFocus placeholder="New party name" value={np.name} onChange={(e) => setNp({ ...np, name: e.target.value })} />
              <button type="button" className="rj-btn pri" onClick={addParty}>Add</button><button type="button" className="rj-btn" onClick={() => setNp(null)}>×</button></span>
          ) : (
            <select value={f.party_id} onChange={(e) => e.target.value === '+' ? setNp({ name: '' }) : set('party_id', e.target.value)}>
              <option value="">{credit ? 'Choose a party' : 'No party'}</option>
              {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              <option value="+">＋ New party…</option>
            </select>)}
        </label>
        {!credit && <label>Head<input list="rj-heads" placeholder="Sales, Expenses, Salary…" value={f.head} onChange={(e) => set('head', e.target.value)} /><datalist id="rj-heads">{heads.map((h) => <option key={h} value={h} />)}</datalist></label>}
        <label>Note<input placeholder="Details (optional)" value={f.note} onChange={(e) => set('note', e.target.value)} /></label>
        {err && <p className="rj-err">{err}</p>}
        <div className="rj-actions">
          {edit && <button className="rj-btn danger" onClick={cancelEntry}>Cancel entry</button>}
          {!edit && <button className="rj-btn" disabled={busy} onClick={() => save(true)}>Save & add another</button>}
          <button className="rj-btn pri" disabled={busy} onClick={() => save(false)}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}
