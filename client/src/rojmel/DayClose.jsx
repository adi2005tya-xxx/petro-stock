import { useCallback, useEffect, useRef, useState } from 'react';
import { rj } from './rapi.js';
import { t, getLang } from './i18n.js';
import { inr, addDays, niceDate, dateTimeOf, group } from './fmt.js';
import { toPaise, fromPaise, DENOMS, countDenoms } from '../../shared/rojmelEngine.js';
import Icon from './Icon.jsx';

// Din band karo: expected cash, count it (total or notes and coins), explain a difference, lock; the closing cash becomes tomorrow's opening
export default function DayClose({ ctx }) {
  const { today, role } = ctx;
  const [date, setDate] = useState(ctx.closeDate || today); const [c, setC] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const [mode, setMode] = useState('total'); const [total, setTotal] = useState(''); const [den, setDen] = useState({}); const [reason, setReason] = useState('');
  const refs = useRef({});
  const load = useCallback(() => rj('close', { date }).then((x) => { setC(x); setErr(''); if (x.close?.counted_cash && !x.locked) { setTotal(String(x.close.counted_cash)); setReason(x.close.reason || ''); } }).catch((e) => setErr(e.message)), [date]);
  useEffect(() => { setC(null); setTotal(''); setDen({}); setReason(''); setMsg(''); load(); }, [load]);
  if (!c) return <div className="rj-card">{err ? <p className="rj-err">{err}</p> : <p className="rj-muted">{t('loading')}</p>}</div>;

  let counted = null; try { counted = mode === 'notes' ? countDenoms(den) : total.trim() ? toPaise(total) : null; } catch { counted = null; }
  const expected = toPaise(c.expected), diff = counted == null ? null : counted - expected;
  const run = async (fn, ok) => { setBusy(true); setErr(''); setMsg(''); try { await fn(); setMsg(ok || ''); await load(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const lockedBy = c.close?.locked_at;
  const nextDen = (i) => (e) => { if (e.key === 'Enter') { e.preventDefault(); refs.current[DENOMS[i + 1]]?.focus(); } };

  return (
    <>
      <div className="rj-card rj-datebar">
        <button className="rj-btn" onClick={() => setDate(addDays(date, -1))} aria-label="‹">‹</button>
        <label className="rj-datepick"><b>{niceDate(date, getLang())}</b><input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        <button className="rj-btn" disabled={date >= today} onClick={() => setDate(addDays(date, 1))} aria-label="›">›</button>
        {c.locked && <span className="rj-lock"><Icon n="lock" /></span>}
      </div>
      <div className="rj-card rj-sum">
        <div><span>{t('opening_cash')}</span><b>{inr(c.opening)}</b></div>
        <div><span>+ {t('cash_in')}</span><b className="g">{inr(c.cash_in)}</b></div>
        <div><span>− {t('cash_out')}</span><b className="r">{inr(c.cash_out)}</b></div>
        <div className="tot"><span>{t('expected')}</span><b data-testid="expected">{inr(c.expected)}</b></div>
      </div>
      <div className="rj-card rj-present"><span>{t('cash_present')}</span><b data-testid="cash-present">{inr(c.locked ? (c.close?.counted_cash ?? c.expected) : c.expected)}</b></div>
      {c.pending > 0 && <div className="rj-banner">⏳ {t('pending_block', { n: c.pending })}</div>}

      {c.locked ? (
        <div className="rj-card">
          <h3>{t('day_locked')}</h3>
          {c.close && <p className="rj-muted">{t('counted')}: <b>{inr(c.close.counted_cash)}</b> · {t('difference')}: {inr(c.close.difference)}{c.close.reason ? ' · ' + c.close.reason : ''}<br />{t('locked_by_on', { when: lockedBy ? dateTimeOf(lockedBy) : '' })}</p>}
          <p><b>{t('carry', { amount: inr(c.close?.counted_cash ?? c.expected) })}</b></p>
        </div>
      ) : role === 'staff' ? null : (
        <div className="rj-card">
          <h3>{t('counted')}</h3>
          <div className="rj-seg"><button className={mode === 'total' ? 'on' : ''} onClick={() => setMode('total')}>{t('count_total')}</button><button className={mode === 'notes' ? 'on' : ''} onClick={() => setMode('notes')}>{t('count_notes')}</button></div>
          {mode === 'total'
            ? <div className="rj-amtbox"><span>₹</span><input className="rj-amt" data-testid="counted" inputMode="decimal" placeholder="0" value={group(total)} onChange={(e) => setTotal(e.target.value.replace(/[^0-9.]/g, ''))} aria-label={t('counted')} /></div>
            : <div className="rj-denoms">{DENOMS.map((k, i) => <label key={k}><span>₹{k}</span><input ref={(el) => { refs.current[k] = el; }} inputMode="numeric" placeholder="0" value={den[k] ?? ''} data-testid={'den-' + k} onKeyDown={nextDen(i)} onChange={(e) => setDen({ ...den, [k]: e.target.value.replace(/\D/g, '') })} /><b>{inr(fromPaise(k * 100 * Number(den[k] || 0)), { decimals: false })}</b></label>)}
              <div className="rj-denom-total"><span>{t('counted')}</span><b>{inr(fromPaise(counted ?? 0))}</b></div></div>}
          {diff !== null && <div className={'rj-diff ' + (diff === 0 ? 'ok' : diff > 0 ? 'ex' : 'sh')} data-testid="diff">{diff === 0 ? t('tally_ok') : (diff > 0 ? t('excess') : t('short')) + ': ' + inr(fromPaise(Math.abs(diff)))}</div>}
          {diff !== null && diff !== 0 && <label>{t('reason')}<input data-testid="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('reason_needed')} /></label>}
          {err && <p className="rj-err" role="alert">{err}</p>}
          {c.pending === 0 && <button className="rj-btn pri big" data-testid="cash-ok" disabled={busy} onClick={() => run(async () => { await rj('day_submit', {}, { date, counted: c.expected }); if (role === 'owner') await rj('day_lock', {}, { date }); }, t('saved'))}>{t('cash_ok_close')} · {inr(c.expected)}</button>}
          <button className="rj-btn pri big" data-testid="submit-count" disabled={busy || counted == null} onClick={() => run(() => rj('day_submit', {}, { date, counted: mode === 'total' ? total : undefined, denominations: mode === 'notes' ? den : undefined, reason }), t('saved'))}>{t('submit_count')}</button>
          {c.close?.counted_by && <p className="rj-muted">{t('counted_by', { name: '' })} {dateTimeOf(c.close.counted_at)} · {inr(c.close.counted_cash)}</p>}
          {role === 'owner' && c.close?.counted_by && <button className="rj-btn pri big" data-testid="lock-day" disabled={busy} onClick={() => run(() => rj('day_lock', {}, { date }))}><Icon n="lock" />{t('lock_day')}</button>}
          {role !== 'owner' && <p className="rj-muted">{t('owner_locks')}</p>}
          {msg && <p className="rj-ok">{msg}</p>}
        </div>)}
      {c.locked && role === 'owner' && <ReopenBtn busy={busy} onGo={(r) => run(() => rj('day_reopen', {}, { date, reason: r }))} />}
      {err && c.locked && <p className="rj-err">{err}</p>}
    </>
  );
}
function ReopenBtn({ onGo, busy }) {
  const [open, setOpen] = useState(false); const [r, setR] = useState('');
  return open ? <div className="rj-card rj-reverse"><input autoFocus data-testid="reopen-reason" placeholder={t('reopen_reason')} value={r} onChange={(e) => setR(e.target.value)} /><button className="rj-btn danger" data-testid="reopen-go" disabled={busy || !r.trim()} onClick={() => onGo(r)}>{t('reopen_day')}</button></div>
    : <button className="rj-btn" data-testid="reopen" onClick={() => setOpen(true)}>{t('reopen_day')}</button>;
}
