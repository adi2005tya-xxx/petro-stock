import { useEffect, useRef, useState } from 'react';
import { haptic } from './gestures.jsx';
import { tr } from '../i18n.js';

// A 4-digit PIN entered on a big pad (with the keyboard's digits and Backspace working too). Calls onDone(pin) when the 4th digit is entered.
export default function PinPad({ title, sub, onDone, error, busy }) {
  const [pin, setPin] = useState('');
  const ref = useRef(onDone); ref.current = onDone;
  useEffect(() => { if (pin.length === 4) { const p = pin; const t = setTimeout(() => { ref.current(p); setPin(''); }, 120); return () => clearTimeout(t); } return undefined; }, [pin]);
  const [sh, setSh] = useState(false);
  useEffect(() => { if (error) { setPin(''); setSh(true); const t = setTimeout(() => setSh(false), 350); return () => clearTimeout(t); } return undefined; }, [error]);       // a wrong PIN: the dots shake and clear
  const press = (k) => { if (busy) return; haptic(8); setPin((p) => (k === '⌫' ? p.slice(0, -1) : p.length < 4 ? p + k : p)); };
  useEffect(() => { const f = (e) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('⌫'); }; document.addEventListener('keydown', f); return () => document.removeEventListener('keydown', f); });       // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="pinpad" data-nokeypad>
      <b className="pintitle">{title}</b>{sub && <small className="muted">{sub}</small>}
      <div className={'pindots' + (sh ? ' shake' : '')} role="img" aria-label={`${pin.length} / 4`}>{[0, 1, 2, 3].map((i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}</div>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="pinkeys">{['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k, i) => (k ? <button key={i} type="button" disabled={busy} aria-label={k === '⌫' ? tr('pin.back') : k} onClick={() => press(k)}>{k}</button> : <span key={i} />))}</div>
    </div>
  );
}
