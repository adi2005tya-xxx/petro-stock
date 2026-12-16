import { useState } from 'react';
import { rj, setSession } from './rapi.js';
import { t, setLang, getLang } from './i18n.js';
import { LANGS } from './locales.js';

const TYPES = ['kirana', 'medical', 'hardware', 'petrol_pump', 'transport', 'restaurant', 'other'];
// Five steps: business -> language -> cash in hand -> banks -> top parties (optional)
export default function Wizard({ today, onDone, onCancel, loginRequired }) {
  const [step, setStep] = useState(1); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ name: '', type: 'kirana', language: getLang(), start_date: today, cash: '', owner_name: '', owner_phone: '', pin: '' });
  const [banks, setBanks] = useState([]); const [parties, setParties] = useState([]);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const num = (v) => v.replace(/[^0-9.]/g, '');
  const next = () => {
    setErr('');
    if (step === 1 && (!f.name.trim() || !f.owner_name.trim())) return setErr(t('business_name') + ', ' + t('owner_name'));
    if (step === 1 && loginRequired && (f.owner_phone.replace(/\D/g, '').length < 10 || !/^\d{4,6}$/.test(f.pin))) return setErr(t('owner_phone') + ', ' + t('pin'));
    setStep(step + 1);
  };
  async function finish() {
    setBusy(true); setErr('');
    try {
      const r = await rj('create_business', {}, { name: f.name, type: f.type, language: f.language, start_date: f.start_date, cash: f.cash || '0', banks: banks.filter((b) => b.name.trim()), parties: parties.filter((p) => p.name.trim()), owner: { name: f.owner_name, phone: f.owner_phone, pin: f.pin } });
      setSession({ biz: r.business_id, user: r.user_id, token: r.token }); onDone();
    } catch (e) { setErr(e.message); setBusy(false); }
  }
  const upd = (arr, set_, i, k, v) => set_(arr.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <div className="rj rj-auth">
      <div className="rj-card rj-wizard" onKeyDown={(e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && step < 5) { e.preventDefault(); next(); } }}>
        <div className="rj-logo">₹</div><h2>{t('w_title')}</h2>
        <div className="rj-steps">{[1, 2, 3, 4, 5].map((n) => <i key={n} className={n === step ? 'on' : n < step ? 'done' : ''} />)}</div>
        <h3>{step}. {t('w' + step)}</h3>
        {step === 1 && <>
          <label>{t('business_name')}<input autoFocus data-testid="w-name" value={f.name} onChange={(e) => set('name', e.target.value)} /></label>
          <label>{t('biz_type')}<select value={f.type} onChange={(e) => set('type', e.target.value)}>{TYPES.map((x) => <option key={x} value={x}>{t('t_' + x)}</option>)}</select></label>
          <label>{t('owner_name')}<input data-testid="w-owner" value={f.owner_name} onChange={(e) => set('owner_name', e.target.value)} /></label>
          <div className="rj-two"><label>{t('owner_phone')}<input inputMode="tel" value={f.owner_phone} onChange={(e) => set('owner_phone', e.target.value)} /></label><label>{t('pin')}<input inputMode="numeric" value={f.pin} onChange={(e) => set('pin', e.target.value.replace(/\D/g, '').slice(0, 6))} /></label></div>
        </>}
        {step === 2 && <div className="rj-langs">{Object.entries(LANGS).map(([k, v]) => <button key={k} className={'rj-btn' + (f.language === k ? ' pri' : '')} data-testid={'lang-' + k} onClick={() => { set('language', k); setLang(k); }}>{v}</button>)}</div>}
        {step === 3 && <><label>{t('books_from')}<input type="date" value={f.start_date} onChange={(e) => set('start_date', e.target.value)} /></label>
          <label>{t('cash_today')}<div className="rj-amtbox"><span>₹</span><input autoFocus data-testid="w-cash" className="rj-amt" inputMode="decimal" placeholder="0" value={f.cash} onChange={(e) => set('cash', num(e.target.value))} /></div></label></>}
        {step === 4 && <>{banks.map((b, i) => <div key={i}><div className="rj-two"><input placeholder={t('bank_name')} value={b.name} data-testid={'w-bank-' + i} onChange={(e) => upd(banks, setBanks, i, 'name', e.target.value)} /><input placeholder={t('bank_balance') + ' (' + t('optional') + ')'} inputMode="decimal" value={b.balance} onChange={(e) => upd(banks, setBanks, i, 'balance', num(e.target.value))} /></div><div className="rj-two3"><input placeholder={t('account_no')} value={b.account_no || ''} onChange={(e) => upd(banks, setBanks, i, 'account_no', e.target.value)} /><input placeholder="IFSC" value={b.ifsc || ''} onChange={(e) => upd(banks, setBanks, i, 'ifsc', e.target.value)} /><input placeholder={t('branch')} value={b.branch || ''} onChange={(e) => upd(banks, setBanks, i, 'branch', e.target.value)} /></div></div>)}
          <button className="rj-btn" data-testid="w-add-bank" onClick={() => setBanks([...banks, { name: '', balance: '' }])}>＋ {t('add_bank')}</button><p className="rj-hint">{t('bank_optional')}</p></>}
        {step === 5 && <><p className="rj-hint">{t('parties_help')}</p>{parties.map((p, i) => <div key={i} className="rj-party-row"><input placeholder={t('name')} value={p.name} data-testid={'w-party-' + i} onChange={(e) => upd(parties, setParties, i, 'name', e.target.value)} />
          <select value={p.kind} onChange={(e) => upd(parties, setParties, i, 'kind', e.target.value)}><option value="customer">{t('customer')}</option><option value="supplier">{t('supplier')}</option></select>
          <input placeholder={t('party_balance')} inputMode="decimal" value={p.balance} onChange={(e) => upd(parties, setParties, i, 'balance', num(e.target.value))} /></div>)}
          <button className="rj-btn" data-testid="w-add-party" onClick={() => setParties([...parties, { name: '', kind: 'customer', balance: '' }])}>＋ {t('add_party')}</button></>}
        {err && <p className="rj-err" role="alert">{err}</p>}
        <div className="rj-actions">{step > 1 ? <button className="rj-btn" onClick={() => setStep(step - 1)}>{t('back')}</button> : onCancel && <button className="rj-btn" onClick={onCancel}>{t('cancel')}</button>}
          {step === 4 && !banks.some((b) => b.name.trim()) && <button className="rj-btn" data-testid="w-skip-bank" onClick={() => { setBanks([]); setStep(5); }}>{t('skip_bank')}</button>}
          {step < 5 ? <button className="rj-btn pri" data-testid="w-next" onClick={next}>{t('next')}</button> : <button className="rj-btn pri" data-testid="w-finish" disabled={busy} onClick={finish}>{busy ? '…' : t('finish')}</button>}</div>
      </div>
    </div>
  );
}
