import { useEffect, useState } from 'react';
import { rj } from './rapi.js';
import { t, typeLabel } from './i18n.js';
import { inr, dateTimeOf, niceDate } from './fmt.js';
import { getLang } from './i18n.js';
import DeleteDialog from './Delete.jsx';
import Icon from './Icon.jsx';

export default function Detail({ id, line, role, hasPin, reloadMe, onClose, onChanged }) {
  const [d, setD] = useState(null); const [err, setErr] = useState(''); const [del, setDel] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { rj('voucher', { id }).then(setD).catch((e) => setErr(e.message)); }, [id]);
  const v = d?.voucher; const canDelete = v && !d.locked && !v.reversed_of && !['cash_short', 'cash_excess'].includes(v.type) && (role === 'owner' || role === 'manager');
  const act = async (fn) => { setBusy(true); setErr(''); try { await fn(); onChanged(); onClose(); } catch (e) { setErr(e.message); setBusy(false); } };
  return (
    <div className="rj-modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rj-sheet">
        <div className="rj-sheet-h"><b>{typeLabel(line.type) || t('details')}</b><button className="rj-x" onClick={onClose} aria-label={t('close')}>×</button></div>
        <div className={'rj-detail-amt ' + line.side}>{inr(line.amount)}</div>
        {!d && !err && <p className="rj-muted">{t('loading')}</p>}
        {v && (
          <dl className="rj-dl">
            <dt>{t('date')}</dt><dd>{niceDate(v.date, getLang())}</dd>
            {line.party && <><dt>{t('party_or_head')}</dt><dd>{line.party}</dd></>}
            {v.mode && <><dt>{t('mode')}</dt><dd>{t(v.mode)}</dd></>}
            {v.narration && <><dt>{t('note')}</dt><dd>{v.narration}</dd></>}
            {v.bill_no && <><dt>Bill</dt><dd>{v.bill_no}</dd></>}
            <dt>{t('created')}</dt><dd>{v.by || '—'} · {dateTimeOf(v.created_at)}</dd>
            {v.approval && <><dt>{t('pending_approval')}</dt><dd>{t(v.approval === 'approved' ? 'approved' : v.approval === 'rejected' ? 'rejected' : 'pending')}</dd></>}
            {v.reversal_reason && <><dt>{t('reversal')}</dt><dd>{v.reversal_reason}</dd></>}
            {v.reversed_by && <><dt>{t('reversed')}</dt><dd>{t('yes')}</dd></>}
          </dl>)}
        {v?.photo_url && <img className="rj-bill" src={v.photo_url} alt="" />}
        {d?.history?.length > 0 && <div><span className="rj-lab">{t('history')}</span>{d.history.map((h, i) => <div key={i} className="rj-hist"><b>{h.action}</b> {t('by')} {h.by || '—'} · {dateTimeOf(h.at)}{h.reason ? ' · ' + h.reason : ''}</div>)}</div>}
        {err && <p className="rj-err">{err}</p>}
        {v?.approval === 'pending' && (role === 'owner' || role === 'manager') && !d.locked && (
          <div className="rj-actions"><button className="rj-btn danger" disabled={busy} onClick={() => act(() => rj('decide', {}, { id, approve: false, note: 'Rejected' }))}>{t('reject')}</button><button className="rj-btn pri" disabled={busy} onClick={() => act(() => rj('decide', {}, { id, approve: true }))}>{t('approve')}</button></div>)}
        {canDelete && <button className="rj-btn danger" data-testid="delete-entry" onClick={() => setDel(true)}><Icon n="trash" />{t('delete_entry')}</button>}
        {d?.locked && <p className="rj-muted"><Icon n="lock" /> {t('locked_msg')}</p>}
      </div>
      {del && <DeleteDialog id={id} title={`${typeLabel(line.type)} · ${inr(line.amount)}${line.party ? ' · ' + line.party : ''}`} role={role} hasPin={hasPin} reloadMe={reloadMe} onClose={() => setDel(false)} onDone={() => { onChanged(); onClose(); }} />}
    </div>
  );
}
