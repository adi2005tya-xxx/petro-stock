import { useState } from 'react';
import { rj } from './rapi.js';
import { t } from './i18n.js';
import Icon from './Icon.jsx';

// Deleting an entry asks for the delete PIN. The owner sets the PIN here the first time.
export default function DeleteDialog({ id, title, role, hasPin, onClose, onDone, reloadMe }) {
  const [pin, setPin] = useState(''); const [pin2, setPin2] = useState(''); const [reason, setReason] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [needSet, setNeedSet] = useState(!hasPin);
  const digits = (v) => v.replace(/\D/g, '').slice(0, 6);
  async function setIt() {
    setErr('');
    if (!/^\d{4,6}$/.test(pin)) return setErr(t('pin_digits')); if (pin !== pin2) return setErr(t('pin_mismatch'));
    setBusy(true); try { await rj('set_delete_pin', {}, { pin }); await reloadMe?.(); setNeedSet(false); setPin2(''); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  async function del() {
    setErr(''); setBusy(true);
    try { await rj('delete', {}, { id, pin, reason: reason || undefined }); onDone(); }
    catch (e) { setErr(e.code === 'pin' ? t('wrong_pin') : e.message); setBusy(false); setPin(''); }
  }
  const go = (e) => { if (e.key === 'Enter') { e.preventDefault(); needSet ? setIt() : pin.length >= 4 && del(); } if (e.key === 'Escape') onClose(); };
  return (
    <div className="rj-modal rj-modal-top" role="dialog" aria-modal="true" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rj-sheet rj-delete" onKeyDown={go}>
        <div className="rj-del-ico"><Icon n="trash" size={28} /></div>
        <h3>{t('delete_entry')}</h3>
        {title && <p className="rj-muted rj-center">{title}</p>}
        {needSet && role !== 'owner' ? <p className="rj-warn">{t('no_delete_pin_owner')}</p> : needSet ? (
          <>
            <p className="rj-hint">{t('set_pin_first')}</p>
            <input autoFocus type="password" inputMode="numeric" autoComplete="new-password" placeholder={t('new_pin')} value={pin} data-testid="newpin" onChange={(e) => setPin(digits(e.target.value))} />
            <input type="password" inputMode="numeric" autoComplete="new-password" placeholder={t('repeat_pin')} value={pin2} data-testid="newpin2" onChange={(e) => setPin2(digits(e.target.value))} />
            <button className="rj-btn pri big" disabled={busy} data-testid="setpin-go" onClick={setIt}>{t('set_pin')}</button>
          </>
        ) : (
          <>
            <p className="rj-hint">{t('delete_warn')}</p>
            <input autoFocus type="password" inputMode="numeric" autoComplete="off" placeholder={t('enter_pin')} value={pin} data-testid="delete-pin" onChange={(e) => setPin(digits(e.target.value))} />
            <input placeholder={t('reason') + ' (' + t('optional') + ')'} value={reason} onChange={(e) => setReason(e.target.value)} />
            <button className="rj-btn danger big" disabled={busy || pin.length < 4} data-testid="delete-go" onClick={del}><Icon n="trash" />{t('delete')}</button>
          </>)}
        {err && <p className="rj-err" role="alert">{err}</p>}
        <button className="rj-link" onClick={onClose}>{t('cancel')}</button>
      </div>
    </div>
  );
}
