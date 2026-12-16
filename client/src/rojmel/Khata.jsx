import { useCallback, useEffect, useState } from 'react';
import { rj } from './rapi.js';
import { t, typeLabel, getLang } from './i18n.js';
import { inr, niceDate, newId, engineCtx, group } from './fmt.js';
import { qPut, flush, qAll } from './queue.js';
import { postEntry, RojmelError } from '../../shared/rojmelEngine.js';
import DeleteDialog from './Delete.jsx';
import Icon from './Icon.jsx';
import { shrink } from './photo.js';

// Khata: the same layout as the credit page of the petrol pump app (tiles, search + Owing/All, people rows with avatars, a record box, a ledger table with hideable columns)
const COLORS = ['#1e3a8a', '#0f766e', '#b45309', '#7c3aed', '#be123c', '#0369a1', '#4d7c0f', '#a21caf'];
export function Avatar({ name, size = 44, src }) {
  if (src) return <img className="rj-av" src={src} alt="" style={{ width: size, height: size, objectFit: 'cover' }} />;
  const h = [...String(name)].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7);
  return <span className="rj-av" style={{ width: size, height: size, background: COLORS[h % COLORS.length], fontSize: size * 0.42 }} aria-hidden="true">{String(name).trim().charAt(0).toUpperCase()}</span>;
}
const COLS = [['desc', 'details'], ['mode', 'mode'], ['by', 'by_who'], ['debit', 'debit'], ['credit', 'credit'], ['bal', 'baaki']];
const isParty = (a) => ['customer', 'supplier', 'staff'].includes(a.kind);
const isHead = (a) => ['expense', 'income', 'owner', 'loan'].includes(a.kind) && !a.key;   // heads like Tea and snacks have a ledger too
const get = (a) => (a.nature === 'asset' ? Number(a.balance) : -Number(a.balance));            // positive = they owe us

function PartyForm({ party, onClose, onSaved }) {
  const [f, setF] = useState({ name: party?.name || '', phone: party?.phone || '', kind: party?.kind || 'customer', opening: '', note: party?.note || '' }); const [photo, setPhoto] = useState(party?.photo || ''); const [changed, setChanged] = useState(false);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const KINDS = [['customer', 'customer'], ['supplier', 'supplier'], ['staff', 'staff_acc'], ['expense', 'head']];
  const pickPhoto = async (e) => { const file = e.target.files?.[0]; if (!file) return; try { setPhoto(await shrink(file, 220, 40000)); setChanged(true); } catch { setErr(t('save_failed')); } };
  async function save(force) {
    setErr(''); setBusy(true);
    try {
      if (party) await rj('account_edit', {}, { id: party.id, name: f.name, phone: f.phone, note: f.note, active: true, ...(changed ? { photo_url: photo } : {}) });
      else await rj('account_add', {}, { ...f, photo_url: photo || undefined, force: !!force });
      onSaved();
    } catch (e) { if (e.code === 'similar' && window.confirm(e.message + String.fromCharCode(10) + t('add_anyway') + '?')) return save(true); setErr(e.message); setBusy(false); }
  }
  return (
    <div className="rj-modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rj-sheet" onKeyDown={(e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); save(false); } }}>
        <div className="rj-sheet-h"><b>{party ? t('edit_party') : t('add_party')}</b><button className="rj-x" onClick={onClose} aria-label={t('close')}>×</button></div>
        <div className="rj-photorow">
          <label className="rj-photobtn" title={t('add_photo')}>{photo ? <img src={photo} alt="" /> : <Icon n="camera" size={22} />}<input type="file" accept="image/*" data-testid="party-photo" onChange={pickPhoto} /></label>
          <div className="rj-photohint">{photo ? <button type="button" className="rj-link" onClick={() => { setPhoto(''); setChanged(true); }}>{t('remove_photo')}</button> : <span className="rj-muted">{t('add_photo')} ({t('optional')})</span>}</div>
        </div>
        {!party && <div className="rj-seg full">{KINDS.map(([k, l]) => <button key={k} type="button" data-testid={'pk-' + k} className={f.kind === k ? 'on' : ''} onClick={() => set('kind', k)}>{t(l)}</button>)}</div>}
        <label>{t('name')}<input autoFocus data-testid="party-name" value={f.name} onChange={(e) => set('name', e.target.value)} /></label>
        {(party ? isParty(party) : f.kind !== 'expense') && <label>{t('phone')}<input inputMode="tel" data-testid="party-phone" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></label>}
        <label>{t('note')} ({t('optional')})<input data-testid="party-note" maxLength={300} value={f.note} onChange={(e) => set('note', e.target.value)} /></label>
        {!party && f.kind !== 'expense' && <label>{f.kind === 'supplier' ? t('i_owe_now') : t('they_owe_now')}<input inputMode="decimal" data-testid="party-opening" placeholder="0" value={group(f.opening)} onChange={(e) => set('opening', e.target.value.replace(/[^0-9.]/g, ''))} /></label>}
        {err && <p className="rj-err" role="alert">{err}</p>}
        <button className="rj-btn pri big" disabled={busy || !f.name.trim()} data-testid="party-save" onClick={() => save(false)}>{t('save')}</button>
      </div>
    </div>
  );
}

