import { useEffect, useState } from 'react';
import { tr } from '../i18n.js';
import { api } from '../api.js';
import { Roll } from '../touch/Motion.jsx';
import { fmtDate, fmtR, fmtL, fmtSigned, signClass } from '../close/fmt.js';

import { TANKS } from '../config.js';
import { RemindersPanel, RemindersPage } from '../reminders/Reminders.jsx';
import { useReminders } from '../reminders/data.js';
import { useRefresh } from '../touch/gestures.jsx';

const short = (n) => { n = Number(n) || 0; const a = Math.abs(n); return (n < 0 ? '−' : '') + '₹' + (a >= 1e7 ? (a / 1e7).toFixed(2) + ' Cr' : a >= 1e5 ? (a / 1e5).toFixed(2) + ' L' : a >= 1e3 ? (a / 1e3).toFixed(1) + 'k' : Math.round(a)); };

function Bars({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.sales || 0));
  return (
    <div className="bars" role="img" aria-label="Sales of the last shifts">
      {rows.map((r, i) => (
        <div key={i} className="barcol" title={`${r.date} shift ${r.shift_no}: ${fmtR(r.sales)}`}>
          <div className="barfill" style={{ height: Math.max(3, (100 * (r.sales || 0)) / max) + '%' }} /><small>{new Date(r.date + 'T00:00:00').getDate()}</small></div>))}
    </div>
  );
}

// A tank drawn as it is: how full it is (from the dip), in litres and percent, and how that compares with what the books expect.
function TankGauge({ t }) {
  const cap = (TANKS.find((x) => x.id === t.tank) || {}).capacity || 20000;
  const litres = t.litres == null ? null : t.litres, pct = litres == null ? 0 : Math.max(0, Math.min(100, (litres / cap) * 100));
  const low = litres != null && pct < 15;
  const top = 12 + (1 - pct / 100) * 168;                        // liquid surface inside a 168px-high body
  const id = 'tk' + t.tank;
  return (
    <div className={'tank ' + t.fuel} data-fuel={t.fuel}>
      <svg viewBox="0 0 120 196" role="img" aria-label={`${t.label}: ${litres == null ? 'no dip' : Math.round(pct) + '% full'}`}>
        <defs>
          <clipPath id={id}><rect x="10" y="12" width="100" height="168" rx="16" /></clipPath>
          <linearGradient id={id + 'g'} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--tk)" stopOpacity=".35" /><stop offset="1" stopColor="var(--tk)" stopOpacity=".6" /></linearGradient>
        </defs>
        <rect x="10" y="12" width="100" height="168" rx="16" className="tkbody" />
        <g clipPath={`url(#${id})`}>
          <g className="tkliquid" style={{ '--rise': (192 - top) + 'px' }}>
          <rect x="10" y={top} width="100" height={192 - top} fill={`url(#${id}g)`} />
          {pct > 0 && pct < 100 && <path d={`M10 ${top} q 12.5 -7 25 0 t 25 0 t 25 0 t 25 0 V ${top + 8} H10 Z`} fill="var(--tk)" opacity=".55" />}
          </g>
          {[25, 50, 75].map((m) => <g key={m}><line x1="10" x2="24" y1={12 + (1 - m / 100) * 168} y2={12 + (1 - m / 100) * 168} className="tkmark" /><line x1="96" x2="110" y1={12 + (1 - m / 100) * 168} y2={12 + (1 - m / 100) * 168} className="tkmark" /></g>)}
        </g>
        <rect x="10" y="12" width="100" height="168" rx="16" className="tkline" />
        <rect x="18" y="22" width="8" height="148" rx="4" fill="#fff" opacity=".12" />
        <rect x="42" y="2" width="36" height="10" rx="4" className="tkcap" />
        <rect x="18" y="186" width="18" height="8" rx="2" className="tkcap" /><rect x="84" y="186" width="18" height="8" rx="2" className="tkcap" />
        <rect x="32" y="80" width="56" height="34" rx="11" className="tkbadge" />
        <text x="60" y="104" textAnchor="middle" className="tkpct">{litres == null ? '—' : Math.round(pct) + '%'}</text>
      </svg>
      <div className="tkinfo">
        <b>{t.label}</b>
        <span className="tkl">{litres == null ? 'No dip yet' : <><Roll value={litres} format={fmtL} /> L</>}</span>
        <small className="muted">of {fmtL(cap)} L{t.dip != null ? ` · dip ${fmtL(t.dip)}` : ''}</small>
        {low && <span className="tklow">Low — order fuel</span>}
        {t.variance != null && Math.abs(t.variance) >= 0.5 && <small className={t.variance < 0 ? 'short' : 'excess'}>{t.variance > 0 ? '+' : ''}{fmtL(t.variance)} L vs books</small>}
        {t.expected != null && <small className="muted">books expect {fmtL(t.expected)} L</small>}
      </div>
    </div>
  );
}

