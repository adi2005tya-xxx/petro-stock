import { useEffect, useState } from 'react';
import { api } from '../api.js';

// The picture that was read when a meter was scanned: a small thumbnail; tap to see it large
const cache = new Map();
const key = (s, n) => s + ':' + n;
export function useMeterPhoto(shiftId, nozzleId, has) {
  const [src, setSrc] = useState(() => cache.get(key(shiftId, nozzleId)) || null);
  useEffect(() => {
    if (!has || !shiftId) { setSrc(null); return undefined; }
    let live = true; const k = key(shiftId, nozzleId);
    api(`shifts?photo=1&shift=${shiftId}&nozzle=${nozzleId}`).then((r) => { cache.set(k, r.photo); if (live) setSrc(r.photo); }).catch(() => {});
    return () => { live = false; };
  }, [shiftId, nozzleId, has]);
  return src;
}
export default function PhotoThumb({ shiftId, nozzleId, has, label }) {
  const src = useMeterPhoto(shiftId, nozzleId, has); const [big, setBig] = useState(false);
  if (!has) return null;
  return (
    <>
      <button type="button" className="photothumb" data-testid={'thumb-' + nozzleId} aria-label={`Photo of the ${label || 'meter'} reading`} onClick={() => setBig(true)}>{src ? <img src={src} alt="" /> : '📷'}</button>
      {big && <div className="modal" onClick={() => setBig(false)}><div className="modalcard photobig">{src ? <img src={src} alt={`${label || 'Meter'} reading`} /> : <p className="muted">Loading…</p>}<button type="button" onClick={() => setBig(false)}>Close</button></div></div>}
    </>
  );
}
