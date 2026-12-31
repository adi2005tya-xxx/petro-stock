import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { tr } from '../i18n.js';

// One sheet for every picker and form: a bottom sheet on a phone, a side sheet on a laptop. Closes with the visible ✕, the Esc key, a tap outside, or a drag down on the handle.
export default function Sheet({ title, onClose: onCloseProp, children, footer, wide, top }) {
  const [leaving, setLeaving] = useState(false);
  const onClose = useRef(null); onClose.current = onCloseProp;
  const close = useRef(() => { setLeaving(true); setTimeout(() => onClose.current && onClose.current(), 180); }).current;          // slides down first, then goes
  const box = useRef(null), drag = useRef(null); const [dy, setDy] = useState(0);
  useEffect(() => {
    const prev = document.activeElement;
    const key = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key !== 'Tab' || !box.current) return;                                   // keep Tab inside the sheet
      const f = [...box.current.querySelectorAll('button:not(:disabled),input:not(:disabled),select,textarea,[tabindex="0"]')].filter((x) => x.offsetParent);
      if (!f.length) return; const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', key, true);
    document.body.classList.add('sheet-open');
    return () => { document.removeEventListener('keydown', key, true); document.body.classList.remove('sheet-open'); try { prev && prev.focus && prev.focus(); } catch { /* ignore */ } };
  }, [close]);
  const down = (e) => { drag.current = { y: e.clientY }; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ } };
  const move = (e) => { if (drag.current) setDy(Math.max(0, e.clientY - drag.current.y)); };
  const up = () => { if (drag.current) { const far = dy > 100; drag.current = null; setDy(0); if (far) close(); } };
  return createPortal(
    <div className={'tsheet-scrim' + (top ? ' top' : '') + (leaving ? ' leaving' : '')} onClick={close}>
      <div ref={box} className={'tsheet' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label={title} style={dy ? { transform: `translateY(${dy}px)`, transition: 'none' } : undefined} onClick={(e) => e.stopPropagation()}>
        <div className="tsheet-grip" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-hidden="true"><i /></div>
        <div className="tsheet-head"><h3>{title}</h3><button type="button" className="tsheet-x" aria-label={tr('touch.close')} onClick={close}>✕</button></div>
        <div className="tsheet-body">{children}</div>
        {footer && <div className="tsheet-foot">{footer}</div>}
      </div>
    </div>, document.body);
}
