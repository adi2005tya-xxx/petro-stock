import { useEffect, useMemo, useRef, useState } from 'react';
import Picker from './Picker.jsx';
import { t, typeLabel, getLang } from './i18n.js';
import { inr, newId, engineCtx, niceDate } from './fmt.js';
import { qPut, flush, qAll } from './queue.js';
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

export default function NewEntry({ ctx, preset = {}, onClose, onSaved }) {
  const { accounts, today, reloadAccounts, lines = [] } = ctx;
  const [type, setType] = useState(preset.type || 'generic');
  const [dir, setDir] = useState(preset.direction || (TYPES[preset.type || 'generic']?.dir === 'out' ? 'out' : 'in'));
  const [amount, setAmount] = useState(''); const [date, setDate] = useState(preset.date || today);
  const [mode, setMode] = useState(lastMode()); const [bank, setBank] = useState(''); const [party, setParty] = useState(preset.party_id || '');
  const [note, setNote] = useState(''); const [photo, setPhoto] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [dupAsk, setDupAsk] = useState(false);
  const amt = useRef(null); const def = TYPES[type];
  useEffect(() => { amt.current?.focus(); }, []);
  const banks = accounts.filter((a) => a.kind === 'bank' && a.active);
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

  function build() {
    const input = { id: newId(), type, direction: type === 'generic' ? dir : undefined, amount, date, mode: showMode || contra ? (contra ? 'bank' : mode) : 'cash', bank_id: (mode !== 'cash' || contra) && bank ? Number(bank) : undefined, party_id: party ? Number(party) : undefined, note: note.trim() || undefined, photo_url: photo || undefined };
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
  const enter = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'file' && e.target.type !== 'search') { e.preventDefault(); save(false); } if (e.key === 'Escape') onClose(); };

  return (
    <div className="rj-modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rj-sheet" onKeyDown={enter}>
        <div className="rj-sheet-h"><b>{label}</b><button className="rj-x" onClick={onClose} aria-label={t('close')}>×</button></div>
        <div className="rj-io">
          <button type="button" className={'in' + (moneyDir === 'in' ? ' on' : '')} onClick={() => flip('in')}>{t('aaya')}<small>{t('in_')}</small></button>
          <button type="button" className={'out' + (moneyDir === 'out' ? ' on' : '')} onClick={() => flip('out')}>{t('gaya')}<small>{t('out_')}</small></button>
        </div>
        <div className="rj-amtbox"><span>₹</span><input ref={amt} data-testid="amount" className="rj-amt" inputMode={coarse() ? 'none' : 'decimal'} placeholder="0" value={amount} onChange={(e) => setAmount(clean(e.target.value))} aria-label={t('amount')} />
          {usual && !amount && <button type="button" className="rj-chip" onClick={() => setAmount(usual.replace(/\.00$/, ''))}>{inr(usual, { decimals: false })}</button>}</div>
        {coarse() && <div className="rj-pad">{['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '<'].map((k) => <button type="button" key={k} onClick={() => press(k)}>{k === '<' ? '⌫' : k}</button>)}</div>}
        {kinds && <div><span className="rj-lab">{type === 'expense' ? t('head') : t('party_or_head')}</span><Picker accounts={accounts} kinds={kinds} newKind={NEWKIND[type]} value={party} onChange={setParty} reloadAccounts={reloadAccounts} showBalance={ctx.role !== 'staff'} /></div>}
        {showMode && <div><span className="rj-lab">{t('mode')}</span><div className="rj-seg">{MODES.map((m) => <button type="button" key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{t(m)}</button>)}</div></div>}
        {(contra || (showMode && mode !== 'cash')) && banks.length > 1 && <div><span className="rj-lab">{t('which_bank')}</span><div className="rj-seg">{banks.map((b) => <button type="button" key={b.id} className={(bank || banks[0].id) == b.id ? 'on' : ''} onClick={() => setBank(b.id)}>{b.name}</button>)}</div></div>}
        <div className="rj-two"><label>{t('date')}<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label><label>{t('note')}<input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('optional')} /></label></div>
        <label className="rj-photo">{photo ? <img src={photo} alt="" /> : <span>📷 {t('add_photo')}</span>}<input type="file" accept="image/*" capture="environment" onChange={async (e) => { const f = e.target.files?.[0]; if (f) try { setPhoto(await shrink(f)); } catch { setErr(t('error')); } }} /></label>
        {dupAsk && <div className="rj-warn">{t('dup_warn')}<div className="rj-actions"><button type="button" className="rj-btn" onClick={() => setDupAsk(false)}>{t('cancel')}</button><button type="button" className="rj-btn pri" onClick={() => { setDupAsk(false); save(true); }}>{t('save_anyway')}</button></div></div>}
        {err && <p className="rj-err" role="alert">{err}</p>}
        <div className="rj-actions"><span className="rj-muted rj-date">{niceDate(date, getLang())}</span><button type="button" className="rj-btn pri big" data-testid="save-entry" disabled={busy} onClick={() => save(false)}>{busy ? '…' : t('save')}</button></div>
      </div>
    </div>
  );
}
