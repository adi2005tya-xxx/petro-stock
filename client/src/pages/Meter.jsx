import { useEffect, useRef, useState } from 'react';
import seed from '../reader/seed.json';
import { readImage, learn } from '../reader/reader.js';

const RATES = { Petrol: 101.05, Diesel: 95.67 };
const NOZZLES = [
  { id: 1, label: 'Nozzle 1', fuel: 'Petrol' },
  { id: 2, label: 'Nozzle 2', fuel: 'Petrol' },
  { id: 3, label: 'Nozzle 3', fuel: 'Diesel' },
  { id: 4, label: 'Nozzle 4', fuel: 'Diesel' },
];
const SCAN_MS = 500, MATCHES = 2, MAX_JUMP = 5000;       // litres between two scans that looks suspicious
const LOG_KEY = 'meter-log-v1', GLYPH_KEY = 'glyph-templates-v1';
const inr = (n) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const jget = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

export default function Meter() {
  const [log, setLog] = useState(() => jget(LOG_KEY, []));
  const [nozzleId, setNozzleId] = useState('');
  const [scanning, setScanning] = useState(false);
  const [live, setLive] = useState('');
  const [seen, setSeen] = useState('');
  const [value, setValue] = useState('');
  const [status, setStatus] = useState('');
  const [msg, setMsg] = useState('');
  const video = useRef(), canvas = useRef(), maskRef = useRef(), stream = useRef(), timer = useRef();
  const templates = useRef(jget(GLYPH_KEY, null) || JSON.parse(JSON.stringify(seed)));
  const busy = useRef(false), streak = useRef({ val: '', n: 0 }), lastCap = useRef(null), liveRef = useRef(''), prevRef = useRef(null);

  useEffect(() => stop, []);
  const nz = NOZZLES.find((n) => n.id == nozzleId);
  const prev = nz ? log.find((e) => e.nozzle === nz.id) : null;       // newest first
  prevRef.current = prev ? prev.reading : null;
  const rate = nz ? RATES[nz.fuel] : 0;
  const litres = prev && value !== '' ? Math.round((value - prev.reading) * 1000) / 1000 : null;

  function stop() {
    clearInterval(timer.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null; setScanning(false);
  }

  async function start() {
    setMsg(''); setValue(''); setLive(''); setSeen(''); lastCap.current = null; liveRef.current = ''; streak.current = { val: '', n: 0 };
    if (!navigator.mediaDevices?.getUserMedia)
      return setMsg('Camera not available here. Open the site with https:// in Chrome/Safari (not inside WhatsApp/Instagram browser).');
    setScanning(true); setStatus('Requesting camera… tap Allow when asked');
    await new Promise((r) => setTimeout(r, 50));
    try {
      try { stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); }
      catch (e) { if (e.name === 'NotAllowedError') throw e; stream.current = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); }
      video.current.srcObject = stream.current; await video.current.play();
    } catch (e) {
      stop(); setStatus('');
      return setMsg(e.name === 'NotAllowedError' ? 'Camera permission denied. Tap the lock icon in the address bar > allow Camera, then try again.' : 'Camera error: ' + (e.message || e.name));
    }
    setStatus('Put the number line inside the box and hold steady…');
    timer.current = setInterval(scanOnce, SCAN_MS);
  }

  // Crop the guide box out of a video frame or still photo, clean it up and read it.
  function analyse(src, sw0, sh0) {
    const sw = sw0 * 0.9, sh = sh0 * 0.26;                                  // matches the guide box
    const H = 112, W = Math.round((sw / sh) * H), c = canvas.current;
    c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, (sw0 - sw) / 2, (sh0 - sh) / 2, sw, sh, 0, 0, W, H);
    const px = ctx.getImageData(0, 0, W, H).data, gray = new Uint8Array(W * H);
    for (let i = 0; i < gray.length; i++) gray[i] = 0.3 * px[i * 4] + 0.59 * px[i * 4 + 1] + 0.11 * px[i * 4 + 2];
    const r = readImage(gray, W, H, templates.current);
    lastCap.current = r.glyphs;
    const dbg = maskRef.current;                         // show what the reader sees (black = text)
    if (dbg) {
      dbg.width = W; dbg.height = H;
      const dctx = dbg.getContext('2d'), im = dctx.createImageData(W, H);
      for (let i = 0; i < W * H; i++) { const v = r.ink[i] ? 0 : 255; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
      dctx.putImageData(im, 0, 0);
    }
    setSeen(r.text); setLive(r.reading); liveRef.current = r.reading;
    return r;
  }

  function scanOnce() {
    const v = video.current;
    if (!v?.videoWidth || busy.current) return;
    busy.current = true;
    try {
      const r = analyse(v, v.videoWidth, v.videoHeight);
      const st = streak.current, val = r.reading;
      if (val && prevRef.current != null && (+val < prevRef.current || +val - prevRef.current > MAX_JUMP)) {
        setStatus(`Read ${val}, which doesn't fit the previous reading (${prevRef.current}). Keep steady…`); st.val = ''; st.n = 0; return;
      }
      if (val && val === st.val) st.n++; else { st.val = val; st.n = val ? 1 : 0; }
      if (val && st.n >= MATCHES) { navigator.vibrate?.(150); setValue(val); stop(); setStatus('Reading locked'); }
      else setStatus(val ? 'Reading… ' + val : 'Cannot read yet. Move closer so the number is about half the box height, keep it level and steady, reduce glare…');
    } catch (e) { setStatus('Scan error: ' + (e.message || e)); }
    finally { busy.current = false; }
  }

  // Take a sharp still photo (much clearer than a video frame) and read that.
  async function captureNow() {
    busy.current = true; setStatus('Taking a sharp photo…');
    let r = null;
    try {
      const v = video.current, track = stream.current?.getVideoTracks()[0];
      if (window.ImageCapture && track) {
        const bmp = await createImageBitmap(await new window.ImageCapture(track).takePhoto());
        const same = Math.abs(bmp.width / bmp.height - v.videoWidth / v.videoHeight) < 0.2;   // same orientation as the preview
        if (same) r = analyse(bmp, bmp.width, bmp.height);
      }
    } catch { /* fall back to the video frame */ }
    if (!r || !r.reading) { try { const r2 = analyse(video.current, video.current.videoWidth, video.current.videoHeight); if (!r || r2.reading) r = r2; } catch {} }
    navigator.vibrate?.(150);
    const val = r?.reading || '';
    stop(); busy.current = false; setValue(val);
    setStatus(val ? 'Captured. Check the number.' : 'Could not read it. Type the reading below. The app will learn this display.');
  }

  function confirm() {
    const typed = String(value).trim(), r = +typed;
    if (!(r >= 0)) return setMsg('Enter a valid reading.');
    if (prev && r < prev.reading) return setMsg(`⚠ Reading is lower than previous (${prev.reading}). Rescan or correct it.`);
    if (prev && r - prev.reading > MAX_JUMP && !window.confirm(`That is ${(r - prev.reading).toFixed(2)} L since the last reading. Save anyway?`)) return;
    let learned = false;
    if (lastCap.current?.length) { learned = learn(templates.current, lastCap.current, typed); if (learned) jset(GLYPH_KEY, templates.current); }
    const entry = { nozzle: nz.id, reading: r, at: Date.now(), litres: prev ? litres : null, amount: prev ? Math.round(litres * rate * 100) / 100 : null };
    const next = [entry, ...log]; setLog(next); jset(LOG_KEY, next);
    navigator.vibrate?.([60, 60, 60]);
    setMsg((prev ? `Saved: ${litres} L × ${inr(rate)} = ${inr(entry.amount)}` : 'Starting reading saved. Scan again later to get the sale.') + (learned ? ' (reader learned from this scan)' : ''));
    setValue(''); setLive(''); setStatus(''); lastCap.current = null;
  }

  const totals = NOZZLES.map((n) => { const es = log.filter((e) => e.nozzle === n.id);
    return { ...n, litres: es.reduce((a, e) => a + (e.litres || 0), 0), amount: es.reduce((a, e) => a + (e.amount || 0), 0) }; });

  return (
    <div className="grid">
      <div className="card">
        <h3>Scan pump meter</h3>
        <select value={nozzleId} onChange={(e) => { stop(); setValue(''); setMsg(''); setNozzleId(e.target.value); }}>
          <option value="">Select nozzle</option>
          {NOZZLES.map((n) => <option key={n.id} value={n.id}>{n.label} — {n.fuel} @ {inr(RATES[n.fuel])}/L</option>)}
        </select>
        {nz && (prev ? <small className="muted">Previous reading: <b>{prev.reading}</b> ({new Date(prev.at).toLocaleString()})</small>
          : <small className="muted">No previous reading – this scan becomes the starting point.</small>)}

        <div className="viewfinder" style={{ display: scanning ? 'block' : 'none' }}>
          <video ref={video} playsInline muted />
          <div className="guide" />
          <div className="live">{live || '…'}</div>
        </div>
        <canvas ref={canvas} style={{ display: scanning ? 'block' : 'none', width: '100%', borderRadius: 6, border: '1px solid #d1d5db' }} />
        <canvas ref={maskRef} style={{ display: scanning ? 'block' : 'none', width: '100%', borderRadius: 6, border: '1px solid #d1d5db' }} />
        {status && <small className="muted">{status}</small>}
        {scanning && <small className="muted">Reader sees: “{seen || '…'}” (? = not recognised)</small>}

        {nz && !scanning && (
          <label>Reading (type it exactly as shown, with all decimals, if the scan is wrong)
            <input type="number" step="0.001" value={value} onChange={(e) => setValue(e.target.value)} placeholder="e.g. 317635.470" style={{ width: '100%' }} /></label>
        )}
        {litres != null && <p className={litres < 0 ? 'err' : ''}>
          {value} − {prev.reading} = <b>{litres} L</b>{litres >= 0 && <> × {inr(rate)} = <b>{inr(litres * rate)}</b></>}</p>}

        <div className="row">
          {!scanning && <button className="primary" disabled={!nz} onClick={start}>📷 {value ? 'Rescan' : 'Start scanning'}</button>}
          {scanning && <button className="primary" onClick={captureNow}>📸 Capture (sharp photo)</button>}
          {scanning && <button onClick={stop}>Cancel</button>}
          {value !== '' && !scanning && <button className="primary" onClick={confirm}>Confirm</button>}
        </div>
        {msg && <p>{msg}</p>}
      </div>

      <div className="card">
        <h3>Totals</h3>
        <table><thead><tr><th>Nozzle</th><th>Fuel</th><th>Litres</th><th>Amount</th></tr></thead>
          <tbody>{totals.map((t) => <tr key={t.id}><td>{t.label}</td><td>{t.fuel}</td><td>{t.litres.toFixed(2)}</td><td>{inr(t.amount)}</td></tr>)}
            <tr><td colSpan="3"><b>Total</b></td><td><b>{inr(totals.reduce((a, t) => a + t.amount, 0))}</b></td></tr></tbody></table>
        <h3>History</h3>
        <table><thead><tr><th>Time</th><th>Nozzle</th><th>Reading</th><th>Litres</th><th>Amount</th></tr></thead>
          <tbody>{log.slice(0, 20).map((e, i) => <tr key={i}><td>{new Date(e.at).toLocaleString()}</td><td>{e.nozzle}</td><td>{e.reading}</td>
            <td>{e.litres ?? '—'}</td><td>{e.amount != null ? inr(e.amount) : '—'}</td></tr>)}</tbody></table>
        {log.length > 0 && <button onClick={() => { if (window.confirm('Clear all saved readings?')) { setLog([]); jset(LOG_KEY, []); } }}>Clear history</button>}
      </div>
    </div>
  );
}
