import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { tr } from '../i18n.js';
import { pendingCount, flushPending } from '../api.js';
import { cqCount, cqFlush } from '../closeQueue.js';
import { haptic, reduceMotion } from './gestures.jsx';

// Shared micro-interaction pieces. Timings and easing are in motion.css; nothing here blocks typing or tapping.

// 1. Saved tick: "Saving…", then a drawn tick once the server has it; "Saved on phone" when offline; "Not saved" + Retry when it failed. The typed value is never touched.
export function SaveTick({ state, onRetry }) {
  const prev = useRef(state);
  useEffect(() => { if (prev.current !== state) { if (state === 'saved') haptic(8); else if (state === 'failed') haptic([40, 60, 40]); prev.current = state; } }, [state]);       // a light tick when saved, two short ones when not
  if (!state || state === 'idle') return <span className="savetick" aria-hidden="true" />;
  const label = { saving: tr('save.saving'), saved: tr('save.saved'), offline: tr('save.offline'), failed: tr('save.failed') }[state];
  return (
    <span className={'savetick ' + state} role={state === 'failed' ? 'alert' : 'status'} aria-live="polite">
      {state === 'saving' && <svg viewBox="0 0 16 16" className="st-spin" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="28" strokeDashoffset="10" strokeLinecap="round" /></svg>}
      {state === 'saved' && <svg viewBox="0 0 16 16" aria-hidden="true"><path className="st-draw" d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
      {state === 'offline' && <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 12.5h7a3 3 0 0 0 .4-6A4 4 0 0 0 4.2 7a2.8 2.8 0 0 0 .3 5.5Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>}
      {state === 'failed' && <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v6M8 12v.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>}
      <span>{label}</span>
      {state === 'failed' && onRetry && <button type="button" onClick={onRetry}>{tr('save.retry')}</button>}
    </span>
  );
}

// the value of a save: 'saved' | 'offline' | 'failed' from what act() returned
export const stateOf = (d) => (d ? (d.queued ? 'offline' : 'saved') : 'failed');

// 2. Shake once when `flag` turns true
export function useShake(flag) {
  const [on, setOn] = useState(false); const was = useRef(false);
  useEffect(() => { if (flag && !was.current) { setOn(true); const t = setTimeout(() => setOn(false), 300); was.current = true; return () => clearTimeout(t); } if (!flag) was.current = false; return undefined; }, [flag]);
  return on ? 'shake' : '';
}

// where the first mistake or empty box on this screen is: scroll to it, focus it, shake it
export function showFirstProblem(root = document) {
  const bad = root.querySelector('.invalid, .lowmsg, .tcell.bad, .trow.bad, .bad input');
  const empty = [...root.querySelectorAll('.wizwrap input:not([type=hidden]):not([readonly]), .wizwrap select')].find((x) => !x.value && x.offsetParent);
  const el = bad || empty; if (!el) return false;
  try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch { /* ignore */ }
  const box = el.matches('input,select') ? el : el.querySelector('input,button') || el;
  try { box.focus({ preventScroll: true }); } catch { /* ignore */ }
  el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); setTimeout(() => el.classList.remove('shake'), 400);
  return true;
}

// 4. Offline sync badge: "3 waiting" counting down, "All synced" for 2 seconds, Retry when one fails. Entries carry their own ids, so a retry never makes a duplicate.
export function SyncBadge() {
  const count = () => pendingCount() + cqCount();
  const [n, setN] = useState(count); const [done, setDone] = useState(false); const [failed, setFailed] = useState(false); const prev = useRef(n); const busy = useRef(false);
  const flush = async () => {
    if (busy.current || !count()) return; busy.current = true;
    try { const a = await flushPending(); const b = await cqFlush(); setFailed((a && a.left > 0) || (b && b.left > 0)); } catch { setFailed(true); } finally { busy.current = false; setN(count()); }
  };
  useEffect(() => {
    const tick = () => { const c = count(); setN(c); if (prev.current > 0 && c === 0) { setDone(true); setFailed(false); setTimeout(() => setDone(false), 2000); } prev.current = c; };
    const iv = setInterval(tick, 1000); const on = () => flush(); window.addEventListener('online', on); const iv2 = setInterval(() => { if (navigator.onLine !== false) flush(); }, 15000);
    return () => { clearInterval(iv); clearInterval(iv2); window.removeEventListener('online', on); };
  }, []);                                                      // eslint-disable-line react-hooks/exhaustive-deps
  if (n === 0 && !done) return null;
  return (
    <div className={'syncbadge ' + (done ? 'done' : failed ? 'failed' : 'waiting')} role="status" aria-live="polite" data-testid="sync-badge">
      {done ? <><span aria-hidden="true">✓</span> {tr('sync.done')}</> : <><span aria-hidden="true">{failed ? '!' : '⟳'}</span> {tr('sync.waiting', { n })}{failed && <button type="button" onClick={flush}>{tr('save.retry')}</button>}</>}
    </div>
  );
}

