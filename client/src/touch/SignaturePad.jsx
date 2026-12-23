import { useEffect, useRef, useState } from 'react';
import { tr } from '../i18n.js';

// A pad to sign with a finger (or a mouse). onChange(dataUrl) after each stroke, onChange(null) when cleared. The picture is a small PNG.
export default function SignaturePad({ onChange, height = 150 }) {
  const cv = useRef(null), drawing = useRef(false), last = useRef(null); const [empty, setEmpty] = useState(true);
  useEffect(() => { const c = cv.current, r = Math.min(2, window.devicePixelRatio || 1); c.width = c.clientWidth * r; c.height = height * r; const g = c.getContext('2d'); g.scale(r, r); g.lineWidth = 2.4; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111'; }, [height]);
  const pos = (e) => { const b = cv.current.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  const down = (e) => { e.preventDefault(); cv.current.setPointerCapture(e.pointerId); drawing.current = true; last.current = pos(e); const g = cv.current.getContext('2d'); g.beginPath(); g.arc(last.current.x, last.current.y, 1.2, 0, 7); g.fill(); };
  const move = (e) => { if (!drawing.current) return; const p = pos(e), g = cv.current.getContext('2d'); g.beginPath(); g.moveTo(last.current.x, last.current.y); g.lineTo(p.x, p.y); g.stroke(); last.current = p; setEmpty(false); };
  const up = () => { if (!drawing.current) return; drawing.current = false; onChange(cv.current.toDataURL('image/png')); };
  const clear = () => { const c = cv.current, g = c.getContext('2d'); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.restore(); setEmpty(true); onChange(null); };
  return (
    <div className="sigpad">
      <canvas ref={cv} style={{ height }} aria-label={tr('sign.pad')} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      {empty && <span className="sighint" aria-hidden="true">{tr('sign.hint')}</span>}
      <button type="button" className="sigclear" onClick={clear} disabled={empty}>{tr('sign.clear')}</button>
    </div>
  );
}