const useWide = () => { const q = '(min-width:1024px)'; const [w, setW] = useState(() => window.matchMedia(q).matches); useEffect(() => { const m = window.matchMedia(q), f = () => setW(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []); return w; };
// anything on the dashboard can be tapped: it opens its detail (Enter / Space also work)
const tapProps = (fn, label) => ({ role: 'button', tabIndex: 0, 'aria-label': label, onClick: fn, onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } } });
export default function OwnerHome({ role, goTally, goTab }) {
  const [d, setD] = useState(null); const [err, setErr] = useState('');
  const rem = useReminders(); const wide = useWide(); const [page, setPage] = useState(false);
  const load = () => api('shifts?dashboard=1').then(setD).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  useRefresh(() => { load(); rem.reload(); });
  useEffect(() => {                                        // on the 1st: last month's Daily Sales Report is ready (once a month)
    if (!rem.list) return; const t = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); if (t.slice(8) !== '01') return;
    const key = 'dsr-reminder-' + t.slice(0, 7); try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch { return; }
    rem.save({ title: tr('dsr.ready'), due_date: t, assigned_to: 'owner' });
  }, [rem.list]);                                          // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return <div className="card">{err ? <p className="err">{err}</p> : <div className="skel"><i /><i className="card" /><i className="card" /></div>}</div>;
  const L = d.latest && d.latest.totals && d.latest.fuelTotals ? d.latest : null;            // (an incomplete record must not blank the screen)
  const autos = [];                                        // the To-do list shows only what the owner or manager added
  if (page) return <RemindersPage rem={rem} autos={autos} role="owner" onBack={() => setPage(false)} />;
  return (
    <div className="dashwrap">
    <div className="dash">
      {L && (
        <div className="card dstock dtop"><div className="step"><h3>Fuel stock</h3><small className="muted">{fmtDate(L.date)} · Shift {L.no}</small></div>
          <div className="tanks">{(L.stock || []).map((t) => <div key={t.tank} className="tap" {...tapProps(() => goTally(L.id), t.label)}><TankGauge t={t} /></div>)}</div>
        </div>)}

      {L && (
        <div className="card dnet" data-testid="net-sale">
          <div className="step"><h3>Net sale</h3><small className="muted">{fmtDate(L.date)} · Shift {L.no}</small></div>
          <div className="tiles">
            {['Petrol', 'Diesel'].map((f) => { const amt = ((L.fuelTotals[f] || {}).amount || 0) - (((L.debt || {})[f] || {}).amount || 0); return (
              <div key={f} className={'tile tap ' + f.toLowerCase()} {...tapProps(() => goTally(L.id), f)}><small>{f}</small><b><Roll value={amt} format={short} /></b><small>{fmtL((L.fuelTotals[f] || {}).litres)} L sold, after credit</small></div>); })}
            <div className="tile tap" {...tapProps(() => goTally(L.id), 'Total net sale')}><small>Total net sale</small><b>{short(L.totals.sales - (L.totals.debt || 0))}</b><small>credit given {short(L.totals.debt)}</small></div>
          </div>
        </div>)}

      {/* what to do now: one clear card */}
      {d.to_tally.length > 0 ? (
        <div className="nowcard" data-testid="now-card">
          <p className="nowt"><span className="st warn"><i aria-hidden="true">!</i>Needs you</span></p>
          <p className="nowt">{d.to_tally.length === 1 ? '1 shift is waiting for your confirmation' : `${d.to_tally.length} shifts are waiting for your confirmation`}</p>
          {d.to_tally.slice(0, 3).map((p) => <button key={p.id} className="rowbtn" onClick={() => goTally(p.id)}><span>{fmtDate(p.shift_date)}<small>Shift {p.shift_no}</small></span><b>{p.totals ? fmtR(p.totals.sales) : ''}</b></button>)}
          <button className="primary big" onClick={() => goTally(null)}>Check and confirm now</button>
        </div>
      ) : (
        <div className="nowcard done" data-testid="now-card">
          <p className="nowt"><span className="st ok"><i aria-hidden="true">✓</i>All done</span></p>
          <p>Every closed shift is confirmed. Nothing to do now.</p>
        </div>)}

      {L ? (
        <div className="card dkpi">
          <div className="step"><h3>Latest shift</h3><small className="muted">{fmtDate(L.date)} · Shift {L.no}</small></div>
          <div className="tiles">
            <div className="tile tap" {...tapProps(() => goTally(L.id), 'Total sales')}><small>Total sales</small><b>{short(L.totals.sales)}</b></div>
            <div className="tile tap petrol" {...tapProps(() => goTally(L.id), 'Petrol')}><small>Petrol</small><b><Roll value={(L.fuelTotals.Petrol || {}).amount} format={short} /></b><small>{fmtL(L.fuelTotals.Petrol.litres)} L</small></div>
            <div className="tile tap diesel" {...tapProps(() => goTally(L.id), 'Diesel')}><small>Diesel</small><b><Roll value={(L.fuelTotals.Diesel || {}).amount} format={short} /></b><small>{fmtL(L.fuelTotals.Diesel.litres)} L</small></div>
            <div className="tile tap" {...tapProps(() => goTally(L.id), 'Credit given')}><small>Credit given</small><b>{short(L.totals.debt)}</b></div>
            <div className="tile tap" {...tapProps(() => goTally(L.id), 'Cash needed')}><small>Cash needed</small><b>{short((L.workers || []).reduce((a, w) => a + w.collection, 0))}</b></div>
            <div className="tile tap" {...tapProps(() => goTally(L.id), 'Payments received')}><small>Payments received</small><b>{short((L.payments?.cash || 0) + (L.payments?.online || 0))}</b></div>
          </div>
        </div>) : <div className="card empty dkpi"><b>⛽</b>No closed shift yet. Numbers appear here once a manager closes one.</div>}

      {d.trend.length > 0 && <div className="card dtrend"><div className="step"><h3>Sales, last {d.trend.length} shifts</h3></div><Bars rows={d.trend} /></div>}

      <div className="card ddebt">
        <div className="step"><h3>Customers owing</h3><b>{short(d.owed.total)}</b></div>
        {!d.debtors.length && <p className="muted" style={{ margin: 0 }}>Nobody owes anything.</p>}
        {d.debtors.map((c) => <div key={c.id} className="kv tap" {...tapProps(() => goTab && goTab('cust'), c.name)}><span>{c.name}</span><b>{fmtR(c.balance)}</b></div>)}
        {d.owed.people > d.debtors.length && <small className="muted">+ {d.owed.people - d.debtors.length} more</small>}
      </div>

      <div className="card dshort">
        <div className="step"><h3>Worker cash, last 30 days</h3></div>
        {!d.shortages.length && <p className="muted" style={{ margin: 0 }}>Appears once you have tallied a shift.</p>}
        {d.shortages.map((w) => <div key={w.name} className="kv tap" {...tapProps(() => goTally(null), w.name)}><span>{w.name}<small className="muted"> · {w.shifts} shift{w.shifts === 1 ? '' : 's'}</small></span><b className={signClass(w.diff)}>{fmtSigned(w.diff)}</b></div>)}
      </div>
    </div>
    <RemindersPanel rem={rem} autos={autos} role="owner" soon limit={wide ? 0 : 5} onSeeAll={() => goTab('rem')} />
    </div>
  );
}
