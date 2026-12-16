import { useEffect, useMemo, useRef, useState } from 'react';
import Picker from './Picker.jsx';
import Icon from './Icon.jsx';
import { itemLabel } from './Recent.jsx';
import { t, typeLabel, getLang } from './i18n.js';
import { inr, newId, engineCtx, niceDate } from './fmt.js';
import { qPut, flush, qAll } from './queue.js';
import { rj } from './rapi.js';
import { TYPES, PARTY_KINDS, NOT_MONEY, MODES, postEntry, RojmelError, toPaise } from '../../shared/rojmelEngine.js';

const coarse = () => { try { return window.matchMedia('(pointer: coarse)').matches; } catch { return false; } };
const lastMode = () => { try { return localStorage.getItem('rojmel-mode') || 'cash'; } catch { return 'cash'; } };
const NEWKIND = { credit_sale: 'customer', credit_purchase: 'supplier', expense: 'expense', staff_advance: 'staff' };

// compress a bill photo on the phone before it is stored (a few tens of KB)
async function shrink(file) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const k = Math.min(1, 900 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src);
  let q = 0.6, out = c.toDataURL('image/jpeg', q); while (out.length > 180000 && q > 0.2) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
  return out;
}

export default function NewEntry({ ctx, preset = {}, inline = false, items = [], onClose, onSaved, onExpand, onSide, noFocus, compact }) {
  const { accounts, today, reloadAccounts, lines = [] } = ctx;
  const [type, setType] = useState(preset.type || 'generic');
  const [dir, setDir] = useState(preset.direction || (TYPES[preset.type || 'generic']?.dir === 'out' ? 'out' : 'in'));
  const [amount, setAmount] = useState(''); const [date, setDate] = useState(preset.date || today);
  const [mode, setMode] = useState(preset.mode || lastMode()); const [bank, setBank] = useState(''); const [party, setParty] = useState(preset.party_id || '');
  const [note, setNote] = useState(''); const [more, setMore] = useState(!!preset.mode && preset.mode !== 'cash'); const [photo, setPhoto] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [dupAsk, setDupAsk] = useState(false);
  const amt = useRef(null); const def = TYPES[type]; const [nb, setNb] = useState({ name: '', opening: '', account_no: '', ifsc: '', branch: '', more: false }); const [nbErr, setNbErr] = useState('');
  useEffect(() => { if (!noFocus) amt.current?.focus(); }, []);  // eslint-disable-line react-hooks/exhaustive-deps
  const banks = accounts.filter((a) => a.kind === 'bank' && a.active);
  const needBank = banks.length === 0;
  const moneyDir = def.dir === 'none' ? null : type === 'generic' ? dir : def.dir;
  const contra = type === 'bank_deposit' || type === 'bank_withdraw';
  const showMode = moneyDir && !def.cashOnly && !contra && !def.system;
  const kinds = def.party === 'any' ? NOT_MONEY : def.party ? PARTY_KINDS[def.party] : null;
  const label = type === 'generic' ? t('new_entry') : typeLabel(type);

  const flip = (d) => { if (moneyDir === d) return; setType('generic'); setDir(d); setParty(''); };
  const sel = accounts.find((a) => a.id === Number(party));
  const usual = useMemo(() => { if (!sel) return null; const u = sel.usage?.find((x) => x.type === type) || sel.usage?.[0]; return u?.last_amount || null; }, [sel, type]);
  const clean = (s) => s.replace(/[^0-9.]/g, '').replace(/^(\d*\.\d{0,2}).*$/, '$1').replace(/^\./, '0.');
  const press = (k) => setAmount((a) => (k === '<' ? a.slice(0, -1) : clean(a + k)));

  async function addBank() {                                                       // the bank is created right here: no redirect, the entry carries on
    setNbErr('');
    try { const r = await rj('account_add', {}, { kind: 'bank', name: nb.name, opening: nb.opening || undefined, account_no: nb.account_no, ifsc: nb.ifsc, branch: nb.branch, force: true }); await reloadAccounts(); setBank(r.id); setNb({ name: '', opening: '', account_no: '', ifsc: '', branch: '', more: false }); }
    catch (e) { setNbErr(e.message); }
  }
  // tapping a recent item fills the form
  const useItem = (i) => { setType(i.type); setDir(i.direction || (TYPES[i.type]?.dir === 'out' ? 'out' : 'in')); setParty(i.party_id || ''); if (i.mode) setMode(i.mode); amt.current?.focus(); };
  function build() {
    // a plain Aaya / Gaya with nobody chosen: Aaya is a cash sale (Bikri); Gaya goes to the Miscellaneous head
    let ty = type, pty = party;
    if (type === 'generic' && !party) {
      if (dir === 'in') ty = 'sale';
      else { const misc = accounts.find((a) => a.kind === 'expense' && a.active && /^miscellaneous$/i.test(a.name)); if (misc) { ty = 'expense'; pty = misc.id; } }
    } else if (type === 'generic') {                          // name the entry by what it is, so the recent list and the books read naturally (same accounting)
      const k = accounts.find((a) => a.id === Number(party))?.kind;
      if (dir === 'out' && k === 'expense') ty = 'expense'; else if (dir === 'in' && ['customer', 'supplier', 'staff', 'loan'].includes(k)) ty = 'collect';
      else if (dir === 'out' && ['customer', 'supplier'].includes(k)) ty = 'supplier_pay'; else if (dir === 'out' && k === 'staff') ty = 'staff_advance';
    }
    const input = { id: newId(), type: ty, direction: ty === 'generic' ? dir : undefined, amount, date, mode: showMode || contra ? (contra ? 'bank' : mode) : 'cash', bank_id: (mode !== 'cash' || contra) && bank ? Number(bank) : undefined, party_id: pty ? Number(pty) : undefined, note: note.trim() || undefined, photo_url: photo || undefined };
    postEntry(input, engineCtx(accounts));                                           // the same checks the server makes
    return input;
  }
  function dupe(input) {
    if (!input.party_id) return false;
    const now = Date.now(); return lines.some((l) => !l.reversed_by && !l.reversal_of && l.party_id === input.party_id && toPaise(l.amount) === toPaise(input.amount) && l.created_at && now - new Date(l.created_at).getTime() < 600e3);
  }
  async function save(force) {
    setErr(''); setBusy(true);
    try {
      if (needBank && (contra || (showMode && mode !== 'cash'))) { setErr(t('add_bank_first')); setBusy(false); return; }
      const input = build();
      if (!force && dupe(input)) { setDupAsk(true); setBusy(false); return; }
      try { localStorage.setItem('rojmel-mode', input.mode); } catch { /* ignore */ }
      await qPut(input);                                                            // stored on the phone FIRST ...
      await flush();                                                                // ... then sent
      const left = (await qAll()).find((x) => x.id === input.id);
      if (left?.status === 'failed') { setErr(left.error || t('save_failed')); setBusy(false); return; }
      const who = sel?.name || '';
      onSaved({ id: input.id, date: input.date, amount: input.amount, text: `${inr(input.amount, { decimals: input.amount.includes('.') })} · ${label}${who ? ' · ' + who : ''}`, queued: !!left });
    } catch (e) { setErr(e instanceof RojmelError ? e.message : e.message || t('save_failed')); setBusy(false); }
  }
  const enter = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'file' && e.target.type !== 'search') { e.preventDefault(); save(false); } if (e.key === 'Escape') { e.preventDefault(); onClose(); } if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { e.preventDefault(); root.current?.querySelector('[data-testid="picker-search"]')?.focus(); } };
  const root = useRef(null);

  const ML = { cash: 'C', upi: 'U', bank: 'B', cheque: 'CH' };
  if (inline) return (
    <div className={'rj-inline' + (compact ? ' compact' : '')} ref={root} data-testid="inline-add" onKeyDown={enter}>
      <div className="rj-inline-row">
        {!compact && <div className="rj-seg" role="group" aria-label="Aaya / Gaya"><button type="button" className={'in' + (moneyDir === 'in' ? ' on' : '')} data-testid="seg-aaya" onClick={() => { flip('in'); onSide?.('in'); }}>{t('aaya')}</button><button type="button" className={'out' + (moneyDir === 'out' ? ' on' : '')} data-testid="seg-gaya" onClick={() => { flip('out'); onSide?.('out'); }}>{t('gaya')}</button></div>}
        <div className={'rj-amtbox' + (compact ? ' flat' : '')}>{!compact && <span>₹</span>}<input ref={amt} data-testid="amount" className="rj-amt" inputMode="decimal" placeholder={usual ? usual.replace(/\.00$/, '') : compact ? t('amount') : '0.00'} value={amount} onChange={(e) => setAmount(clean(e.target.value))} aria-label={t('amount')} /></div>
        {showMode ? <div className="rj-seg sm" role="group" aria-label="C / U / B">{['cash', 'upi', 'bank', 'cheque'].filter((m) => MODES.includes(m) && (!compact || m !== 'cheque')).map((m) => <button type="button" key={m} title={t(m)} data-testid={'mode-' + m} className={'m' + (mode === m ? ' on' : '')} onClick={() => setMode(m)}>{ML[m]}</button>)}</div> : <span className="rj-seg sm rj-fixedmode" title={t('cash')}><button type="button" className="m on" tabIndex={-1}>{contra ? 'B' : 'C'}</button></span>}
        {kinds && <div className="rj-inline-party"><Picker accounts={accounts} kinds={kinds} newKind={NEWKIND[type]} value={party} onChange={setParty} reloadAccounts={reloadAccounts} showBalance={ctx.role !== 'staff'} placeholder={t('desc_ph')} dropdown={compact} /></div>}
        {compact && <button type="button" className={'rj-btn ghost icon' + (more ? ' on' : '')} data-testid="inline-more" title={t('note')} aria-label={t('note')} onClick={() => setMore(!more)}><Icon n="note" /></button>}
        <button type="button" className="rj-btn pri" data-testid="save-entry" disabled={busy} onClick={() => save(false)}>{busy ? '…' : t('done')}</button>
        {onExpand && !compact && <button type="button" className="rj-link" onClick={() => onExpand({ type, direction: dir, party_id: party, mode, date })}>{t('other_entry')}</button>}
      </div>
      {more ? <div className="rj-inline-more"><input className="rj-note" data-testid="inline-note" maxLength={200} placeholder={t('note') + ' (' + t('optional') + ')'} value={note} onChange={(e) => setNote(e.target.value)} aria-label={t('note')} /></div>
        : compact ? null : <div className="rj-hintrow"><button type="button" className="rj-link" data-testid="inline-more" onClick={() => setMore(true)}>+ {t('note')}</button><span className="rj-muted">{compact ? 'Tab · Enter ' + t('save') : 'J ' + t('aaya') + ' · N ' + t('gaya') + ' · Tab · Enter ' + t('save')}</span>{compact && onExpand && <button type="button" className="rj-link" onClick={() => onExpand({ type, direction: dir, party_id: party, mode, date })}>{t('other_entry')}</button>}</div>}
      {needBank && (contra || (showMode && mode !== 'cash')) && <div className="rj-minibank" data-testid="mini-bank"><b>{t('add_bank')}</b><div className="rj-two"><input placeholder={t('bank_name')} value={nb.name} data-testid="mb-name" onChange={(e) => setNb({ ...nb, name: e.target.value })} /><input placeholder={t('bank_balance') + ' (' + t('optional') + ')'} inputMode="decimal" value={nb.opening} onChange={(e) => setNb({ ...nb, opening: e.target.value.replace(/[^0-9.]/g, '') })} /></div>{nbErr && <p className="rj-err">{nbErr}</p>}<button type="button" className="rj-btn pri" data-testid="mb-add" disabled={!nb.name.trim()} onClick={addBank}>{t('add_bank')}</button></div>}
      {dupAsk && <div className="rj-warn">{t('dup_warn')}<div className="rj-actions"><button type="button" className="rj-btn" onClick={() => setDupAsk(false)}>{t('cancel')}</button><button type="button" className="rj-btn pri" onClick={() => { setDupAsk(false); save(true); }}>{t('save_anyway')}</button></div></div>}
      {err && <p className="rj-err" role="alert">{err}</p>}
    </div>
  );
  return (
    <div className="rj-modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rj-sheet" ref={root} onKeyDown={enter}>
        <div className="rj-sheet-h"><b>{label}</b><button className="rj-x" onClick={onClose} aria-label={t('close')}>×</button></div>
        <div className="rj-io">
          <button type="button" className={'in' + (moneyDir === 'in' ? ' on' : '')} onClick={() => flip('in')}>{t('aaya')}<small>{t('in_')}</small></button>
          <button type="button" className={'out' + (moneyDir === 'out' ? ' on' : '')} onClick={() => flip('out')}>{t('gaya')}<small>{t('out_')}</small></button>
        </div>
        <div className="rj-amtbox"><span>₹</span><input ref={amt} data-testid="amount" className="rj-amt" inputMode={coarse() ? 'none' : 'decimal'} placeholder={usual ? usual.replace(/\.00$/, '') : '0'} value={amount} onChange={(e) => setAmount(clean(e.target.value))} aria-label={t('amount')} />
          {usual && !amount && <button type="button" className="rj-chip" onClick={() => setAmount(usual.replace(/\.00$/, ''))}>{inr(usual, { decimals: false })}</button>}</div>
        {!inline && items.length > 0 && <div className="rj-recentchips" data-testid="sheet-chips">{items.slice(0, 8).map((i) => <button type="button" key={i.key} className="rj-chip" onClick={() => useItem(i)}>{itemLabel(i)}</button>)}</div>}
        {coarse() && <div className="rj-pad">{['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '<'].map((k) => <button type="button" key={k} onClick={() => press(k)}>{k === '<' ? '⌫' : k}</button>)}</div>}
        {kinds && <div><span className="rj-lab">{type === 'expense' ? t('head') : t('party_or_head')}</span><Picker accounts={accounts} kinds={kinds} newKind={NEWKIND[type]} value={party} onChange={setParty} reloadAccounts={reloadAccounts} showBalance={ctx.role !== 'staff'} /></div>}
        {showMode && <div><span className="rj-lab">{t('mode')}</span><div className="rj-seg">{MODES.map((m) => <button type="button" key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{t(m)}</button>)}</div></div>}
        {needBank && (contra || (showMode && mode !== 'cash')) && (
          <div className="rj-minibank" data-testid="mini-bank"><b>{t('add_bank')}</b>
            <div className="rj-two"><input placeholder={t('bank_name')} value={nb.name} data-testid="mb-name" onChange={(e) => setNb({ ...nb, name: e.target.value })} /><input placeholder={t('bank_balance') + ' (' + t('optional') + ')'} inputMode="decimal" value={nb.opening} onChange={(e) => setNb({ ...nb, opening: e.target.value.replace(/[^0-9.]/g, '') })} /></div>
            <button type="button" className="rj-link" onClick={() => setNb({ ...nb, more: !nb.more })}>{t('more_details')}</button>
            {nb.more && <div className="rj-two3"><input placeholder={t('account_no')} value={nb.account_no} onChange={(e) => setNb({ ...nb, account_no: e.target.value })} /><input placeholder="IFSC" value={nb.ifsc} onChange={(e) => setNb({ ...nb, ifsc: e.target.value })} /><input placeholder={t('branch')} value={nb.branch} onChange={(e) => setNb({ ...nb, branch: e.target.value })} /></div>}
            {nbErr && <p className="rj-err">{nbErr}</p>}<button type="button" className="rj-btn pri" data-testid="mb-add" disabled={!nb.name.trim()} onClick={addBank}>{t('add_bank')}</button>
          </div>)}
        {(contra || (showMode && mode !== 'cash')) && banks.length > 1 && <div><span className="rj-lab">{t('which_bank')}</span><div className="rj-seg">{banks.map((b) => <button type="button" key={b.id} className={(bank || banks[0].id) == b.id ? 'on' : ''} onClick={() => setBank(b.id)}>{b.name}</button>)}</div></div>}
        <div className="rj-two"><label>{t('date')}<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label><label>{t('note')}<input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={t('optional')} /></label></div>
        <label className="rj-photo">{photo ? <img src={photo} alt="" /> : <span>{t('add_photo')}</span>}<input type="file" accept="image/*" capture="environment" onChange={async (e) => { const f = e.target.files?.[0]; if (f) try { setPhoto(await shrink(f)); } catch { setErr(t('error')); } }} /></label>
        {dupAsk && <div className="rj-warn">{t('dup_warn')}<div className="rj-actions"><button type="button" className="rj-btn" onClick={() => setDupAsk(false)}>{t('cancel')}</button><button type="button" className="rj-btn pri" onClick={() => { setDupAsk(false); save(true); }}>{t('save_anyway')}</button></div></div>}
        {err && <p className="rj-err" role="alert">{err}</p>}
        <div className="rj-actions"><span className="rj-muted rj-date">{niceDate(date, getLang())}</span><button type="button" className="rj-btn pri big" data-testid="save-entry" disabled={busy} onClick={() => save(false)}>{busy ? '…' : t('save')}</button></div>
      </div>
    </div>
  );
}
