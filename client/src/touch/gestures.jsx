import { useEffect, useRef, useState } from 'react';

// Touch helpers shared by every screen: a small vibration tick on phones, long-press (500 ms) and a swipeable list row.
export const haptic = (ms = 10) => { try { if (navigator.vibrate && window.matchMedia('(any-pointer: coarse)').matches) navigator.vibrate(ms); } catch { /* not supported */ } };
export const reduceMotion = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

// Long press on touch (with a haptic tick) and right-click on a mouse both give the same menu.
export function useLongPress(onLong, ms = 500) {
  const t = useRef(null), fired = useRef(false), start = useRef(null);
  const clear = () => { clearTimeout(t.current); t.current = null; };
  return {
    onPointerDown: (e) => { if (e.pointerType === 'mouse') return; fired.current = false; start.current = { x: e.clientX, y: e.clientY }; t.current = setTimeout(() => { fired.current = true; haptic(18); onLong(e); }, ms); },
    onPointerMove: (e) => { if (start.current && (Math.abs(e.clientX - start.current.x) > 10 || Math.abs(e.clientY - start.current.y) > 10)) clear(); },
    onPointerUp: clear, onPointerCancel: clear,
    onContextMenu: (e) => { e.preventDefault(); haptic(18); onLong(e); },
    wasLong: () => { const f = fired.current; fired.current = false; return f; },
  };
}

// A list row: swipe right = the main action, swipe left = reveals secondary buttons, long-press / right-click = menu, tap = onTap.
// Everything the swipe does must also exist as a visible button elsewhere in the row (swipe is a shortcut).
export function SwipeRow({ children, onRight, rightLabel, actions = [], onLong, onTap, disabled, className = '' }) {
  const [dx, setDx] = useState(0), [moving, setMoving] = useState(false);
  const s = useRef({ open: false }), long = useLongPress((e) => onLong && onLong(e));
  const W = actions.length ? actions.length * 84 : 0;
  const down = (e) => { if (disabled || e.button > 0) return; s.current = { ...s.current, x: e.clientX, y: e.clientY, swiping: false }; if (onLong) long.onPointerDown(e); };
  const move = (e) => {
    const c = s.current; if (c.x === undefined) return;
    const ddx = e.clientX - c.x, ddy = e.clientY - c.y;
    if (!c.swiping && Math.abs(ddx) > 12 && Math.abs(ddx) > Math.abs(ddy)) { c.swiping = true; setMoving(true); long.onPointerCancel(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ } }
    if (onLong) long.onPointerMove(e);
    if (c.swiping) setDx(Math.max(-W - 12, Math.min(onRight ? 130 : 0, (c.open ? -W : 0) + ddx)));
  };
  const up = () => {
    const c = s.current; long.onPointerUp(); setMoving(false);
    if (c.swiping) { if (onRight && dx > 80) { haptic(14); onRight(); setDx(0); c.open = false; } else if (W && dx < -W / 2) { setDx(-W); c.open = true; } else { setDx(0); c.open = false; } }
    c.x = undefined;
  };
  const click = (e) => { if (long.wasLong()) return; if (s.current.swiping) { s.current.swiping = false; return; } if (dx !== 0) { setDx(0); s.current.open = false; return; } onTap && onTap(e); };
  return (
    <div className={'swrow ' + className}>
      {W > 0 && <div className="swactions" style={{ width: W }}>{actions.map((a) => <button key={a.label} type="button" className={a.tone || ''} onClick={() => { setDx(0); s.current.open = false; a.onClick(); }}>{a.label}</button>)}</div>}
      <div className="swface" style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: moving || reduceMotion() ? 'none' : undefined }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={click} onContextMenu={onLong ? long.onContextMenu : undefined}>{children}</div>
      {onRight && rightLabel && dx > 20 && <span className="swhint" aria-hidden="true">{rightLabel}</span>}
    </div>
  );
}

// Pull down at the top of a screen: every screen that listens to 'app-refresh' reloads its own list.
export function useRefresh(fn) { useEffect(() => { const f = () => fn(); window.addEventListener('app-refresh', f); return () => window.removeEventListener('app-refresh', f); }, [fn]); }

// A table row that opens its menu on a long press (touch, with a tick) or a right-click (mouse)
export function LongPressRow({ onLong, children, ...props }) { const lp = useLongPress(onLong); return <tr {...props} onPointerDown={lp.onPointerDown} onPointerMove={lp.onPointerMove} onPointerUp={lp.onPointerUp} onPointerCancel={lp.onPointerCancel} onContextMenu={lp.onContextMenu}>{children}</tr>; }
