import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { clearAuth } from './api.js';
import { ROLE_LABEL, SHIFT_NAMES } from './config.js';

// "15 Dec 2026  Shift 2 · Night": the date and the shift, with the shift's name picked out
// each part of the day has its own colour: day = blue, afternoon = teal, evening = pink, night = indigo
export const shiftKind = (name) => { const n = String(name || '').toLowerCase(); return n.includes('night') ? 'night' : n.includes('evening') ? 'eve' : n.includes('afternoon') ? 'aft' : 'day'; };
export function ShiftTag({ date, no, short }) {
  const name = SHIFT_NAMES[no] || '';
  const d = new Date(date + 'T00:00:00').toLocaleDateString('en-IN', short ? { weekday: 'short', day: '2-digit', month: 'short' } : { day: '2-digit', month: 'short', year: 'numeric' });
  return <span className="shifttag"><b>{d}</b> <span className={'shiftname s' + no + ' sn-' + shiftKind(name)}>Shift {no}{name ? ' · ' + name : ''}</span></span>;
}

// The firm / oil-company mark in the top bar: the uploaded logo, else the pump type's name as a badge.
export function BrandMark({ logo, text, side }) {
  if (logo) return <img className={'brandlogo ' + side} src={logo} alt="" />;
  return text ? <span className={'brandbadge ' + side}>{text}</span> : <span className={'brandlogo ' + side} />;
}

export function SignOut({ role }) {
  return <div className="signout"><small className="muted">{ROLE_LABEL[role]}</small><button onClick={() => { clearAuth(); location.reload(); }}>Sign out</button></div>;
}

const PATHS = {
  plus: <path d="M12 5v14M5 12h14" />,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M10.3 2.6h3.4l.5 2.4 1.7.7 2.1-1.3 2.4 2.4-1.3 2.1.7 1.7 2.4.5v3.4l-2.4.5-.7 1.7 1.3 2.1-2.4 2.4-2.1-1.3-1.7.7-.5 2.4h-3.4l-.5-2.4-1.7-.7-2.1 1.3-2.4-2.4 1.3-2.1-.7-1.7-2.4-.5v-3.4l2.4-.5.7-1.7-1.3-2.1 2.4-2.4 2.1 1.3 1.7-.7z" /></>,
  more: <><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></>,
  camera: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" /><path d="M16 4.7a3.5 3.5 0 010 6.6M18 14.8c2 .6 3.4 2.3 3.8 5.2" /></>,
  send: <path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />,
  logout: <path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9" />,
  bell: <><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>,
  calendar: <><rect x="4" y="5.5" width="16" height="14" rx="2.5" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>,
  history: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  pump: <><path d="M4 21V5a2 2 0 012-2h6a2 2 0 012 2v16M3 21h12M7 8h4" /><path d="M14 9h2a2 2 0 012 2v6a1.5 1.5 0 003 0V9l-3-3" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  link: <path d="M10 14a4 4 0 005.6 0l3-3a4 4 0 00-5.6-5.6l-1 1M14 10a4 4 0 00-5.6 0l-3 3a4 4 0 005.6 5.6l1-1" />,
  clipboard: <><rect x="6" y="4" width="12" height="17" rx="2" /><path d="M9 4h6v3H9zM9 12h6M9 16h4" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c.8-4 4-6 8-6s7.2 2 8 6" /></>,
  notes: <><rect x="2.5" y="6" width="19" height="12" rx="2" /><circle cx="12" cy="12" r="2.7" /><path d="M6 9.6h.01M18 14.4h.01" /></>,
  wallet: <><path d="M3 7h16a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z" /><path d="M3 7l12-3v3M17 14h2" /></>,
  fuel: <><path d="M5 20V6a2 2 0 012-2h6a2 2 0 012 2v14M4 20h12M8 9h4" /><path d="M16 9l3 3v5a1.5 1.5 0 003 0v-6l-3-3" /></>,
};
export function Icon({ name, size = 24 }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name]}</svg>;
}

const COLORS = ['#16a34a', '#2563eb', '#d97706', '#9333ea', '#dc2626', '#0891b2', '#be185d'];

// Round photo of the customer, or a coloured circle with their first letter when there is no photo yet.
export function Avatar({ c, size = 56 }) {
  const style = { width: size, height: size, borderRadius: '50%', flex: 'none' };
  if (c.photo) return <img src={c.photo} alt={c.name} style={{ ...style, objectFit: 'cover' }} />;
  return <span style={{ ...style, background: COLORS[(c.name.charCodeAt(0) || 0) % COLORS.length], color: '#fff', display: 'inline-flex',
    alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: size * 0.45 }}>{c.name.trim()[0]?.toUpperCase() || '?'}</span>;
}

const OUT = 160;                       // saved thumbnail size (px)