function Detail({ id, ctx, onBack }) {
  const { role, accounts, today } = ctx;
  const [d, setD] = useState(null); const [err, setErr] = useState(''); const [del, setDel] = useState(null); const [edit, setEdit] = useState(false); const [pick, setPick] = useState(false);
  const [hide, setHide] = useState(() => { try { const h = JSON.parse(localStorage.getItem('rojmel-khata-hide')); return Array.isArray(h) ? h : []; } catch { return []; } });
  const [mode, setMode] = useState(0); const [amt, setAmt] = useState(''); const [pay, setPay] = useState('cash'); const [note, setNote] = useState(''); const [date, setDate] = useState(today); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const toggleCol = (k) => setHide((h) => { const n = h.includes(k) ? h.filter((x) => x !== k) : [...h, k]; try { localStorage.setItem('rojmel-khata-hide', JSON.stringify(n)); } catch { /* ignore */ } return n; });
  const load = useCallback(() => rj('statement', { party: id }).then(setD).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <div className="rj-card">{err ? <p className="rj-err">{err}</p> : <p className="rj-muted">{t('loading')}</p>}</div>;
  const p = d.party, kind = p.kind;
  // what can be recorded for this party: [type, label, takes a payment mode]
  // first = R (received), second = G (given)
  const head = !['customer', 'supplier', 'staff'].includes(kind);
  const MODES = head ? [['expense', 'paisa_diya', true]] : kind === 'supplier' ? [['credit_purchase', 'maal_udhar', false], ['supplier_pay', 'paisa_diya', true]] : kind === 'staff' ? [['collect', 'advance_back', true], ['staff_advance', 'advance_given', false]] : [['collect', 'paisa_mila', true], ['credit_sale', 'udhar_diya', false]];
  const [type, , takesMode] = MODES[mode];
  const bal = Number(d.balance), get_ = d.direction === 'to_get', give = d.direction === 'to_give';
  const on = (k) => !hide.includes(k);

  async function save(e) {
    e.preventDefault(); setErr(''); setMsg(''); setBusy(true);
    try {
      const input = { id: newId(), type, amount: amt, date, mode: takesMode ? pay : 'cash', party_id: p.id, note: note.trim() || undefined };
      postEntry(input, engineCtx(accounts));
      await qPut(input); await flush();
      const left = (await qAll()).find((x) => x.id === input.id);
      if (left?.status === 'failed') { setErr(left.error); } else { setAmt(''); setNote(''); setMsg(left ? t('sync_pending') : t('saved')); }
      load(); ctx.reloadAccounts();
    } catch (x) { setErr(x instanceof RojmelError ? x.message : x.message); } finally { setBusy(false); }
  }
  const d8 = (s) => niceDate(s, getLang()).replace(/^\w+, /, '');
  const canDel = role === 'owner' || role === 'manager';
  return (
    <div className="rj-card">
      <button className="rj-back" onClick={onBack}><Icon n="back" />{t('back')}</button>
      <div className="rj-picked-h"><Avatar name={p.name} size={72} src={p.photo} /><div style={{ flex: 1, minWidth: 0 }}><h3 className="rj-big">{p.name}</h3><small className="rj-muted">{[head ? t('heads') : t(kind === 'staff' ? 'staff_acc' : kind), p.phone].filter(Boolean).join(' · ')}</small>{p.note && <small className="rj-partynote">{p.note}</small>}</div>{!head && <button className="rj-btn" onClick={() => setEdit(true)} aria-label={t('edit')}><Icon n="edit" /></button>}</div>
      <h2 className={'rj-headline ' + (head ? '' : get_ ? 'neg' : give ? 'pos' : '')} data-testid="party-balance">{head ? t('spent') + ' ' : get_ ? t('you_get') + ' ' : give ? t('you_give') + ' ' : t('settled') + ' '}{inr(Math.abs(bal).toFixed(2))}</h2>

      {(!head || kind === 'expense') && <form className="rj-record line" onSubmit={save}>
        <div className="rj-recrow">
          <div className="rj-seg rg" role="group" aria-label="R / G">{MODES.map(([ty, lab], i) => { const gv = head || i === 1; return <button type="button" key={ty} title={t(lab)} data-testid={'rec-' + ty} className={(gv ? 'g' : 'r') + (mode === i ? ' on' : '')} onClick={() => setMode(i)}>{gv ? 'G' : 'R'}</button>; })}</div>
          <input required className="rj-recamt" inputMode="decimal" data-testid="rec-amount" placeholder={t('amount')} value={group(amt)} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ''))} aria-label={t('amount')} />
          {takesMode && <div className="rj-seg sm" role="group" aria-label="C / U / B">{[['cash', 'C'], ['upi', 'U'], ['bank', 'B']].map(([m, l]) => <button type="button" key={m} title={t(m)} className={pay === m ? 'on' : ''} onClick={() => setPay(m)}>{l}</button>)}</div>}
          <input className="rj-recnote" placeholder={t('note') + ' (' + t('optional') + ')'} value={note} onChange={(e) => setNote(e.target.value)} aria-label={t('note')} />
          <label className="rj-datechip" title={t('date')}><Icon n="cal" />{date === today ? t('today') : date}<input type="date" value={date} max="2100-01-01" onChange={(e) => e.target.value && setDate(e.target.value)} aria-label={t('date')} /></label>
          <button className="rj-btn pri" disabled={busy || !(Number(amt) > 0)} data-testid="rec-save">{t('save')}</button>
        </div>
        <small className={'rj-recwhat ' + (mode === 0 && !head ? 'r' : 'g')}>{t(MODES[mode][1])}</small>
        {err && <p className="rj-err" role="alert">{err}</p>}{msg && <p className="rj-ok">{msg}</p>}
      </form>}

      {!d.entries.length ? <p className="rj-muted">{t('nothing_yet')}</p> : (
        <>
          <div className="rj-colpick"><button className="rj-btn sm" onClick={() => setPick(!pick)}>{t('columns')} {pick ? '▴' : '▾'}{hide.length ? ` · ${hide.length} ${t('hidden')}` : ''}</button>
            {pick && <div className="rj-chips">{COLS.map(([k, l]) => <button key={k} type="button" className={'rj-chip' + (on(k) ? ' on' : '')} onClick={() => toggleCol(k)}>{on(k) && <Icon n="check" size={12} />} {t(l)}</button>)}{hide.length > 0 && <button type="button" className="rj-link" onClick={() => { setHide([]); try { localStorage.removeItem('rojmel-khata-hide'); } catch { /* ignore */ } }}>{t('show_all')}</button>}</div>}</div>
          <div className="rj-scroll"><table className="rj-tbl rj-ledger" data-testid="khata-table"><thead><tr><th>{t('date')}</th>{on('desc') && <th>{t('details')}</th>}{on('mode') && <th>{t('mode')}</th>}{on('by') && <th>{t('by_who')}</th>}{on('debit') && <th className="n">{t('debit')}</th>}{on('credit') && <th className="n">{t('credit')}</th>}{on('bal') && <th className="n">{t('baaki')}</th>}<th /></tr></thead>
            <tbody>
              <tr className="rj-op"><td colSpan={1 + ['desc', 'mode', 'by'].filter(on).length + ['debit', 'credit'].filter(on).length}>{t('pichli_short')}</td>{on('bal') && <td className="n">{inr(p.opening, { symbol: false })}</td>}<td /></tr>
              {d.entries.map((e) => (
                <tr key={e.id + e.date} className={e.reversed || e.reversal ? 'void' : ''}>
                  <td className="nw"><b>{d8(e.date)}</b></td>
                  {on('desc') && <td>{typeLabel(e.type)}{e.note ? <small> {e.note}</small> : null}{e.reversed ? <small className="r"> {t('reversed')}</small> : null}</td>}
                  {on('mode') && <td>{e.mode ? t(e.mode) : '—'}</td>}
                  {on('by') && <td>{e.by || '—'}</td>}
                  {on('debit') && <td className="n r">{Number(e.debit) ? inr(e.debit, { symbol: false }) : ''}</td>}
                  {on('credit') && <td className="n g">{Number(e.credit) ? inr(e.credit, { symbol: false }) : ''}</td>}
                  {on('bal') && <td className="n"><b>{inr(e.balance, { symbol: false })}</b></td>}
                  <td className="n">{canDel && !e.reversal && <button className="rj-btn sm danger" aria-label={t('delete')} data-testid="row-delete" onClick={() => setDel(e)}><Icon n="trash" /></button>}</td>
                </tr>))}
            </tbody></table>
            <small className="rj-muted">{t('khata_legend')}</small></div>
        </>)}
      {del && <DeleteDialog id={del.id} title={`${typeLabel(del.type)} · ${inr(Number(del.debit) || Number(del.credit))}`} role={role} hasPin={ctx.me.business.has_delete_pin} reloadMe={ctx.reloadMe} onClose={() => setDel(null)} onDone={() => { setDel(null); load(); ctx.reloadAccounts(); }} />}
      {edit && <PartyForm party={{ id: p.id, name: p.name, phone: p.phone, kind, photo: p.photo, note: p.note }} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); load(); ctx.reloadAccounts(); }} />}
    </div>
  );
}

