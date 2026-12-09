import { useEffect, useRef, useState } from 'react';

const RATES = { Petrol: 101.05, Diesel: 95.67 };
const NOZZLES = [
  { id: 1, label: 'Nozzle 1', fuel: 'Petrol' },
  { id: 2, label: 'Nozzle 2', fuel: 'Petrol' },
  { id: 3, label: 'Nozzle 3', fuel: 'Diesel' },
  { id: 4, label: 'Nozzle 4', fuel: 'Diesel' },
];
const GAP_MS = 1200;         // pause between auto-reads (next read starts right after the previous one finishes)
const MATCHES = 1;           // lock on the first clear read; you still check it before Confirm
const MAX_TRIES = 8;         // then wait for "Read now"
const MAX_JUMP = 5000;       // litres between two readings that looks suspicious
const KEY = 'meter-log-v1';
const inr = (n) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const loadLog = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const saveLog = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch {} };

export default function Meter() {
  const [log, setLog] = useState(loadLog);
  const [nozzleId, setNozzleId] = useState('');
  const [scanning, setScanning] = useState(false);
  const [live, setLive] = useState('');
  const [value, setValue] = useState('');
  const [status, setStatus] = useState('');
  const [msg, setMsg] = useState('');
  const video = useRef(), canvas = useRef(), stream = useRef(), timer = useRef();
  const streak = useRef({ val: '', n: 0, tries: 0 }), busy = useRef(false), prevRef = useRef(null);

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
    setMsg(''); setValue(''); setLive(''); streak.current = { val: '', n: 0, tries: 0 };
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
    setStatus('Point at the pump display so the number is clear. Reading automatically…');
    timer.current = setTimeout(() => readFrame(false), 600);
  }

  // Grab the best image we can (sharp still if the browser supports it, else the video frame) as a base64 JPEG.
  async function grab(sharp) {
    const v = video.current, c = canvas.current;
    let src = v, sw = v.videoWidth, sh = v.videoHeight;
    if (sharp && window.ImageCapture) {
      try {
        const track = stream.current.getVideoTracks()[0];
        const bmp = await createImageBitmap(await new window.ImageCapture(track).takePhoto());
        src = bmp; sw = bmp.width; sh = bmp.height;
      } catch { /* use the video frame */ }
    }
    const scale = Math.min(1, 960 / Math.max(sw, sh));
    c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.75).split(',')[1];
  }

  async function readFrame(manual) {
    if (busy.current || !video.current?.videoWidth) return;
    busy.current = true;
    const st = streak.current; st.tries++;
    try {
      setStatus('Reading…');
      const image = await grab(manual);
      const res = await fetch('/api/read-meter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Reader unavailable (' + res.status + ')');
      const val = j.reading;
      setLive(val || '');
      if (val && prevRef.current != null && (+val < prevRef.current || +val - prevRef.current > MAX_JUMP)) {
        setStatus(`Read ${val}, which doesn't fit the previous reading (${prevRef.current}). Adjust and try again…`); st.val = ''; st.n = 0;
      } else if (val) {
        if (val === st.val) st.n++; else { st.val = val; st.n = 1; }
        if (manual || st.n >= MATCHES) { navigator.vibrate?.(150); setValue(val); stop(); setStatus('Reading locked. Check it and Confirm.'); }
        else setStatus('Reading… ' + val + ' (confirming)');
      } else setStatus('Cannot see the number clearly. Move closer, hold steady, reduce glare…');
      if (stream.current && st.tries >= MAX_TRIES) setStatus('Tap “Read now” when the display is clear.');
      else if (stream.current && !manual) timer.current = setTimeout(() => readFrame(false), GAP_MS);
    } catch (e) {
      clearTimeout(timer.current);
      setStatus(''); setMsg('Reader error: ' + (e.message || e) + '. You can type the reading below.');
    }
    busy.current = false;
  }

  function confirm() {
    const typed = String(value).trim(), r = +typed;
    if (!(r >= 0) || typed === '') return setMsg('Enter a valid reading.');
    if (prev && r < prev.reading) return setMsg(`⚠ Reading is lower than previous (${prev.reading}). Rescan or correct it.`);
    if (prev && r - prev.reading > MAX_JUMP && !window.confirm(`That is ${(r - prev.reading).toFixed(2)} L since the last reading. Save anyway?`)) return;
    const entry = { nozzle: nz.id, reading: r, at: Date.now(), litres: prev ? litres : null, amount: prev ? Math.round(litres * rate * 100) / 100 : null };
    const next = [entry, ...log]; setLog(next); saveLog(next);
    navigator.vibrate?.([60, 60, 60]);
    setMsg(prev ? `Saved: ${litres} L × ${inr(rate)} = ${inr(entry.amount)}` : 'Starting reading saved. Scan again later to get the sale.');
    setValue(''); setLive(''); setStatus('');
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
          <div className="live">{live || '…'}</div>
        </div>
        <canvas ref={canvas} style={{ display: 'none' }} />
        {status && <small className="muted">{status}</small>}

        {nz && !scanning && (
          <label>Reading (correct it if the scan is wrong)
            <input type="number" step="0.001" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Or type the reading" style={{ width: '100%' }} /></label>
        )}
        {litres != null && <p className={litres < 0 ? 'err' : ''}>
          {value} − {prev.reading} = <b>{litres} L</b>{litres >= 0 && <> × {inr(rate)} = <b>{inr(litres * rate)}</b></>}</p>}

        <div className="row">
          {!scanning && <button className="primary" disabled={!nz} onClick={start}>📷 {value ? 'Rescan' : 'Start scanning'}</button>}
          {scanning && <button className="primary" onClick={() => readFrame(true)}>📸 Read now</button>}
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
        {log.length > 0 && <button onClick={() => { if (window.confirm('Clear all saved readings?')) { setLog([]); saveLog([]); } }}>Clear history</button>}
      </div>
    </div>
  );
}
