import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../components.jsx';
import { tr } from '../i18n.js';

// Full-screen camera that reads the litre counter (and the nozzle tag) from the pump display.
// Single mode: reads once, calls onResult and stops.
// Multi mode: keeps scanning meter after meter. onResult({reading,label}) may return {message, done}; done closes the scanner.
export default function Scanner({ title, validate, onResult, onClose, multi = false, inline = false, chips = null }) {
  const frame = useRef(''), video = useRef(), canvas = useRef(), stream = useRef(), timer = useRef(), busy = useRef(0), tries = useRef(0), done = useRef(false), seen = useRef(new Set());
  const [status, setStatus] = useState('Starting camera…');
  const [live, setLive] = useState('');
  const [log, setLog] = useState([]);
  const [warn, setWarn] = useState('');                                    // the one short line shown with the meter tags (camera or reader problems only)
  const lastSend = useRef(0), pauseUntil = useRef(0), prev = useRef(null), thumb = useRef(null);
  const cb = useRef({}); cb.current = { onResult, onClose };            // always call the latest handlers (the scan loop outlives renders)

  const stop = () => { clearTimeout(timer.current); stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  useEffect(() => { start(); return () => { done.current = true; stop(); }; }, []);

  async function start() {
    fetch('/api/read-meter').catch(() => {});                  // wakes the reader up while the camera starts, so the first picture is not slow
    if (!navigator.mediaDevices?.getUserMedia) { setWarn(tr('scan.nocam')); return setStatus('Camera not available here. Open the site with https:// in Chrome or Safari.'); }
    try {
      try { stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); }
      catch (e) { if (e.name === 'NotAllowedError') throw e; stream.current = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); }
      video.current.srcObject = stream.current; await video.current.play();
      setStatus(multi ? 'Point at the first meter. Each reading is saved automatically.' : 'Point at the pump display. Reading automatically…');
      timer.current = setTimeout(() => readFrame(false), 200);
    } catch (e) { setWarn(tr(e.name === 'NotAllowedError' ? 'scan.denied' : 'scan.nocam')); setStatus(e.name === 'NotAllowedError' ? 'Camera permission denied. Allow the camera for this site and try again.' : 'Camera error: ' + (e.message || e.name)); }
  }

  async function grab(sharp) {
    const v = video.current, c = canvas.current;
    let src = v, sw = v.videoWidth, sh = v.videoHeight;
    if (sharp && window.ImageCapture) {
      try { const bmp = await createImageBitmap(await new window.ImageCapture(stream.current.getVideoTracks()[0]).takePhoto()); src = bmp; sw = bmp.width; sh = bmp.height; } catch { /* use the video frame */ }
    }
    const k = Math.min(1, 720 / Math.max(sw, sh));
    c.width = Math.round(sw * k); c.height = Math.round(sh * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', 0.62); frame.current = url;                    // kept so the reading can be saved with its picture
    return url.split(',')[1];
  }

  const GAP = 2800;                                  // the free reader allows about 15 pictures a minute
  function steady() {                                  // is the camera held still? (a blurred picture is never sent)
    const v = video.current; if (!v || !v.videoWidth) return false;
    const c = thumb.current || (thumb.current = document.createElement('canvas')); c.width = 32; c.height = 24;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(v, 0, 0, 32, 24);
    const d = g.getImageData(0, 0, 32, 24).data, now = new Uint8Array(768); for (let i = 0; i < 768; i++) now[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
    const p = prev.current; prev.current = now; if (!p) return false;
    let sum = 0; for (let i = 0; i < 768; i++) sum += Math.abs(now[i] - p[i]); return sum / 768 < 14;
  }
  const later = (ms) => { if (!done.current) timer.current = setTimeout(() => readFrame(false), ms); };

  async function readFrame(manual) {
    if (done.current) return;
    if (!video.current?.videoWidth) return later(500);
    if (!manual) {
      const t = Date.now();
      if (t < pauseUntil.current) return later(pauseUntil.current - t);
      if (busy.current >= 1) return later(300);
      if (t - lastSend.current < GAP) return later(Math.min(500, GAP - (t - lastSend.current)));
      if (!steady() && Date.now() - lastSend.current < GAP + 1500) return later(250);       // held still, or it has been a while: send
      lastSend.current = t; later(600);
    }
    busy.current += 1; tries.current++;
    try {
      if (!chips) setStatus('Reading…');
      const res = await fetch('/api/read-meter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: await grab(manual) }) });
      const j = await res.json().catch(() => ({}));
      if (done.current) { busy.current -= 1; return; }            // another picture already finished the job
      if (res.status === 429) { const sec = Number(String(j.error || '').match(/retry in ([\d.]+)s/i)?.[1]) || 20; pauseUntil.current = Date.now() + (sec + 1) * 1000; setWarn(tr('scan.busy')); busy.current -= 1; return; }
      if (!res.ok) throw new Error(j.error || 'Reader unavailable (' + res.status + ')');
      setWarn('');
      // a display can show several counters, one per nozzle ("2N0000557355.760" / "4N0000026043.850"): every one of them is read, with its tag
      const list = j.readings && j.readings.length ? j.readings : j.reading ? [{ reading: j.reading, label: j.label || null }] : [];
      setLive(list.map((r) => r.reading).join(' · '));
      const problem = !multi && list[0] && validate ? validate(list[0].reading) : null;
      if (list.length && !problem) {
        if (!multi) { done.current = true; navigator.vibrate?.(150); stop(); cb.current.onResult({ reading: list[0].reading, label: list[0].label || null, image: frame.current }); return; }
        const fresh = list.filter((r) => !seen.current.has(r.reading));
        if (!fresh.length) { if (!chips) setStatus('That meter is already saved. Move to the next meter.'); busy.current -= 1; return; }
        let out = {};
        for (const r of fresh) {
          seen.current.add(r.reading); navigator.vibrate?.(150);
          out = (await cb.current.onResult({ reading: r.reading, label: r.label || null, image: frame.current })) || {};
          if (out.message) setLog((l) => [...l, out.message]);
          if (out.done) { done.current = true; stop(); cb.current.onClose(); return; }
        }
        tries.current = 0; if (!chips) setStatus(out.message || 'Saved. Move to the next meter.'); busy.current -= 1; return;
      }
      if (!chips || problem) setStatus(problem ? `Read ${list[0].reading}: ${problem}` : 'Cannot see the number clearly. Move closer, hold steady, reduce glare…');
    } catch (e) { setWarn(tr('scan.fail')); setStatus('Reader error: ' + (e.message || e) + '. You can type the reading instead.'); busy.current -= 1; return; }
    busy.current -= 1;
  }

  const controls = (
    <div className="row"><button onClick={() => { done.current = true; stop(); onClose(); }}>{multi ? 'Stop' : 'Close'}</button>
      <button className="primary" onClick={() => readFrame(true)}><Icon name="camera" size={18} /> Read now</button></div>
  );
  if (inline) return (
    <div className="scaninline">
      <div className="viewfinder"><video ref={video} playsInline muted />{!chips && <div className="live">{live || '…'}</div>}</div>
      <canvas ref={canvas} style={{ display: 'none' }} />
      {chips && <div className="scanchips" role="list">{chips.map((g) => <div key={g.key} className="scangrp">{g.name && <small>{g.name}</small>}<div>{g.items.map((c) => <span key={c.id} role="listitem" className={'scanchip' + (c.done ? ' on' : '')}>{c.done ? '✓ ' : ''}{c.code}</span>)}</div></div>)}</div>}
      {chips ? (warn && <p className="scanstatus warn">{warn}</p>) : <p className="scanstatus">{status}</p>}
      {controls}
    </div>
  );
  return createPortal(
    <div className="modal" style={{ alignItems: 'start' }}>
      <div className="modalcard" style={{ maxWidth: 460, marginTop: 8 }}>
        <h3>{title || 'Scan the meter'}</h3>
        <div className="viewfinder" style={{ width: '100%' }}><video ref={video} playsInline muted /><div className="live">{live || '…'}</div></div>
        <canvas ref={canvas} style={{ display: 'none' }} />
        <p className="muted" style={{ margin: 0, minHeight: 40 }}>{status}</p>
        {log.map((l, i) => <div key={i} className="calcline" style={{ width: '100%', textAlign: 'left' }}>{l}</div>)}
        {controls}
      </div>
    </div>, document.body);
}
