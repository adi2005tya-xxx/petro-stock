import { useCallback, useEffect, useState } from 'react';
import { rj, money, plain, short, KIND } from './rapi.js';
import Entry from './Entry.jsx';

function PartyForm({ p, onClose, onSaved }) {
  const [f, setF] = useState(p ? { name: p.name, phone: p.phone || '', kind: p.kind, opening: String(Math.abs(p.opening) || ''), note: p.note || '', archived: p.archived } : { name: '', phone: '', kind: 'customer', opening: '', note: '', archived: false });
  const [dir, setDir] = useState(p && p.opening < 0 ? 'give' : 'get'); const [err, setErr] = useState('');
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    const mag = Math.abs(Number(f.opening || 0));
    try { await rj(p ? 'party_edit' : 'party_add', {}, { ...f, id: p?.id, opening: dir === 'give' ? -mag : mag }); onSaved(); } catch (e) { setErr(e.message); }
  };
  return (
    <div className="rj-modal" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rj-sheet" onKeyDown={(e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') { e.preventDefault(); save(); } }}>
        <div className="rj-sheet-h"><b>{p ? 'Edit party' : 'New party'}</b><button className="rj-x" onClick={onClose}>×</button></div>
        <label>Name<input autoFocus value={f.name} onChange={(e) => set('name', e.target.value)} /></label>
        <div className="rj-two">
          <label>Phone<input inputMode="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></label>
          <label>Type<select value={f.kind} onChange={(e) => set('kind', e.target.value)}><option value="customer">Customer</option><option value="supplier">Supplier</option><option value="other">Other</option></select></label>
        </div>
        <span className="rj-lab">Balance already pending before you started</span>
        <div className="rj-two"><input inputMode="decimal" placeholder="0" value={f.opening} onChange={(e) => set('opening', e.target.value.replace(/[^0-9.]/g, ''))} />
          <div className="rj-seg sm"><button className={dir === 'get' ? 'on k-in' : ''} onClick={() => setDir('get')}>To get</button><button className={dir === 'give' ? 'on k-out' : ''} onClick={() => setDir('give')}>To give</button></div></div>
        <label>Note<input value={f.note} onChange={(e) => set('note', e.target.value)} /></label>
        {p && <label className="rj-check"><input type="checkbox" checked={f.archived} onChange={(e) => set('archived', e.target.checked)} /> Hide this party (closed account)</label>}
        {err && <p className="rj-err">{err}</p>}
        <div className="rj-actions"><button className="rj-btn pri" onClick={save}>Save</button></div>
      </div>
    </div>
  );
}

