import { useEffect, useMemo, useRef, useState } from 'react';
import { NOZZLES } from '../config.js';
import { useSettings } from '../settings.js';
import { Icon } from '../components.jsx';
import Sheet from '../touch/Sheet.jsx';
import { fmtL, num } from './fmt.js';
import { resolveMeter } from './resolve.js';
import Scanner from '../pages/Scanner.jsx';
import { shrinkJpeg } from './shrink.js';
import { tr } from '../i18n.js';

/* ---------- 3. Meter readings: one card per machine, one row per nozzle, a big keypad sheet to type the reading ---------- */
const LABELS = 'nozzle-labels-v1';
const getLabels = () => { try { return JSON.parse(localStorage.getItem(LABELS)) || {}; } catch { return {}; } };
const setLabel = (label, id) => { try { localStorage.setItem(LABELS, JSON.stringify({ ...getLabels(), [label]: id })); } catch { /* ignore */ } };
const grp = (s) => { if (s === '' || s == null) return ''; const [i, d] = String(s).split('.'); const g = Number(i || 0).toLocaleString('en-IN'); return d !== undefined ? g + '.' + d : g; };      // Indian grouping while typing

function Keypad({ initial, onChange }) {
  const [v, setV] = useState(initial === '' || initial == null ? '' : String(initial));
  const fresh = useRef(v !== '');                                   // a prefilled number is replaced by the first digit
  const set = (x) => { setV(x); onChange(x); };
  const press = (k) => {
    if (k === 'del') { if (fresh.current) { fresh.current = false; return set(''); } return set(v.slice(0, -1)); }
    let cur = fresh.current ? '' : v; fresh.current = false;
    if (k === '.') { if (cur.includes('.')) return; cur = (cur || '0') + '.'; }
    else { if (cur.includes('.') && cur.split('.')[1].length >= 3) return; if (cur.length >= 12) return; cur += k; }
    set(cur);
  };
  return (
    <>
      <div className="mk-display" data-testid="meter-draft">{v === '' ? <span className="mk-ph">0</span> : grp(v)}</div>
      <div className="mk-pad">{['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'].map((k) => (
        <button key={k} type="button" className="mk-key" aria-label={k === 'del' ? tr('meter.delete') : k} onClick={() => press(k)}>{k === 'del' ? '⌫' : k}</button>))}</div>
    </>
  );
}

function MeterRow({ n, m, prevLitres, act, acked, setAck, cl, active, flash, onOpen }) {
  const BIG_JUMP_LITRES = useSettings().calc.big_jump;
  const closing = num(cl);
  const lower = closing != null && m.opening != null && closing < m.opening;                 // below the opening reading: refused, unless the meter was reset
  const reset = !!m.reset_reason && lower;
  const litres = closing != null && m.opening != null ? (reset ? Math.round(closing * 1000) / 1000 : lower ? null : Math.round((closing - m.opening) * 1000) / 1000) : null;
  const unusual = litres !== null && litres >= 0 && !reset && (litres > BIG_JUMP_LITRES || (prevLitres != null && prevLitres > 0 && litres > prevLitres * 3 + 200));
  const canSave = closing === null || !lower || !!m.reset_reason;
  const save = () => { if (canSave && closing !== m.closing && (closing !== null || m.closing != null)) act({ action: 'meter', nozzle_id: n.id, closing, source: 'manual' }); };
  useEffect(() => { if (closing === null || closing === m.closing || !canSave) return undefined; const t = setTimeout(save, 450); return () => clearTimeout(t); }, [cl]);      // saves by itself shortly after the reading is set   // eslint-disable-line react-hooks/exhaustive-deps
  async function markReset() {
    const reason = window.prompt(`${n.label}: why is the closing reading lower than the opening one? (meter reset or rolled over; kept in the history)`); if (!reason || reason.trim().length < 3) return;
    await act({ action: 'meter', nozzle_id: n.id, closing, rollover: true, reason: reason.trim(), source: 'manual' });
  }
  return (
    <div className="mr2" data-nz={n.id}>
      <div className="mr2-line">
        <div className="mr2-name"><b>{n.label}</b><small>({fmtL(m.opening)})</small></div>
        <button type="button" data-testid={'meter-box-' + n.id} className={'mr2-box' + (cl !== '' ? ' filled' : '') + (active ? ' focus' : '') + (flash ? ' flash' : '') + (lower && !reset ? ' bad' : '')} onClick={onOpen} aria-label={n.label}>
          {cl !== '' ? grp(cl) : <span className="mr2-ph">{tr('meter.ph')}</span>}{active && <i className="mr2-caret" />}</button>
      </div>
      {lower && !m.reset_reason && <div className="lowmsg" role="alert" data-testid={'low-' + n.id}><span>Closing reading cannot be less than opening ({fmtL(m.opening)}). If the meter was reset, tap “Meter reset / rolled over”.</span><button type="button" data-testid={'reset-' + n.id} onClick={markReset}>Meter reset / rolled over</button></div>}
      {m.reset_reason && lower && <div className="warnbox">Meter reset: {m.reset_reason}{m.reset_by ? ` (${m.reset_by})` : ''}. It counts again from zero.</div>}
      {unusual && !acked && <div className="warnbox">{fmtL(litres)} L is high{prevLitres ? ` (last shift ${fmtL(prevLitres)} L)` : ''}. <button onClick={() => setAck(true)}>It is correct</button></div>}
    </div>
  );
}

