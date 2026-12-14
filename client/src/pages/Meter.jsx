import { useEffect, useRef, useState } from 'react';

import { RATES } from '../config.js';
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
const KEY = 'meter-log-v1', LABEL_KEY = 'nozzle-labels-v1';
const NEAR_L = 3000;         // a reading within this many litres above a nozzle's last reading can identify it
const inr = (n) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const loadLog = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const saveLog = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch {} };
const loadLabels = () => { try { return JSON.parse(localStorage.getItem(LABEL_KEY)) || {}; } catch { return {}; } };
const saveLabels = (l) => { try { localStorage.setItem(LABEL_KEY, JSON.stringify(l)); } catch {} };

export default function Meter() {
  const [log, setLog] = useState(loadLog);
  const [labels, setLabels] = useState(loadLabels);        // display tag (e.g. "1N", "A1") -> nozzle id
  const [tag, setTag] = useState('');                       // tag seen on the last read
  const [pickTag, setPickTag] = useState('');               // new tag waiting for the user to say which nozzle it is
  const [auto, setAuto] = useState('');                      // how the nozzle was identified
  const [nozzleId, setNozzleId] = useState('');
  const [scanning, setScanning] = useState(false);
  const [live, setLive] = useState('');
  const [value, setValue] = useState('');
  const [status, setStatus] = useState('');
  const [msg, setMsg] = useState('');
  const video = useRef(), canvas = useRef(), stream = useRef(), timer = useRef();
  const streak = useRef({ val: '', n: 0, tries: 0 }), busy = useRef(false), prevRef = useRef(null);
  const logRef = useRef(log), labelsRef = useRef(labels), nozzleRef = useRef(''), manualRef = useRef(false);

  useEffect(() => stop, []);
  const nz = NOZZLES.find((n) => n.id == nozzleId);
  const prev = nz ? log.find((e) => e.nozzle === nz.id) : null;       // newest first
  prevRef.current = prev ? prev.reading : null;
  logRef.current = log; labelsRef.current = labels; nozzleRef.current = nozzleId;
  const rate = nz ? RATES[nz.fuel] : 0;
  const litres = prev && value !== '' ? Math.round((value - prev.reading) * 1000) / 1000 : null;

  function stop() {
    clearInterval(timer.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null; setScanning(false);
  }

  async function start() {
    setMsg(''); setValue(''); setLive(''); setTag(''); setPickTag(''); setAuto('');
    manualRef.current = manualRef.current && !!nozzleRef.current;   // only a nozzle picked by hand (not auto-detected) is kept
    streak.current = { val: '', n: 0, tries: 0 };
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

  // Work out which nozzle a reading belongs to: display tag -> learned mapping, else nearest previous counter.
  function resolveNozzle(label, val) {
    if (label && labelsRef.current[label]) return { id: labelsRef.current[label], how: `display tag “${label}”` };
    const near = NOZZLES.map((n) => ({ n, e: logRef.current.find((x) => x.nozzle === n.id) }))
      .filter((c) => c.e && +val >= c.e.reading && +val - c.e.reading <= NEAR_L);
    if (near.length === 1) return { id: near[0].n.id, how: `closest to ${near[0].n.label}'s last reading` };
    return null;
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
      setLive(val || ''); setTag(j.label || '');
      let prevR = prevRef.current;
      if (val && !manualRef.current) {                        // auto-detect which nozzle this is
        const f = resolveNozzle(j.label, val);
        if (f) { setNozzleId(String(f.id)); nozzleRef.current = String(f.id); setAuto(f.how); setPickTag('');
          const pe = logRef.current.find((x) => x.nozzle === f.id); prevR = pe ? pe.reading : null; }
        else prevR = null;
      }
      if (val && prevR != null && (+val < prevR || +val - prevR > MAX_JUMP)) {
        setStatus(`Read ${val}, which doesn't fit the previous reading (${prevR}). Adjust and try again…`); st.val = ''; st.n = 0;
      } else if (val) {
        if (val === st.val) st.n++; else { st.val = val; st.n = 1; }
        if (manual || st.n >= MATCHES) {
          navigator.vibrate?.(150); setValue(val); stop();
          if (!nozzleRef.current && j.label) setPickTag(j.label);       // unknown tag: ask once which nozzle it is
          setStatus(nozzleRef.current ? 'Reading locked. Check it and Confirm.' : 'Reading locked. Which nozzle is this?');
        }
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
    if (!nz) return setMsg('Choose the nozzle first.');
    if (!(r >= 0) || typed === '') return setMsg('Enter a valid reading.');
    if (prev && r < prev.reading) return setMsg(`⚠ Reading is lower than previous (${prev.reading}). Rescan or correct it.`);
    if (prev && r - prev.reading > MAX_JUMP && !window.confirm(`That is ${(r - prev.reading).toFixed(2)} L since the last reading. Save anyway?`)) return;
    if (tag && labelsRef.current[tag] !== nz.id) { const nl = { ...labelsRef.current, [tag]: nz.id }; setLabels(nl); saveLabels(nl); }   // remember tag -> nozzle
    const entry = { nozzle: nz.id, reading: r, at: Date.now(), litres: prev ? litres : null, amount: prev ? Math.round(litres * rate * 100) / 100 : null };
    const next = [entry, ...log]; setLog(next); saveLog(next);
    navigator.vibrate?.([60, 60, 60]);
    setMsg(prev ? `Saved: ${litres} L × ${inr(rate)} = ${inr(entry.amount)}` : 'Starting reading saved. Scan again later to get the sale.');
    setValue(''); setLive(''); setStatus(''); setTag(''); setAuto(''); setPickTag('');
    setNozzleId(''); nozzleRef.current = ''; manualRef.current = false;     // next scan auto-detects again
  }

  const totals = NOZZLES.map((n) => { const es = log.filter((e) => e.nozzle === n.id);
    return { ...n, litres: es.reduce((a, e) => a + (e.litres || 0), 0), amount: es.reduce((a, e) => a + (e.amount || 0), 0) }; });

  return (
    <div className="grid">
      <div className="card">
        <h3>Scan pump meter</h3>
        <select value={nozzleId} onChange={(e) => { if (!scanning) { setValue(''); setMsg(''); } if (scanning) stop(); setNozzleId(e.target.value); setPickTag(''); setAuto(e.target.value ? 'chosen by you' : ''); manualRef.current = !!e.target.value; }}>
          <option value="">Auto-detect nozzle</option>
          {NOZZLES.map((n) => <option key={n.id} value={n.id}>{n.label} — {n.fuel} @ {inr(RATES[n.fuel])}/L</option>)}
        </select>
        {nz && auto && <small className="muted">Nozzle: <b>{nz.label}</b> ({auto})</small>}
        {pickTag && !nz && (
          <div className="card" style={{ background: '#fef3c7' }}>
            <b>New display tag “{pickTag}”. Which nozzle is it?</b>
            <div className="row">{NOZZLES.map((n) => <button key={n.id} onClick={() => { setNozzleId(String(n.id)); nozzleRef.current = String(n.id); setAuto(`display tag “${pickTag}” (saved)`); setPickTag(''); }}>{n.label}<br /><small>{n.fuel}</small></button>)}</div>
          </div>)}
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
          {!scanning && <button className="primary" onClick={start}>📷 {value ? 'Rescan' : 'Start scanning'}</button>}
          {scanning && <button className="primary" onClick={() => readFrame(true)}>📸 Read now</button>}
          {scanning && <button onClick={stop}>Cancel</button>}
          {value !== '' && !scanning && <button className="primary" onClick={confirm}>Confirm</button>}
        </div>
        {msg && <p>{msg}</p>}
      </div>

      <div className="card">
        <h3>Totals</h3>
        <table><thead><tr><th>Nozzle</th><th>Fuel</th><th>Litres</th><th>Amount</th></tr></thead>
          <tbody>{totals.map((t) => <tr key={t.id}><td>{t.label}</td><td><span className={'fuel ' + t.fuel}>{t.fuel}</span></td><td>{t.litres.toFixed(2)}</td><td>{inr(t.amount)}</td></tr>)}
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
