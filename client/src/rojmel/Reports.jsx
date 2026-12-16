import { useEffect, useState } from 'react';
import { rj } from './rapi.js';
import { t } from './i18n.js';
import { inr, niceDate } from './fmt.js';
import { getLang } from './i18n.js';
import Icon from './Icon.jsx';

const csvCell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
// Rojmel register: one line per day with pichli shillak, jama, naam and aaj ki shillak
export default function Reports({ ctx }) {
  const [from, setFrom] = useState(ctx.today.slice(0, 8) + '01'); const [to, setTo] = useState(ctx.today); const [d, setD] = useState(null); const [err, setErr] = useState('');
  useEffect(() => { setErr(''); rj('register', { from, to }).then(setD).catch((e) => setErr(e.message)); }, [from, to]);
  const month = (off) => { const x = new Date(ctx.today + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + off, 1); const f = x.toISOString().slice(0, 10), e = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).toISOString().slice(0, 10); setFrom(f); setTo(e > ctx.today ? ctx.today : e); };
  const csv = () => { const rows = [['Date', 'Pichli shillak', 'Jama', 'Naam', 'Aaj ki shillak', 'Status'], ...d.days.map((x) => [x.date, x.opening, x.jama, x.naam, x.closing, x.status || ''])];
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\n')], { type: 'text/csv' })); a.download = `rojmel_${from}_${to}.csv`; a.click(); URL.revokeObjectURL(a.href); };
  return (
    <>
      <div className="rj-card noprint"><div className="rj-two"><label>{t('from')}<input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label><label>{t('to')}<input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label></div>
        <div className="rj-chips"><button className="rj-btn" onClick={() => month(0)}>{t('this_month')}</button><button className="rj-btn" onClick={() => month(-1)}>{t('last_month')}</button><button className="rj-btn" disabled={!d} onClick={csv}>CSV</button><button className="rj-btn" onClick={() => window.print()}><Icon n="print" /></button></div></div>
      {err && <p className="rj-err">{err}</p>}
      {d && <div className="rj-card rj-scroll"><table className="rj-tbl" data-testid="register"><thead><tr><th>{t('date')}</th><th className="n">{t('pichli_short')}</th><th className="n">JAMA</th><th className="n">NAAM</th><th className="n">{t('aaj_short')}</th><th>{t('status')}</th></tr></thead><tbody>
        {d.days.map((x) => <tr key={x.date} className={x.status ? '' : 'rj-quiet'}><td>{niceDate(x.date, getLang())}</td><td className="n">{inr(x.opening, { symbol: false })}</td><td className="n g">{Number(x.jama) ? inr(x.jama, { symbol: false }) : ''}</td><td className="n r">{Number(x.naam) ? inr(x.naam, { symbol: false }) : ''}</td><td className="n"><b>{inr(x.closing, { symbol: false })}</b></td><td>{x.status ? t('status_' + x.status) : ''}</td></tr>)}
        <tr className="rj-op"><td><b>{t('total')}</b></td><td className="n">{inr(d.opening, { symbol: false })}</td><td className="n g">{inr(d.jama, { symbol: false })}</td><td className="n r">{inr(d.naam, { symbol: false })}</td><td className="n"><b>{inr(d.closing, { symbol: false })}</b></td><td /></tr></tbody></table></div>}
    </>
  );
}