export function MeterStep({ data, act, onReady, bind }) {
  const BIG_JUMP_LITRES = useSettings().calc.big_jump;
  const rates = data.shift.rates;
  const m = (id) => data.meters.find((x) => x.nozzle_id === id) || {};
  const live = NOZZLES.filter((n) => !m(n.id).not_in_use);                   // nozzles marked "not in use" are left out of this screen
  const [vals, setVals] = useState(() => Object.fromEntries(NOZZLES.map((n) => [n.id, m(n.id).closing != null ? String(m(n.id).closing) : ''])));
  const lastServer = useRef(Object.fromEntries(NOZZLES.map((n) => [n.id, m(n.id).closing ?? null])));
  useEffect(() => {                                   // a reading that arrives from the server (a scan) fills the box, unless something typed there has not been saved yet
    for (const n of NOZZLES) {
      const s = m(n.id).closing ?? null, was = lastServer.current[n.id];
      if (s === was) continue;
      lastServer.current[n.id] = s;
      setVals((p) => { const loc = num(p[n.id] ?? ''); return (loc === null || loc === was) && String(s ?? '') !== p[n.id] ? { ...p, [n.id]: s != null ? String(s) : '' } : p; });
    }
  }, [data.meters]);          // eslint-disable-line react-hooks/exhaustive-deps
  const [sheet, setSheet] = useState(null);                // the nozzle whose reading is being typed
  const [flash, setFlash] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [pick, setPick] = useState(null);                  // {reading, label}: scanned but the meter is unclear
  const [acks, setAcks] = useState({});
  const loc = useMemo(() => Object.fromEntries(NOZZLES.map((n) => [n.id, num(vals[n.id] ?? '')])), [vals]);
  const unusual = (id) => { const x = m(id), c = loc[id]; if (c == null || x.opening == null) return false; const l = c - x.opening; const p = data.prev_litres?.[id];
    return l >= 0 && (l > BIG_JUMP_LITRES || (p != null && p > 0 && l > p * 3 + 200)); };
  const okOf = (n) => { const x = m(n.id), c = loc[n.id]; return x.opening != null && c != null && (c >= x.opening || !!x.reset_reason) && (!unusual(n.id) || acks[n.id]); };
  const filled = live.filter((n) => loc[n.id] != null).length, left = live.length - filled;
  useEffect(() => {
    const ready = NOZZLES.every((n) => (m(n.id).not_in_use ? true : okOf(n)));
    const saved = NOZZLES.every((n) => loc[n.id] === (m(n.id).closing ?? null) || m(n.id).not_in_use);
    onReady({ ready, saved, left });
  });
  // the bottom button: with readings missing it takes you to the first one (and lights it up) instead of doing nothing
  const showFirstEmpty = () => {
    const n = live.find((x) => loc[x.id] == null) || live.find((x) => !okOf(x)); if (!n) return;
    const el = document.querySelector(`[data-nz="${n.id}"]`); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFlash(n.id); setTimeout(() => setFlash((f) => (f === n.id ? null : f)), 1600);
  };
  useEffect(() => { bind?.(showFirstEmpty); });

  const setVal = (id, v) => { setVals((p) => ({ ...p, [id]: v })); setAcks((a) => ({ ...a, [id]: false })); };
  const saveClosing = async (id, reading, label, image) => {
    setAcks((a) => ({ ...a, [id]: false })); if (label) setLabel(label, id);
    let photo; try { photo = image ? await shrinkJpeg(image) : undefined; } catch { photo = undefined; }                  // the picture is kept with the reading (a small copy)
    return act({ action: 'meter', nozzle_id: id, closing: Number(reading), source: 'scan', ...(photo ? { photo } : {}) });
  };
  async function onScanResult({ reading, label, image }) {
    const id = resolveMeter({ meters: data.meters, reading, label, labels: getLabels(), maxJump: BIG_JUMP_LITRES });
    if (!id) { setScanning(false); setPick({ reading, label, image }); return { done: true }; }
    const n = NOZZLES.find((x) => x.id === id);
    const d = await saveClosing(id, reading, label, image);
    const rest = live.filter((x) => !(d ? d.meters : data.meters).find((y) => y.nozzle_id === x.id && y.closing != null));
    return rest.length ? { message: `✓ ${n.label} ${fmtL(Number(reading))}. Next: ${rest[0].label}` } : { message: `✓ ${n.label} ${fmtL(Number(reading))}`, done: true };
  }

  // the machines in the pump's order, each with its active nozzles
  const machines = [...new Set(live.map((n) => n.machine))].map((no) => { const list = live.filter((n) => n.machine === no); return { no, name: list[0].machine_name, list }; });
  const nextEmpty = (id) => { const i = live.findIndex((n) => n.id === id); return [...live.slice(i + 1), ...live.slice(0, i)].find((n) => loc[n.id] == null) || null; };
  const open = sheet ? NOZZLES.find((n) => n.id === sheet) : null;
  const draft = useRef('');
  const commit = () => { if (!open || draft.current === '' || draft.current === '.') return; setVal(open.id, draft.current); const nx = nextEmpty(open.id); draft.current = nx ? (vals[nx.id] ?? '') : ''; setSheet(nx && nx.id !== open.id ? nx.id : null); };

  return (
    <>
      <div className="mr2-top"><span className="muted">{tr('meter.enter')}</span><span className={'mr2-pill' + (left === 0 ? ' done' : '')} data-testid="meter-filled">{tr('meter.filled', { a: filled, t: live.length })}</span></div>
      {machines.map((g) => (
        <div key={g.no} className="card mr2-card">
          <h3>{g.name ? tr('meter.machine', { m: g.name }) : tr('meter.machineOne')}</h3>
          <div className="mr2-cols"><span>{tr('meter.colNozzle')}</span><span>{tr('meter.colNow')}</span></div>
          {g.list.map((n) => (
            <MeterRow key={n.id} n={n} m={m(n.id)} prevLitres={data.prev_litres?.[n.id]} act={act} cl={vals[n.id] ?? ''} active={sheet === n.id} flash={flash === n.id}
              acked={!!acks[n.id]} setAck={(v) => setAcks((a) => ({ ...a, [n.id]: v }))} onOpen={() => { draft.current = vals[n.id] ?? ''; setSheet(n.id); }} />))}
        </div>))}
      {open && (
        <Sheet key={open.id} title={`${open.machine_name ? open.machine_name + ' · ' : ''}${open.label} · ${tr('meter.start', { x: fmtL(m(open.id).opening) })}`} onClose={() => setSheet(null)}
          footer={<div className="mk-foot"><button type="button" onClick={() => setSheet(null)}>{tr('meter.cancel')}</button><button type="button" className="primary" data-testid="meter-save-next" onClick={commit}>{tr('meter.saveNext')}</button></div>}>
          <div className="mk-scanrow"><button type="button" className="mk-scan" onClick={() => { setSheet(null); setScanning(true); }}><Icon name="camera" size={20} /> {tr('meter.scan')}</button></div>
          <Keypad key={open.id} initial={vals[open.id] ?? ''} onChange={(v) => { draft.current = v; }} />
        </Sheet>)}
      {scanning && <Scanner multi onResult={onScanResult} onClose={() => setScanning(false)} />}
      {pick && (
        <div className="modal"><div className="modalcard"><h3>Which meter?</h3>
          <p style={{ margin: 0 }}><b>{pick.reading}</b>{pick.label ? ` (tag ${pick.label})` : ''}</p>
          <div className="row" style={{ flexWrap: 'wrap' }}>{live.map((n) => <button key={n.id} style={{ flex: '1 1 40%' }} onClick={async () => { await saveClosing(n.id, pick.reading, pick.label, pick.image); setPick(null); }}>{n.label}</button>)}</div>
          <button onClick={() => setPick(null)}>Cancel</button></div></div>)}
    </>
  );
}