// 6. Hold to confirm: hold for a second while a ring fills; letting go early cancels. Keyboard and screen-reader users get an ordinary confirm box instead.
export function HoldButton({ onConfirm, children, className = '', disabled, ms = 1000, confirmText, 'data-testid': tid }) {
  const [holding, setHolding] = useState(false); const t = useRef(null);
  const stop = () => { clearTimeout(t.current); setHolding(false); };
  const start = (e) => { if (disabled || (e.button !== undefined && e.button > 0)) return; setHolding(true); clearTimeout(t.current); t.current = setTimeout(() => { setHolding(false); onConfirm(); }, ms); };
  useEffect(() => () => clearTimeout(t.current), []);
  const key = (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); if (!disabled && window.confirm(confirmText || tr('hold.confirm'))) onConfirm(); } };
  return (
    <button type="button" className={'holdbtn ' + className + (holding ? ' holding' : '')} style={{ '--hold': ms + 'ms' }} disabled={disabled} data-testid={tid} aria-label={typeof children === 'string' ? children : undefined}
      onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(e) => e.preventDefault()} onKeyDown={key} onClick={(e) => { if (e.detail === 0) e.preventDefault(); }}>
      <svg className="holdring" viewBox="0 0 24 24" aria-hidden="true"><circle className="track" cx="12" cy="12" r="10" /><circle className="ring" cx="12" cy="12" r="10" /></svg>
      <span>{holding ? tr('hold.keep') : children}</span>
      {holding && createPortal(<div className="holdstage" aria-hidden="true" style={{ '--hold': ms + 'ms' }}><div className="holdbig"><svg viewBox="0 0 120 120"><circle className="track" cx="60" cy="60" r="52" /><circle className="ring" cx="60" cy="60" r="52" /><path className="tick" d="M38 62l16 16 30-34" /></svg><b>{tr('hold.keep')}</b></div></div>, document.body)}
    </button>
  );
}

// 9. a soft pill that slides to the tab you open (position is measured, only transform is animated)
export function TabPill({ on }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current; if (!el || !el.parentElement) return;
    const t = el.parentElement.querySelector('.tab.on'); if (!t) { el.style.opacity = 0; return; }
    el.style.opacity = 1; el.style.width = t.offsetWidth + 'px'; el.style.height = t.offsetHeight + 'px'; el.style.transform = 'translate(' + t.offsetLeft + 'px,' + t.offsetTop + 'px)';
  }, [on]);
  return <i ref={ref} className="tabpill" aria-hidden="true" />;
}

// 15. a number that counts to its new value (about 0.4 s); shows the final value at once when motion is reduced. Same text as format(value).
export function Roll({ value, format = String }) {
  const [shown, setShown] = useState(value); const from = useRef(value);
  useEffect(() => {
    const to = Number(value); const a = Number(from.current);
    if (!Number.isFinite(to) || !Number.isFinite(a) || a === to || reduceMotion()) { from.current = value; setShown(value); return undefined; }
    let raf, t0; const step = (t) => { t0 = t0 || t; const k = Math.min(1, (t - t0) / 400), e = 1 - Math.pow(1 - k, 3); setShown(a + (to - a) * e); if (k < 1) raf = requestAnimationFrame(step); else { from.current = to; setShown(to); } };
    raf = requestAnimationFrame(step); return () => { cancelAnimationFrame(raf); from.current = to; };
  }, [value]);
  return <span data-v={value}>{format(shown)}</span>;
}
