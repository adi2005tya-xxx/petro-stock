import { useEffect, useRef, useState } from 'react';

const RATES = { Petrol: 101.05, Diesel: 95.67 };
const NOZZLES = [
  { id: 1, label: 'Nozzle 1', fuel: 'Petrol' },
  { id: 2, label: 'Nozzle 2', fuel: 'Petrol' },
  { id: 3, label: 'Nozzle 3', fuel: 'Diesel' },
  { id: 4, label: 'Nozzle 4', fuel: 'Diesel' },
];
const STABLE_HITS = 2, SCAN_MS = 500, MIN_DIGITS = 3;
const KEY = 'meter-log-v1';
const inr = (n) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const loadLog = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const saveLog = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch {} };

function parseReading(text) {
  const runs = (text.replace(/[\s,]/g, '').match(/\d+(\.\d+)?/g) || []).sort((a, b) => b.length - a.length);
  return runs[0] && runs[0].replace('.', '').length >= MIN_DIGITS ? runs[0] : '';
}

export default function Meter() {
  const [log, setLog] = useState(loadLog);          // [{nozzle, reading, at, litres, amount}]
  const [nozzleId, setNozzleId] = useState('');
  const [scanning, setScanning] = useState(false);
  const [live, setLive] = useState('');
  const [value, setValue] = useState('');           // locked / typed reading
  const [status, setStatus] = useState('');
  const [seen, setSeen] = useState('');
  const [msg, setMsg] = useState('');
  const video = useRef(), canvas = useRef(), stream = useRef(), worker = useRef(), timer = useRef();
  const lastVal = useRef(''), streak = useRef({ val: '', n: 0 }), busy = useRef(false);

  useEffect(() => stop, []);
  const nz = NOZZLES.find((n) => n.id == nozzleId);
  const prev = nz ? log.find((e) => e.nozzle === nz.id) : null;   // newest first
  const rate = nz ? RATES[nz.fuel] : 0;
  const litres = prev && value !== '' ? Math.round((value - prev.reading) * 100) / 100 : null;

  function stop() {
    clearInterval(timer.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null; setScanning(false);
  }

  async function start() {
    setMsg(''); setValue(''); setLive(''); streak.current = { val: '', n: 0 };
    if (!navigator.mediaDevices?.getUserMedia) {
      return setMsg('Camera not available here. Open the site with https:// in Chrome/Safari (not inside WhatsApp/Instagram browser).');
    }
    setScanning(true);                       // show the viewfinder first so the video can play
    setStatus('Requesting camera… tap Allow when asked');
    await new Promise((r) => setTimeout(r, 50));
    try {
      try {
        stream.current = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } }, audio: false });
      } catch (e) {
        if (e.name === 'NotAllowedError') throw e;
        stream.current = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });  // any camera
      }
      video.current.srcObject = stream.current;
      await video.current.play();
    } catch (e) {
      stop(); setStatus('');
      return setMsg(e.name === 'NotAllowedError'
        ? 'Camera permission denied. Tap the lock icon in the address bar > allow Camera, then try again.'
        : 'Camera error: ' + (e.message || e.name));
    }
    try {
      if (!worker.current) {
        setStatus('Camera on. Loading digit reader (first time needs internet)…');
        const { createWorker } = await import('tesseract.js');
        worker.current = await createWorker('eng');
        await worker.current.setParameters({ tessedit_char_whitelist: '0123456789.', tessedit_pageseg_mode: '7', user_defined_dpi: '300' });
      }
      setStatus('Hold the meter inside the box…');
      timer.current = setInterval(scanOnce, SCAN_MS);
    } catch (e) {
      setStatus('');
      setMsg('Digit reader failed to load: ' + (e.message || e) + '. Check internet, or type the reading below.');
    }
  }

  // Otsu threshold on a grayscale array
  function otsu(gray) {
    const h = new Array(256).fill(0); gray.forEach((g) => h[g]++);
    const total = gray.length; let sum = 0; for (let i = 0; i < 256; i++) sum += i * h[i];
    let wB = 0, sB = 0, best = 0, th = 128;
    for (let i = 0; i < 256; i++) {
      wB += h[i]; if (!wB) continue; const wF = total - wB; if (!wF) break;
      sB += i * h[i]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2;
      if (v > best) { best = v; th = i; }
    }
    return th;
  }

  async function scanOnce() {
    if (busy.current || !video.current?.videoWidth) return;
    busy.current = true;
    try {
      const v = video.current, c = canvas.current;
      const sw = v.videoWidth * 0.9, sh = v.videoHeight * 0.34;
      const scale = 140 / sh;                       // normalise height so digits are a good size for OCR
      const W = Math.round(sw * scale), H = 140;
      c.width = W; c.height = H;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, 0, 0, W, H);
      const px = ctx.getImageData(0, 0, W, H);
      const gray = new Uint8Array(W * H);
      for (let i = 0; i < gray.length; i++) gray[i] = 0.3 * px.data[i * 4] + 0.59 * px.data[i * 4 + 1] + 0.11 * px.data[i * 4 + 2];
      const th = otsu(gray);
      let best = null;
      for (const invert of [false, true]) {          // dark-on-light, then light-on-dark
        const out = ctx.createImageData(W, H);
        for (let i = 0; i < gray.length; i++) {
          const on = invert ? gray[i] <= th : gray[i] > th;     // text -> black on white background
          const val = on ? 255 : 0;
          out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = invert ? 255 - val : val; out.data[i * 4 + 3] = 255;
        }
        ctx.putImageData(out, 0, 0);
        const { data } = await worker.current.recognize(c);
        const val = parseReading(data.text);
        const score = val ? data.confidence + val.replace('.', '').length : -1;
        if (!best || score > best.score) best = { val, score, text: data.text, img: out };
      }
      ctx.putImageData(best.img, 0, 0);               // show what the reader used
      setSeen((best.text || '').trim().slice(0, 40));
      setLive(best.val);
      const val = best.val, st = streak.current;
      if (val && val === st.val) st.n++; else { st.val = val; st.n = val ? 1 : 0; }
      if (val && st.n >= STABLE_HITS) { navigator.vibrate?.(150); setValue(val); stop(); setStatus('Reading locked'); }
    } catch (e) { setStatus('Scan error: ' + (e.message || e)); }
    busy.current = false;
  }

  function confirm() {
    const r = +value;
    if (prev && r < prev.reading) return setMsg(`⚠ Reading is lower than previous (${prev.reading}). Rescan or correct it.`);
    const entry = { nozzle: nz.id, reading: r, at: Date.now(), litres: prev ? litres : null, amount: prev ? Math.round(litres * rate * 100) / 100 : null };
    const next = [entry, ...log]; setLog(next); saveLog(next);
    navigator.vibrate?.([60, 60, 60]);
    setMsg(prev ? `Saved: ${litres} L × ${inr(rate)} = ${inr(entry.amount)}` : 'Starting reading saved. Scan again later to get the sale.');
    setValue(''); setLive(''); setStatus('');
  }

  const totals = NOZZLES.map((n) => ({ ...n, litres: log.filter((e) => e.nozzle === n.id).reduce((a, e) => a + (e.litres || 0), 0),
    amount: log.filter((e) => e.nozzle === n.id).reduce((a, e) => a + (e.amount || 0), 0) }));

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
        {status && <small className="muted">{status}</small>}
        {scanning && <small className="muted">Reader sees: “{seen || 'nothing yet'}”</small>}

        {(value !== '' || (nz && !scanning)) && nz && (
          <label>Reading (correct it if the scan is wrong)
            <input type="number" step="0.01" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Or type the reading" style={{ width: '100%' }} /></label>
        )}
        {litres != null && <p className={litres < 0 ? 'err' : ''}>
          {value} − {prev.reading} = <b>{litres} L</b>{litres >= 0 && <> × {inr(rate)} = <b>{inr(litres * rate)}</b></>}</p>}

        <div className="row">
          {!scanning && <button className="primary" disabled={!nz} onClick={start}>📷 {value ? 'Rescan' : 'Start scanning'}</button>}
          {scanning && <button className="primary" disabled={!live} onClick={() => { navigator.vibrate?.(150); setValue(live); stop(); setStatus('Reading captured'); }}>Capture now</button>}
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
        {log.length > 0 && <button onClick={() => { if (confirm_('Clear all saved readings?')) { setLog([]); saveLog([]); } }}>Clear history</button>}
      </div>
    </div>
  );
}
const confirm_ = (m) => window.confirm(m);
