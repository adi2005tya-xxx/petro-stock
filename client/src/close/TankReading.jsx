import { useEffect, useMemo, useRef, useState } from 'react';
import { api, getAuth } from '../api.js';
import { TANKS } from '../config.js';
import { FieldMsg } from '../ui.jsx';
import { tr } from '../i18n.js';
import { describeDip, parseDip } from './dip.js';
import { fmtL } from './fmt.js';
import { DEFAULT_DIP_CHART } from '../../shared/dipchart.js';

// Step 2: the tank reading. The dip stick goes in, the manager types where the fuel mark ends (cm.mm), the cutaway fills to that level,
// and the litres come from the tank's dip chart. Saved on the phone at once, sent to the server in the background.
const round10 = (n) => Math.round(n / 10) * 10;
const reduced = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
const who = () => { const a = getAuth(); return (a && (a.name || a.role)) || 'me'; };
const viewKey = () => 'tank-simple-' + who();

// ---------- the cutaway ----------
// A horizontal cylinder under the ground. The fuel is one rectangle that slides up and down inside the tank shape (transform only, nothing else animates).
const TOP = 78, BOT = 170, H = BOT - TOP;               // inside of the tank, in drawing units
const SHELL = 'M60 78 H278 Q292 78 292 92 V156 Q292 170 278 170 H60 A30 46 0 0 1 60 78 Z';
const FUEL_COL = { Petrol: ['#FDBA74', '#EA580C'], Diesel: ['#7C9BF2', '#1E3A8A'] };
export function TankPicture({ cm, height, label, aria, fuel, uid = 'tp' }) {
  const fc = FUEL_COL[fuel], A = fc ? fc[0] : 'var(--primary)', B = fc ? fc[1] : 'var(--hero, var(--primary))', pillFill = fc ? fc[1] : 'var(--primary)';
  const frac = cm == null ? 0 : Math.max(0, Math.min(1, cm / height));
  const dy = (1 - frac) * H, still = reduced();
  const slide = { transform: `translateY(${dy}px)`, transition: still ? 'none' : 'transform 200ms ease-out' };
  const ticks = []; for (let c = 25; c < height; c += 25) ticks.push(BOT - (c / height) * H);
  const above = frac < 0.22;                              // near empty: the pill sits above the surface so it stays inside the picture
  return (
    <svg className="tankpic" viewBox="0 0 320 196" role="img" aria-label={aria}>
      <defs>
        <linearGradient id={uid + "-shell"} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--surface-raised)" /><stop offset=".55" stopColor="var(--surface-2, var(--surface))" /><stop offset="1" stopColor="var(--border)" /></linearGradient>
        <linearGradient id={uid + "-fuel"} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={A} stopOpacity=".95" /><stop offset="1" stopColor={B} /></linearGradient>
        <clipPath id={uid + "-clip"}><path d={SHELL} /></clipPath>
      </defs>
      <rect x="0" y="0" width="320" height="42" fill="var(--accent-soft)" />
      <rect x="0" y="42" width="320" height="154" fill="color-mix(in srgb,var(--text-muted) 22%,var(--surface))" />
      <line x1="0" y1="42" x2="320" y2="42" stroke="var(--text-muted)" strokeWidth="2" />
      <rect x="152" y="46" width="26" height="34" fill="var(--surface-raised)" stroke="var(--border)" strokeWidth="2" />
      <rect x="146" y="40" width="38" height="8" rx="2" fill="var(--text-muted)" />
      <path d={SHELL} fill={`url(#${uid}-shell)`} stroke="var(--text-muted)" strokeWidth="2" />
      <path d="M66 82 H276 Q288 82 288 92 V96 H66 Z" fill="#fff" opacity=".22" />
      <rect x="96" y="168" width="14" height="10" rx="2" fill="var(--text-muted)" opacity=".5" /><rect x="236" y="168" width="14" height="10" rx="2" fill="var(--text-muted)" opacity=".5" />
      <ellipse cx="62" cy="124" rx="6" ry="38" fill="none" stroke="var(--border)" strokeWidth="1.5" opacity=".7" />
      {cm != null && (
        <g clipPath={`url(#${uid}-clip)`}>
          <g style={slide}>
            <rect x="26" y={TOP} width="270" height={H + 4} fill={`url(#${uid}-fuel)`} />
            <line x1="26" y1={TOP + 1} x2="296" y2={TOP + 1} stroke="#fff" strokeOpacity=".85" strokeWidth="1.5" />
            <line x1="26" y1={TOP} x2="296" y2={TOP} stroke="var(--on-primary)" strokeOpacity=".7" strokeWidth="1" strokeDasharray="5 4" />
            <g transform={`translate(214 ${above ? TOP - 26 : TOP + 6})`}><rect width="70" height="20" rx="10" fill={pillFill} /><text x="35" y="14" textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff">{label}</text></g>
          </g>
        </g>)}
      {/* the dip stick: dry above the fuel, darker where it is wet, a tick every 25 cm */}
      <line x1="165" y1="22" x2="165" y2={BOT - 2} stroke="var(--text)" strokeWidth="4" strokeLinecap="round" opacity=".55" />
      {cm != null && <g clipPath={`url(#${uid}-clip)`}><g style={slide}><line x1="165" y1={TOP} x2="165" y2={BOT - 2} stroke="var(--text)" strokeWidth="4" strokeLinecap="round" /></g></g>}
      {ticks.map((y, i) => <line key={i} x1="158" y1={y} x2="172" y2={y} stroke="var(--surface)" strokeWidth="1.5" />)}
    </svg>
  );
}

