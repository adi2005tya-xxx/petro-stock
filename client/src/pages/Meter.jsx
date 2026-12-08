import { useEffect, useRef, useState } from 'react';
import { api, inr } from '../api.js';

const STABLE_HITS = 3;      // same number this many scans in a row = locked
const SCAN_MS = 500;
const MIN_DIGITS = 4;

// Keep digits (and one decimal point) only; choose the longest run.
function parseReading(text) {
  const runs = (text.replace(/[\s,]/g, '').match(/\d+(\.\d+)?/g) || []).sort((a, b) => b.length - a.length);
  return runs[0] && runs[0].replace('.', '').length >= MIN_DIGITS ? runs[0] : '';
}

export default function Meter() {
  const [nozzles, setNozzles] = useState([]);
  const [nozzleId, setNozzleId] = useState('');
  const [last, setLast] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [live, setLive] = useState('');          // current candidate
  const [locked, setLocked] = useState('');      // confirmed-by-stability value
  const [status, setStatus] = useState('');
  const [msg, setMsg] = useState('');
  const [history, setHistory] = useState([]);
  const [loadErr, setLoadErr] = useState('');
  const video = useRef(), canvas = useRef(), stream = useRef(), worker = useRef(), timer = useRef();
  const streak = useRef({ val: '', n: 0 });
  const busy = useRef(false);

  const loadHistory = () => api('/meter-readings').then(setHistory);
  useEffect(() => {
    api('/nozzles').then((n) => { setNozzles(n); if (n.length === 1) setNozzleId(String(n[0].id)); })
      .catch(() => setLoadErr('Cannot reach the server. Deploy the backend and set VITE_API_URL (see README).'));
    loadHistory().catch(() => {});
    return stop;
  }, []);
  useEffect(() => { setLast(null); if (nozzleId) api(`/nozzles/${nozzleId}/last-reading`).then(setLast); }, [nozzleId]);

  function stop() {
    clearInterval(timer.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setScanning(false);
  }

  async function start() {
    setMsg(''); setLocked(''); setLive(''); streak.current = { val: '', n: 0 };
    try {
      setStatus('Starting camera…');
      stream.current = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      video.current.srcObject = stream.current;
      await video.current.play();
      if (!worker.current) {
        setStatus('Loading digit reader…');
        const { createWorker } = await import('tesseract.js');
        worker.current = await createWorker('eng');
        await worker.current.setParameters({ tessedit_char_whitelist: '0123456789.', tessedit_pageseg_mode: '7' });
      }
      setScanning(true); setStatus('Hold the meter inside the box…');
      timer.current = setInterval(scanOnce, SCAN_MS);
    } catch (e) {
      stop();
      setStatus('');
      setMsg('Camera unavailable: ' + e.message + ' (the page must be opened over https and camera allowed)');
    }
  }

  async function scanOnce() {
    if (busy.current || !video.current?.videoWidth) return;
    busy.current = true;
    try {
      const v = video.current, c = canvas.current;
      // crop to the guide box (centre 80% wide x 22% tall)
      const sw = v.videoWidth * 0.8, sh = v.videoHeight * 0.22;
      const sx = (v.videoWidth - sw) / 2, sy = (v.videoHeight - sh) / 2;
      c.width = sw; c.height = sh;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(v, sx, sy, sw, sh, 0, 0, sw, sh);
      // grayscale + contrast stretch helps OCR on LCD/LED digits
      const img = ctx.getImageData(0, 0, sw, sh), d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const g = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
        const s = Math.max(0, Math.min(255, (g - 128) * 1.6 + 128));
        d[i] = d[i + 1] = d[i + 2] = s;
      }
      ctx.putImageData(img, 0, 0);
      const { data } = await worker.current.recognize(c);
      const val = parseReading(data.text);
      setLive(val);
      const s = streak.current;
      if (val && val === s.val) s.n++; else { s.val = val; s.n = val ? 1 : 0; }
      if (val && s.n >= STABLE_HITS) {
        navigator.vibrate?.(150);             // slight haptic buzz on lock
        setLocked(val); stop(); setStatus('Reading locked');
      }
    } catch { /* ignore a bad frame */ }
    busy.current = false;
  }

  async function confirm() {
    setMsg('');
    try {
      const r = await api('/meter-readings', { method: 'POST',
        body: { nozzle_id: +nozzleId, reading: +locked, source: 'camera', ocr_text: locked } });
      navigator.vibrate?.([60, 60, 60]);
      setMsg(r.baseline ? 'Starting reading saved. Sales will be calculated from the next scan.'
        : r.sale ? `Sale auto-calculated: ${r.sale.litres} L = ${inr(r.sale.amount)}` : 'No fuel dispensed since last reading.');
      setLocked(''); setLive(''); setStatus('');
      api(`/nozzles/${nozzleId}/last-reading`).then(setLast); loadHistory();
    } catch (e) { setMsg('⚠ ' + e.message); }
  }

  const nz = nozzles.find((n) => n.id == nozzleId);
  const shown = locked || live;
  const est = last && shown && nz ? shown - last.reading : null;

  return (
    <div className="grid">
      <div className="card">
        <h3>Scan pump meter</h3>
        {loadErr && <p className="err">{loadErr}</p>}
        {!loadErr && nozzles.length === 0 && <small className="muted">Loading nozzles…</small>}
        <select value={nozzleId} onChange={(e) => { stop(); setLocked(''); setNozzleId(e.target.value); }}>
          <option value="">Select nozzle</option>
          {nozzles.map((n) => <option key={n.id} value={n.id}>{n.label} — {n.fuel}</option>)}
        </select>
        {last && <small className="muted">Previous reading: <b>{last.reading}</b> ({new Date(last.read_at).toLocaleString()})</small>}
        {nozzleId && last === null && <small className="muted">No previous reading - this scan becomes the starting point.</small>}

        <div className="viewfinder" style={{ display: scanning || locked ? 'block' : 'none' }}>
          <video ref={video} playsInline muted />
          <div className={'guide' + (locked ? ' ok' : '')} />
          <div className="live">{shown || '…'}</div>
        </div>
        <canvas ref={canvas} style={{ display: 'none' }} />
        {status && <small className="muted">{status}</small>}

        {est != null && <p className={est < 0 ? 'err' : ''}>
          Dispensed: <b>{est.toFixed(2)} L</b>{est >= 0 && nz && <> → <b>{inr(est * nz.price_per_litre)}</b></>}</p>}

        {!scanning && !locked && <button className="primary" disabled={!nozzleId} onClick={start}>📷 Start scanning</button>}
        {scanning && <button onClick={stop}>Cancel</button>}
        {locked && <div className="row">
          <button className="primary" onClick={confirm}>Confirm {locked}</button>
          <button onClick={() => { setLocked(''); start(); }}>Rescan</button></div>}
        {msg && <p>{msg}</p>}
      </div>
      <div className="card">
        <h3>Recent scans</h3>
        <table><thead><tr><th>Time</th><th>Nozzle</th><th>Reading</th><th>Litres</th></tr></thead>
          <tbody>{history.map((r) => <tr key={r.id}><td>{new Date(r.read_at).toLocaleString()}</td><td>{r.nozzle}</td>
            <td>{r.reading}</td><td>{r.litres_since_last ?? '—'}</td></tr>)}</tbody></table>
      </div>
    </div>
  );
}
