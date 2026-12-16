import { useCallback, useEffect, useState } from 'react';
import { rj } from './rapi.js';
import { t, typeLabel } from './i18n.js';
import { inr, niceDate } from './fmt.js';
import { getLang } from './i18n.js';
import NewEntry from './NewEntry.jsx';

// Khata: every party's balance (Baaki) and the statement of one party
function Statement({ id, ctx, onBack }) {
  const [d, setD] = useState(null); const [err, setErr] = useState(''); const [sheet, setSheet] = useState(null);
  const load = useCallback(() => rj('statement', { party: id }).then(setD).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <div className="rj-card">{err ? <p className="rj-err">{err}</p> : <p className="rj-muted">{t('loading')}</p>}</div>;
  const get = d.direction === 'to_get', give = d.direction === 'to_give';
  const kinds = d.party.kind === 'supplier' ? ['supplier_pay', 'credit_purchase', 'collect'] : ['collect', 'credit_sale', 'supplier_pay'];
  return (
    <>
      <button className="rj-back" onClick={onBack}>‹ {t('khata')}</button>
      <div className="rj-card rj-party-h"><div><b className="rj-big">{d.party.name}</b><small className="rj-muted">{[t(d.party.kind === 'staff' ? 'staff_acc' : d.party.kind), d.party.phone].filter(Boolean).join(' · ')}</small></div>
        <div className={'rj-balbig ' + (get ? 'get' : give ? 'give' : '')}><small>{get ? t('to_get') : give ? t('to_give') : t('settled')}</small><b data-testid="party-balance">{inr(Math.abs(Number(d.balance)).toFixed(2))}</b></div></div>
      <div className="rj-addbar">{kinds.map((k) => <button key={k} className="rj-btn" onClick={() => setSheet({ type: k, party_id: d.party.id, date: ctx.today })}>＋ {typeLabel(k)}</button>)}</div>
      <div className="rj-card rj-scroll"><table className="rj-tbl"><thead><tr><th>{t('date')}</th><th>{t('details')}</th><th className="n">{t('debit')}</th><th className="n">{t('credit')}</th><th className="n">{t('baaki')}</th></tr></thead><tbody>
        <tr className="rj-op"><td colSpan="4">{t('pichli_short')}</td><td className="n">{inr(d.party.opening, { symbol: false })}</td></tr>
        {d.entries.map((e) => <tr key={e.id + e.date} className={e.reversed || e.reversal ? 'void' : ''}><td>{niceDate(e.date, getLang()).replace(/^\w+, /, '')}</td><td>{typeLabel(e.type)}{e.note ? <small> {e.note}</small> : null}</td><td className="n r">{Number(e.debit) ? inr(e.debit, { symbol: false }) : ''}</td><td className="n g">{Number(e.credit) ? inr(e.credit, { symbol: false }) : ''}</td><td className="n"><b>{inr(e.balance, { symbol: false })}</b></td></tr>)}
        {!d.entries.length && <tr><td colSpan="5" className="rj-muted">{t('nothing_yet')}</td></tr>}</tbody></table></div>
      {sheet && <NewEntry ctx={ctx} preset={sheet} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); load(); ctx.reloadAccounts(); }} />}
    </>
  );
}

export default function Khata({ ctx }) {
  const [open, setOpen] = useState(null); const [q, setQ] = useState('');
  if (open) return <Statement id={open} ctx={ctx} onBack={() => { setOpen(null); ctx.reloadAccounts(); }} />;
  const parties = ctx.accounts.filter((a) => ['customer', 'supplier', 'staff'].includes(a.kind) && a.active && a.name.toLowerCase().includes(q.toLowerCase()));
  const get = (a) => (a.nature === 'asset' ? Number(a.balance) : -Number(a.balance));       // positive = they owe us
  const toGet = parties.filter((a) => get(a) > 0).reduce((s, a) => s + get(a), 0), toGive = -parties.filter((a) => get(a) < 0).reduce((s, a) => s + get(a), 0);
  return (
    <>
      <div className="rj-bal"><div className="rj-card"><small>{t('to_get')}</small><b className="g">{inr(toGet.toFixed(2), { decimals: false })}</b></div><div className="rj-card"><small>{t('to_give')}</small><b className="r">{inr(toGive.toFixed(2), { decimals: false })}</b></div></div>
      <div className="rj-card"><input type="search" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} data-testid="khata-search" />
        {!parties.length && <p className="rj-muted rj-empty">{t('no_parties')}</p>}
        {parties.map((a) => { const g = get(a); return <button key={a.id} className="rj-row" data-testid={'party-' + a.id} onClick={() => setOpen(a.id)}><span className="rj-row-main"><b>{a.name}</b><small>{t(a.kind === 'staff' ? 'staff_acc' : a.kind)}</small></span><span className={g > 0 ? 'rj-amt-in' : g < 0 ? 'rj-amt-out' : 'rj-muted'}>{g === 0 ? t('settled') : inr(Math.abs(g).toFixed(2), { symbol: false }) + ' ' + (g > 0 ? t('to_get') : t('to_give'))}</span></button>; })}</div>
    </>
  );
}