function Statement({ id, ctx, onBack }) {
  const [d, setD] = useState(null); const [err, setErr] = useState(''); const [sheet, setSheet] = useState(null); const [edit, setEdit] = useState(false);
  const load = useCallback(() => rj('statement', { party: id }).then(setD).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <div className="rj-card">{err ? <p className="rj-err">{err}</p> : <p className="rj-muted">Loading…</p>}</div>;
  const p = d.party, owes = d.balance > 0, even = d.balance === 0;
  const plus = (e) => e.kind === 'given' || e.kind === 'out';
  return (
    <>
      <button className="rj-back" onClick={onBack}>‹ All parties</button>
      <div className="rj-card rj-party-h">
        <div><b className="rj-big">{p.name}</b><small className="rj-muted">{[p.kind, p.phone, p.note].filter(Boolean).join(' · ')}</small></div>
        <div className={'rj-balbig ' + (even ? '' : owes ? 'get' : 'give')}><small>{even ? 'Settled' : owes ? 'You will get' : 'You will give'}</small><b>{money(Math.abs(d.balance))}</b></div>
      </div>
      <div className="rj-addbar">
        <button className="rj-btn in" onClick={() => setSheet({ preset: { kind: 'in', party_id: id } })}>＋ Received</button>
        <button className="rj-btn out" onClick={() => setSheet({ preset: { kind: 'out', party_id: id } })}>＋ Paid</button>
        <button className="rj-btn" onClick={() => setSheet({ preset: { kind: 'given', party_id: id } })}>＋ Credit given</button>
        <button className="rj-btn" onClick={() => setSheet({ preset: { kind: 'taken', party_id: id } })}>＋ Credit taken</button>
        <button className="rj-btn" onClick={() => setEdit(true)}>Edit party</button>
      </div>
      <div className="rj-card rj-scroll">
        <table className="rj-tbl"><thead><tr><th>Date</th><th>Details</th><th className="n">Debit</th><th className="n">Credit</th><th className="n">Balance</th></tr></thead>
          <tbody>
            <tr className="rj-op"><td colSpan="4">Opening balance</td><td className="n">{plain(d.opening)}</td></tr>
            {d.entries.map((e) => (
              <tr key={e.id} className={e.voided ? 'void' : ''} onClick={() => !e.voided && setSheet({ entry: { ...e, party_id: id } })}>
                <td>{short(e.date)}</td>
                <td>{KIND[e.kind]}{e.head ? ' · ' + e.head : ''}{e.note ? <small> {e.note}</small> : null}{e.voided ? <small> cancelled</small> : null}</td>
                <td className="n r">{plus(e) ? plain(e.amount) : ''}</td><td className="n g">{!plus(e) ? plain(e.amount) : ''}</td><td className="n"><b>{plain(e.balance)}</b></td>
              </tr>))}
            {!d.entries.length && <tr><td colSpan="5" className="rj-muted">No entries yet</td></tr>}
          </tbody></table>
        <p className="rj-hint">Debit = the party owes you more (credit given, or you paid them). Credit = the party owes you less (they paid you, or you took credit).</p>
      </div>
      {sheet && <Entry {...sheet} heads={ctx.heads} parties={ctx.parties} today={ctx.today} onClose={() => setSheet(null)} onPartyAdded={ctx.reloadParties}
        onSaved={(close) => { if (close) setSheet(null); load(); ctx.reloadParties(); }} />}
      {edit && <PartyForm p={p} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); load(); ctx.reloadParties(); }} />}
    </>
  );
}

export default function Ledger({ ctx }) {
  const [list, setList] = useState(null); const [err, setErr] = useState(''); const [q, setQ] = useState(''); const [open, setOpen] = useState(null); const [form, setForm] = useState(false); const [arch, setArch] = useState(false);
  const load = useCallback(() => rj('parties', arch ? { archived: '1' } : {}).then((x) => setList(x.parties)).catch((e) => setErr(e.message)), [arch]);
  useEffect(() => { load(); }, [load]);
  if (open) return <Statement id={open} ctx={ctx} onBack={() => { setOpen(null); load(); }} />;
  if (!list) return <div className="rj-card">{err ? <p className="rj-err">{err}</p> : <p className="rj-muted">Loading…</p>}</div>;
  const toGet = list.filter((p) => p.balance > 0).reduce((s, p) => s + p.balance, 0), toGive = -list.filter((p) => p.balance < 0).reduce((s, p) => s + p.balance, 0);
  const shown = list.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <div className="rj-bal">
        <div className="rj-card"><small>You will get</small><b className="g">{money(toGet)}</b></div>
        <div className="rj-card"><small>You will give</small><b className="r">{money(toGive)}</b></div>
      </div>
      <div className="rj-card">
        <div className="rj-searchrow"><input type="search" placeholder="Search a party" value={q} onChange={(e) => setQ(e.target.value)} /><button className="rj-btn pri" onClick={() => setForm(true)}>＋ Party</button></div>
        {!list.length && <p className="rj-muted rj-empty">No parties yet. Add the people you give credit to or buy from; their balance is kept here.</p>}
        {shown.map((p) => (
          <button key={p.id} className="rj-row" onClick={() => setOpen(p.id)}>
            <span className="rj-row-main"><b>{p.name}</b><small>{[p.kind, p.phone, p.last && 'last ' + short(p.last)].filter(Boolean).join(' · ')}</small></span>
            <span className={p.balance > 0 ? 'rj-amt-in' : p.balance < 0 ? 'rj-amt-out' : 'rj-muted'}>{p.balance === 0 ? 'Settled' : plain(Math.abs(p.balance)) + (p.balance > 0 ? ' to get' : ' to give')}</span>
          </button>))}
        <label className="rj-check"><input type="checkbox" checked={arch} onChange={(e) => setArch(e.target.checked)} /> Show hidden parties</label>
      </div>
      {form && <PartyForm onClose={() => setForm(false)} onSaved={() => { setForm(false); load(); ctx.reloadParties(); }} />}
    </>
  );
}