// ---------- the step ----------
export default function TankReading({ data, act, onAdvance, onReady }) {
  const shiftId = data.shift.id, KEY = 'tank-reading-v1-' + shiftId;
  const [charts, setCharts] = useState({});
  const [active, setActive] = useState(0);
  const [simple, setSimple] = useState(() => { try { return localStorage.getItem(viewKey()) === '1'; } catch { return false; } });
  const [vals, setVals] = useState(() => {                                     // the phone's copy first, then what the server has
    let local = {}; try { local = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* ignore */ }
    const o = {}; for (const t of TANKS) { const d = data.dips.find((x) => x.tank === t.id) || {}; o[t.id] = local[t.id] != null ? String(local[t.id]) : d.dip != null ? String(d.dip) : ''; }
    return o;
  });
  const [sync, setSync] = useState({});                                          // tank -> 'saving' | 'saved' | 'offline'
  const box = useRef(null), timers = useRef({}), tries = useRef({});
  useEffect(() => { api('dipchart').then((d) => setCharts(d.charts)).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(() => box.current && box.current.focus(), 250); return () => clearTimeout(t); }, [active]);

  const info = useMemo(() => TANKS.map((t) => {
    const rows = charts[t.id] || [], real = rows.length >= 2, chart = real ? rows : DEFAULT_DIP_CHART, text = vals[t.id];
    const height = t.height || chart[chart.length - 1][0];          // tank height from setup (250 cm for now)
    const d = text === '' ? null : describeDip(chart, text);
    let error = d && d.error ? (parseDip(text).error || parseDip(text).cm <= height ? d.error : tr('tank.range', { max: height })) : null;
    if (d && !d.error && d.cm > height) error = tr('tank.range', { max: height });
    const cm = d && !error ? Number(text) : null, litres = d && !error ? d.litres : null;
    return { t, real, height, text, cm, litres, error };
  }), [charts, vals]);

  // keep the phone's copy up to date shortly after every change; send the reading to the server in the background, again and again until it goes through
  function change(id, text) {
    setVals((p) => ({ ...p, [id]: text }));
    clearTimeout(timers.current[id]);
    timers.current[id] = setTimeout(() => {
      try { const o = JSON.parse(localStorage.getItem(KEY)) || {}; o[id] = text; localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* ignore */ }
      push(id, text);
    }, 300);
  }
  async function push(id, text) {
    const i = info.findIndex((x) => x.t.id === id), x = info[i];
    const rows = charts[id] || [], chart = rows.length >= 2 ? rows : DEFAULT_DIP_CHART, d = describeDip(chart, text);
    if (!text || d.error || d.cm > x.height) return;
    const d0 = data.dips.find((z) => z.tank === id) || {};
    if (Number(text) === d0.dip && d.litres === d0.litres) { setSync((p) => ({ ...p, [id]: 'saved' })); return; }
    setSync((p) => ({ ...p, [id]: 'saving' }));
    const seq = (tries.current[id] = (tries.current[id] || 0) + 1);
    for (let n = 0; n < 6; n++) {
      if (tries.current[id] !== seq) return;                                      // a newer reading has taken over
      const r = await act({ action: 'dip', tank: id, dip: Number(text), litres: d.litres, source: 'chart', lean: true }, { quiet: true });
      if (r) { if (tries.current[id] === seq) setSync((p) => ({ ...p, [id]: 'saved' })); return; }
      setSync((p) => ({ ...p, [id]: 'offline' }));
      await new Promise((ok) => setTimeout(ok, Math.min(8000, 800 * 2 ** n)));
    }
  }
  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), []);
  // a reading kept on the phone that the server does not have yet (the page was reopened): send it
  useEffect(() => { for (const x of info) { const d = data.dips.find((z) => z.tank === x.t.id) || {}; if (x.text !== '' && !x.error && (Number(x.text) !== d.dip) && !sync[x.t.id]) push(x.t.id, x.text); } }, [charts]);     // eslint-disable-line react-hooks/exhaustive-deps

  const saved = (x) => { const d = data.dips.find((z) => z.tank === x.t.id) || {}; return x.litres != null && Number(x.text) === d.dip && x.litres === d.litres; };
  const opened = data.dips.every((z) => z.opening_litres != null);
  useEffect(() => { onReady?.({ ready: opened && info.every((x) => x.litres != null), saved: opened && info.every(saved) }); });      // eslint-disable-line react-hooks/exhaustive-deps

  const cur = info[active], tank = cur.t, d = data.dips.find((z) => z.tank === tank.id) || {};
  const last = d.opening_litres, avg = (data.tank_avg || {})[tank.id];
  const pct = cur.litres != null ? Math.round((cur.litres / tank.capacity) * 100) : null;
  const diff = cur.litres != null && last != null ? last - cur.litres : null;               // positive: stock went down (sold)
  let chip = null, banner = null, sold = null;
  if (diff != null) {
    if (diff > 0) sold = tr('tank.sold', { l: fmtL(round10(diff)) });
    else if (diff < 0) sold = tr('tank.up', { l: fmtL(round10(-diff)) });
    if (diff < -500) banner = tr('tank.tanker', { l: fmtL(round10(-diff)) });
    else if (avg > 0) chip = diff >= avg * 0.6 && diff <= avg * 1.4 ? 'ok' : diff >= 0 ? 'warn' : null;
  }
  const status = sync[tank.id] === 'offline' ? tr('tank.offline') : saved(cur) ? tr('tank.saved') : sync[tank.id] === 'saving' || (cur.text !== '' && !cur.error) ? tr('tank.saving') : '';
  const emptyOther = info.findIndex((x, i) => i !== active && x.litres == null);
  const aria = tr('tank.aria', { name: tank.label, cm: cur.cm ?? 0, l: cur.litres != null ? fmtL(round10(cur.litres)) : 0 });
  const n = active + 1;

  return (
    <div className="tankstep">
      <div className="card"><h3 style={{ margin: 0 }}>{tr('tank.title')}</h3><small className="muted">{tr('tank.help')}</small></div>
      <div className={'tanktabs' + (TANKS.length > 3 ? ' scroll' : '')} role="tablist">
        {info.map((x, i) => <button key={x.t.id} type="button" role="tab" aria-selected={i === active} className={i === active ? 'on' : ''} data-testid={'tank-tab-' + x.t.id} onClick={() => setActive(i)}>{x.t.label}{saved(x) && <i className="tick" aria-label="saved">✓</i>}</button>)}
      </div>
      <div className="card tankcard2">
        {!simple ? <TankPicture cm={cur.cm} height={cur.height} label={cur.cm != null ? cur.cm + ' cm' : ''} aria={aria} />
          : <div className="simplebar" role="img" aria-label={aria}><div style={{ width: (pct ?? 0) + '%' }} /><span>{pct != null ? pct + '%' : '—'} · {cur.litres != null ? fmtL(round10(cur.litres)) : '—'} L</span></div>}
        <div className="tankfoot"><small>{tr('tank.capacity', { cap: fmtL(tank.capacity) })}</small><small>{tr('tank.number', { n, fuel: tank.fuel })}</small>
          <button type="button" className="linkbtn" onClick={() => { const v = !simple; setSimple(v); try { localStorage.setItem(viewKey(), v ? '1' : '0'); } catch { /* ignore */ } }}>{simple ? tr('tank.picture') : tr('tank.simple')}</button></div>
        {!cur.real && <span className="chip2 neutral">{tr('tank.approx')}</span>}
      </div>
      <div className="herorow">
        <div className="tankhero" data-testid="tank-litres"><small>{tr('tank.fuelIn')}</small><b>{cur.litres != null ? fmtL(round10(cur.litres)) : '—'}<span> L</span></b>
          <small>{pct != null ? tr('tank.full', { pct }) : tr('tank.empty')}{sold ? ' · ' + sold : ''}</small></div>
        {emptyOther >= 0 && cur.litres != null && <button type="button" className="primary" data-testid="tank-next" onClick={() => setActive(emptyOther)}>{tr('tank.next', { name: info[emptyOther].t.label })} →</button>}
      </div>
      {banner && <div className="warnbox" role="status">{banner}</div>}
      <div className="card">
        <div className="step"><label htmlFor="tank-in"><b>{tr('tank.label')}</b></label><small className="muted" aria-live="polite">{status}</small></div>
        <input id="tank-in" ref={box} className={'bigin' + (cur.error ? ' invalid' : '')} type="text" inputMode="decimal" placeholder="0.0" value={cur.text} data-testid="tank-input" enterKeyHint={emptyOther >= 0 ? 'next' : 'done'}
          onChange={(e) => change(tank.id, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (emptyOther >= 0) setActive(emptyOther); else { box.current && box.current.blur(); onAdvance?.(); } } }} />
        {cur.error && <FieldMsg kind="bad">{cur.error}</FieldMsg>}
        {!cur.error && chip === 'ok' && <span className="chip2 ok">{tr('tank.ok')}</span>}
        {!cur.error && chip === 'warn' && <span className="chip2 warn">{tr('tank.unusual')}</span>}
        {last != null && <small className="faint">{tr('tank.last', { litres: fmtL(round10(last)) })}</small>}
      </div>
    </div>
  );
}
