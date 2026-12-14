import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../components.jsx';

// Full-screen camera that reads the litre counter (and the nozzle tag) from the pump display.
export default function Scanner({ title, validate, onResult, onClose }) {
  const video = useRef(), canvas = useRef(), stream = useRef(), timer = useRef(), busy = useRef(false), tries = useRef(0), done = useRef(false);
  const [status, setStatus] = useState('Starting camera…');
  const [live, setLive] = useState('');

  const stop = () => { clearTimeout(timer.current); stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  useEffect(() => { start(); return stop; }, []);

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia) return setStatus('Camera not available here. Open the site with https:// in Chrome or Safari.');
    try {
      try { stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); }
      catch (e) { if (e.name === 'NotAllowedError') throw e; stream.current = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); }
      video.current.srcObject = stream.current; await video.current.play();
      setStatus('Point at the pump display. Reading automatically…');
      timer.current = setTimeout(() => readFrame(false), 700);
    } catch (e) { setStatus(e.name === 'NotAllowedError' ? 'Camera permission denied. Allow the camera for this site and try again.' : 'Camera error: ' + (e.message || e.name)); }
  }

  async function grab(sharp) {
    const v = video.current, c = canvas.current;
    let src = v, sw = v.videoWidth, sh = v.videoHeight;
    if (sharp && window.ImageCapture) {
      try { const bmp = await createImageBitmap(await new window.ImageCapture(stream.current.getVideoTracks()[0]).takePhoto()); src = bmp; sw = bmp.width; sh = bmp.height; } catch { /* use the video frame */ }
    }
    const k = Math.min(1, 960 / Math.max(sw, sh));
    c.width = Math.round(sw * k); c.height = Math.round(sh * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.75).split(',')[1];
  }

  async function readFrame(manual) {
    if (busy.current || done.current || !video.current?.videoWidth) { if (!done.current && !busy.current) timer.current = setTimeout(() => readFrame(false), 800); return; }
    busy.current = true; tries.current++;
    try {
      setStatus('Reading…');
      const res = await fetch('/api/read-meter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: await grab(manual) }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Reader unavailable (' + res.status + ')');
      setLive(j.reading || '');
      const problem = j.reading && validate ? validate(j.reading) : null;
      if (j.reading && !problem) { done.current = true; navigator.vibrate?.(150); stop(); onResult({ reading: j.reading, label: j.label || null }); return; }
      setStatus(problem ? `Read ${j.reading}: ${problem}` : 'Cannot see the number clearly. Move closer, hold steady, reduce glare…');
    } catch (e) { setStatus('Reader error: ' + (e.message || e) + '. You can type the reading instead.'); busy.current = false; return; }
    busy.current = false;
    if (tries.current < 12) timer.current = setTimeout(() => readFrame(false), 1200); else setStatus('Tap “Read now” when the display is clear, or type the reading.');
  }

  return createPortal(
    <div className="modal" style={{ alignItems: 'start' }}>
      <div className="modalcard" style={{ maxWidth: 460, marginTop: 8 }}>
        <h3>{title || 'Scan the meter'}</h3>
        <div className="viewfinder" style={{ width: '100%' }}><video ref={video} playsInline muted /><div className="live">{live || '…'}</div></div>
        <canvas ref={canvas} style={{ display: 'none' }} />
        <p className="muted" style={{ margin: 0, minHeight: 40 }}>{status}</p>
        <div className="row"><button onClick={() => { done.current = true; stop(); onClose(); }}>Close</button>
          <button className="primary" onClick={() => readFrame(true)}><Icon name="camera" size={18} /> Read now</button></div>
      </div>
    </div>, document.body);
}
