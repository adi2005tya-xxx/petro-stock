import { useEffect, useRef, useState } from 'react';
import { tr } from '../i18n.js';
import { inr } from '../api.js';
import { FUEL_CODE } from '../config.js';

// Premium interactions: the cash bar, the digital slip and the balance preview.
// Timings come from motion.css (--m-*); only opacity and transform move, and reduced motion turns them into plain fades.

const r2 = (n) => Math.round(n * 100) / 100;
const money = (n) => inr(Math.abs(r2(n)));                          // never rounds a difference away: shows paise when there are any

// 2. CASH BALANCE BAR: the parts fill one bar towards the expected amount. Live. Exact match = a tick; otherwise the difference is written in words.
export function BalanceBar({ expected, parts }) {
  const exp = Number(expected) || 0;
  const sum = r2(parts.reduce((a, p) => a + (Number(p.value) || 0), 0));
  const diff = r2(exp - sum);
  const exact = diff === 0 && sum > 0;
  const over = diff < 0;
  const state = exact ? 'match' : over ? 'extra' : 'short';
  return (
    <div className={'cashbar ' + state} data-testid="cash-bar" data-state={state}>
      <div className="cb-track" role="img" aria-label={tr('cash.expected') + ' ' + money(exp)}>
        {parts.filter((p) => Number(p.value) > 0).map((p) => <i key={p.key} className={'cb-seg ' + p.key} style={{ flexGrow: Number(p.value), flexBasis: 0 }} />)}
        {!over && diff > 0 && <i className="cb-rest" style={{ flexGrow: diff, flexBasis: 0 }} />}
      </div>
      <div className="cb-legend">{parts.map((p) => <span key={p.key}><i className={'cb-dot ' + p.key} />{p.label} <b>{money(p.value || 0)}</b></span>)}</div>
      <div className="cb-status" role="status" aria-live="polite" data-testid="cash-status">
        {exact ? <span className="cb-ok"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>{tr('cash.match')}</span>
          : sum === 0 ? <span>{tr('cash.expected')} <b>{money(exp)}</b></span>
          : over ? <span className="cb-bad">{tr('cash.extra', { a: money(diff) })}</span> : <span className="cb-bad">{tr('cash.short', { a: money(diff) })}</span>}
      </div>
    </div>
  );
}

// 4. BALANCE PREVIEW: old balance → new balance while the amount is typed (a payment lowers it). `server` = the real balance after saving.
export function BalancePreview({ balance, amount, kind }) {
  const old = Number(balance) || 0, a = Number(amount) || 0;
  if (!(a > 0)) return null;
  const next = r2(kind === 'payment' ? old - a : old + a);
  const label = (v) => (v < 0 ? tr('bal.advance') + ' ' : '') + money(v);
  return (
    <div className="balprev" role="status" aria-live="polite" data-testid="bal-preview">
      <span><small>{tr('bal.old')}</small><b>{label(old)}</b></span>
      <span className="arrow" aria-hidden="true">→</span>
      <span className="new"><small>{tr('bal.new')}</small><b data-testid="bal-new" className={next > old ? 'up' : 'down'}>{label(next)}</b></span>
    </div>
  );
}

// 3. DIGITAL SLIP: a small printed slip that slides into the list. 'waiting' while the phone holds it, 'synced' once the server has it.
export function Slip({ slip, onUndo }) {
  const time = new Date(slip.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
  const [left, setLeft] = useState(() => Math.max(0, 60 - Math.floor((Date.now() - slip.at) / 1000)));
  const tick = useRef(null);
  useEffect(() => { if (!onUndo || slip.state !== 'synced') return undefined; tick.current = setInterval(() => setLeft((n) => (n <= 1 ? (clearInterval(tick.current), 0) : n - 1)), 1000); return () => clearInterval(tick.current); }, [slip.state, !!onUndo]);      // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <article className={'slip ' + slip.state} data-testid="slip" data-state={slip.state} aria-live="polite">
      <div className="slip-top"><b>{slip.name}</b><span className="slip-amt">{inr(slip.amount)}</span></div>
      <div className="slip-sub"><span>{slip.kind === 'payment' ? tr('cred.payment') : [slip.fuel ? slip.fuel + (FUEL_CODE[slip.fuel] ? ' · ' + FUEL_CODE[slip.fuel] : '') : '', slip.litres ? slip.litres + ' L' : ''].filter(Boolean).join(' · ')}</span><span>{time}</span></div>
      <div className="slip-foot">
        {slip.state === 'waiting' && <span className="slip-wait">{tr('slip.waiting')}</span>}
        {slip.state === 'synced' && <span className="slip-ok"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>{tr('slip.synced')}{slip.balance != null && <> · {tr('bal.server')} <b>{(slip.balance < 0 ? tr('bal.advance') + ' ' : '') + money(slip.balance)}</b></>}</span>}
        {slip.state === 'undone' && <span className="slip-wait">{tr('slip.undone')}</span>}
        {onUndo && slip.state === 'synced' && left > 0 && <button type="button" onClick={() => onUndo(slip)}>{tr('rem.undo')} ({left}s)</button>}
      </div>
    </article>
  );
}