export default function Khata({ ctx }) {
  const [open, setOpen] = useState(ctx.partyId || null); const [q, setQ] = useState(''); const [owing, setOwing] = useState(false); const [grp, setGrp] = useState('all'); const [form, setForm] = useState(false);
  if (open) return <Detail id={open} ctx={ctx} onBack={() => { ctx.reloadAccounts(); if (ctx.partyId) ctx.leaveParty(); else setOpen(null); }} />;
  const everyone = ctx.accounts.filter((a) => a.active && (isParty(a) || isHead(a)));
  const all = everyone.filter(isParty);                                                    // the tiles count people only
  const inGrp = (a) => grp === 'all' || (grp === 'head' ? !isParty(a) : a.kind === grp);
  const shown = everyone.filter((a) => inGrp(a) && (!owing || Number(a.balance) !== 0) && (a.name + (a.phone || '')).toLowerCase().includes(q.toLowerCase())).sort((a, b) => Math.abs(isParty(b) ? get(b) : Number(b.balance)) - Math.abs(isParty(a) ? get(a) : Number(a.balance)));
  const toGet = all.filter((a) => get(a) > 0).reduce((s, a) => s + get(a), 0), toGive = -all.filter((a) => get(a) < 0).reduce((s, a) => s + get(a), 0);
  return (
    <div className="rj-khata">
      <div className="rj-tiles">
        <div className="rj-card rj-tile debt"><small>{t('to_get')}</small><b data-testid="tile-get">{inr(toGet.toFixed(2), { decimals: false })}</b><small>{all.filter((a) => get(a) > 0).length} {t('parties')}</small></div>
        <div className="rj-card rj-tile paid"><small>{t('to_give')}</small><b data-testid="tile-give">{inr(toGive.toFixed(2), { decimals: false })}</b><small>{all.filter((a) => get(a) < 0).length} {t('parties')}</small></div>
        <div className="rj-card rj-tile"><small>{t('parties')}</small><b>{all.length}</b></div>
      </div>
      <div className="rj-card">
        <div className="rj-searchrow"><input className="rj-search" type="search" placeholder={t('search_party')} value={q} onChange={(e) => setQ(e.target.value)} data-testid="khata-search" /><button className="rj-btn pri" data-testid="add-party" onClick={() => setForm(true)}>+ {t('add_party')}</button></div>
        <div className="rj-chips">{[['all', t('all')], ['customer', t('customer')], ['supplier', t('supplier')], ['staff', t('staff_acc')], ['head', t('heads')]].map(([k, l]) => <button type="button" key={k} data-testid={'grp-' + k} className={'rj-chip' + (grp === k ? ' on' : '')} onClick={() => setGrp(k)}>{l}</button>)}</div>
        <div className="rj-seg sm"><button className={owing ? 'on' : ''} onClick={() => setOwing(true)}>{t('owing')}</button><button className={!owing ? 'on' : ''} onClick={() => setOwing(false)}>{t('all')}</button></div>
        {shown.length > 0 && <div className="rj-pgrid">{shown.map((a) => { const hd = !isParty(a); const g = hd ? Number(a.balance) : get(a); return (
          <button key={a.id} className="rj-pcard" data-testid={'party-' + a.id} onClick={() => setOpen(a.id)}>
            <Avatar name={a.name} size={64} src={a.photo} />
            <b className="nm">{a.name}</b>
            <span className={'tot ' + (hd ? '' : g > 0 ? 'neg' : g < 0 ? 'pos' : 'muted')}>{g === 0 ? (hd ? '0' : t('settled')) : inr(Math.abs(g).toFixed(2), { decimals: false })}</span>
            <small>{hd ? (g === 0 ? t('heads') : t('spent')) : g > 0 ? t('to_get') : g < 0 ? t('to_give') : (a.kind === 'staff' ? t('staff_acc') : t(a.kind))}</small>
          </button>); })}</div>}
        {!shown.length && <div className="rj-emptyst"><b><Icon n="khata" size={32} /></b>{owing && all.length ? t('nobody_owes') : t('no_parties_yet')}<button className="rj-btn pri" onClick={() => setForm(true)}>+ {t('add_party')}</button></div>}
      </div>
      {form && <PartyForm onClose={() => setForm(false)} onSaved={() => { setForm(false); ctx.reloadAccounts(); }} />}
    </div>
  );
}