// Pick the part of the photo to keep: drag to move, pinch / slider to zoom, then "Use photo".
function Cropper({ file, onDone, onCancel }) {
  const cv = useRef();
  const V = useRef(Math.min(300, Math.round(window.innerWidth * 0.84))).current;      // viewport size in px
  const [img, setImg] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [tick, setTick] = useState(0);
  const off = useRef({ x: 0, y: 0 }), pts = useRef(new Map()), pinch = useRef(null);

  useEffect(() => {
    let dead = false;
    createImageBitmap(file).then((b) => { if (!dead) setImg(b); }).catch(() => { alert('Could not read that photo'); onCancel(); });
    return () => { dead = true; };
  }, [file]);

  const geom = (z = zoom) => { const sc = (V / Math.min(img.width, img.height)) * z;
    return { s: sc, mx: Math.max(0, (img.width * sc - V) / 2), my: Math.max(0, (img.height * sc - V) / 2) }; };
  const clamp = (z = zoom) => { const g = geom(z); off.current = { x: Math.max(-g.mx, Math.min(g.mx, off.current.x)), y: Math.max(-g.my, Math.min(g.my, off.current.y)) }; };

  useEffect(() => {
    const c = cv.current; if (!img || !c) return;
    const dpr = window.devicePixelRatio || 1; c.width = V * dpr; c.height = V * dpr;
    const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
    const { s } = geom(); ctx.fillStyle = '#111'; ctx.fillRect(0, 0, V, V);
    ctx.drawImage(img, V / 2 + off.current.x - (img.width * s) / 2, V / 2 + off.current.y - (img.height * s) / 2, img.width * s, img.height * s);
  }, [img, zoom, tick]);

  const down = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId); pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 2) { const [a, b] = [...pts.current.values()]; pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoom }; }
  };
  const move = (e) => {
    const p = pts.current.get(e.pointerId); if (!p || !img) return;
    if (pts.current.size === 1) { off.current = { x: off.current.x + e.clientX - p.x, y: off.current.y + e.clientY - p.y }; clamp(); }
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 2 && pinch.current) {
      const [a, b] = [...pts.current.values()]; const z = Math.max(1, Math.min(5, pinch.current.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.d));
      setZoom(z); clamp(z);
    }
    setTick((t) => t + 1);
  };
  const up = (e) => { pts.current.delete(e.pointerId); pinch.current = null; };
  const setZ = (z) => { z = Math.max(1, Math.min(5, z)); setZoom(z); if (img) clamp(z); };

  function done() {
    const { s } = geom();
    const sx = (img.width * s / 2 - V / 2 - off.current.x) / s, sy = (img.height * s / 2 - V / 2 - off.current.y) / s, sw = V / s;
    const c = document.createElement('canvas'); c.width = c.height = OUT;
    c.getContext('2d').drawImage(img, sx, sy, sw, sw, 0, 0, OUT, OUT);
    onDone(c.toDataURL('image/jpeg', 0.75));
  }

  return createPortal(
    <div className="modal" onClick={onCancel}>
      <div className="modalcard" onClick={(e) => e.stopPropagation()}>
        <h3>Choose the face</h3>
        <p className="muted" style={{ margin: 0 }}>Drag the photo and zoom so the face fills the circle.</p>
        <div className="cropwrap" style={{ width: V, height: V }}>
          <canvas ref={cv} style={{ width: V, height: V, touchAction: 'none' }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
            onWheel={(e) => setZ(zoom - e.deltaY / 400)} />
          <div className="cropmask" />
        </div>
        <input type="range" min="1" max="5" step="0.01" value={zoom} onChange={(e) => setZ(+e.target.value)} aria-label="Zoom" style={{ padding: 0 }} />
        <div className="row"><button onClick={onCancel}>Cancel</button><button className="primary" disabled={!img} onClick={done}>Use photo</button></div>
      </div>
    </div>, document.body);
}

// The round picture itself is the button: tap it to add or change the photo (small camera badge in the corner).
export function PhotoAvatar({ c, size = 72, onPick }) {
  return (
    <PhotoButton className="avatarbtn" onPick={onPick}>
      <span className="avwrap" style={{ width: size, height: size }}>
        <Avatar c={c} size={size} />
        <span className="camdot" style={size > 60 ? undefined : { width: 20, height: 20, right: -3, bottom: -3 }}><Icon name="camera" size={size > 60 ? 15 : 11} /></span>
      </span>
    </PhotoButton>
  );
}

// "Take / choose photo" button: opens the camera (or gallery), lets you crop to the face, returns a small data URL.
export function PhotoButton({ onPick, children, className = '' }) {
  const [file, setFile] = useState(null);
  return (
    <>
      <label className={'photobtn ' + className}>
        {children}
        <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) setFile(f); }} />
      </label>
      {file && <Cropper file={file} onCancel={() => setFile(null)} onDone={(url) => { setFile(null); onPick(url); }} />}
    </>
  );
}
