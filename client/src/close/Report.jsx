import { fmtL, fmtR, fmtSigned, signClass, person } from './fmt.js';
import MachinesTable from './MachinesTable.jsx';
import { tr } from '../i18n.js';
import { FUELS } from '../config.js';

const when = (t) => (t ? new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

// The meters that read lower at the end than at the start, without a marked reset: an error, the shift cannot be confirmed
export const badMeters = (s) => (s.meters || []).filter((m) => m.opening != null && m.closing != null && m.closing < m.opening && !m.reset);

// The shift report, calculated by the server from the saved readings. Sections: Summary, Tank readings, Meters, Credit, Cash to collect, Signed / confirmed by.
// who was on which nozzle, from the saved meters
export const onNozzles = (meters) => { const m = new Map(); for (const r of meters || []) { const k = r.worker || ''; if (!m.has(k)) m.set(k, { name: k, nozzles: [], litres: 0 }); const e = m.get(k); e.nozzles.push(r.label); e.litres += r.litres || 0; } return [...m.values()]; };
import { assignRows } from './assign.js';
export default function ShiftReport({ s, tally, signoff }) {
  const final = !!(tally && tally.tallied_at);
  const dt = new Date(s.shift.date + 'T00:00:00');
  const date = dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const day = dt.toLocaleDateString('en-IN', { weekday: 'long' });
  const workers = s.workers || [];
  const cash = workers.reduce((a, w) => a + (w.collection || 0), 0);
  // one row per credit entry; shifts closed before entries were kept in the summary show one row per customer and fuel
  const credit = s.debt.entries || s.debt.customers.flatMap((c) => ['Petrol', 'Diesel'].filter((f) => c[f] && c[f].amount).map((f) => ({ name: c.name, fuel: f, litres: c[f].litres, amount: c[f].amount })));
  const bad = badMeters(s);
  const assign = assignRows(s);
  return (
    <div className="report rpt960">
      <div className="rephead">{date} · {day} · Shift {s.shift.no}</div>

      <section className="rsec"><h3>Summary</h3>
        <div className="statrow">
          <div className="stat"><small>Total sales</small><b>{fmtR(s.totals.sales)}</b></div>
          <div className="stat"><small>Credit given</small><b>{fmtR(s.totals.debt)}</b></div>
          <div className="stat"><small>Cash to collect</small><b>{fmtR(cash)}</b></div>
          {s.attendance && <div className="stat" data-testid="rep-workers"><small>{tr('rep.workers')}</small><b>{tr('att.of', { p: s.attendance.present, d: s.attendance.default })}{s.attendance.present > s.attendance.default ? ' ' + tr('att.extra', { n: s.attendance.present - s.attendance.default }) : ''}</b></div>}
          <div className="stat"><small>Petrol litres</small><b>{fmtL(s.fuelTotals.Petrol.litres)} L</b></div>
          <div className="stat"><small>Diesel litres</small><b>{fmtL(s.fuelTotals.Diesel.litres)} L</b></div>
        </div>
      </section>

      <div className={'rsplit' + (assign.rows.length ? ' two' : '')}>
        <section className="rsec"><h3>Tank readings</h3>
          <table className="rtbl"><thead><tr><th>Tank</th><th>Tank reading (cm)</th><th>Stock (L)</th></tr></thead>
            <tbody>{s.stock.map((t) => <tr key={t.tank}><td>{t.fuel}</td><td>{t.dip != null ? fmtL(t.dip) : '—'}</td><td>{fmtL(t.litres)}</td></tr>)}</tbody></table>
        </section>
        {assign.rows.length > 0 && <section className="rsec" data-testid="rep-assign"><h3>{tr('rep.workersTitle')}</h3>
          <table className="rtbl"><thead><tr><th>{tr(assign.mode === 'machine' ? 'rep.machine' : 'rep.name')}</th><th>{tr(assign.mode === 'machine' ? 'rep.worker' : 'rep.product')}</th></tr></thead>
            <tbody>{assign.rows.map((r, i) => <tr key={i}><td>{r[0]}</td><td>{r[1]}</td></tr>)}</tbody></table>
        </section>}
      </div>

      <section className="rsec"><h3>Meters</h3>
        {bad.length > 0 && <div className="warnbox bad" role="alert">{bad.map((m) => m.label).join(', ')}: closing is lower than opening. Fix the reading or mark a meter reset before confirming.</div>}
        <MachinesTable meters={s.meters} fuelTotals={s.fuelTotals} big />
        {(s.meters || []).some((m) => m.test > 0) && <small className="muted">{tr('rep.testing')}: {FUELS.map((f) => [f, (s.meters || []).filter((m) => m.fuel === f).reduce((a, m) => a + (m.test || 0), 0)]).filter((x) => x[1] > 0).map(([f, l]) => `${f} ${fmtL(l)} L`).join(' · ')}</small>}
        {s.extras.items.length > 0 && (<>
          <h4>Additional sales</h4>
          <table className="rtbl"><tbody>{s.extras.items.map((x, i) => <tr key={i}><td>{x.item} <small className="muted">{x.worker || ''}</small></td><td>{fmtR(x.amount)}</td></tr>)}
            <tr className="rtot"><td>Total</td><td>{fmtR(s.extras.total)}</td></tr></tbody></table></>)}
      </section>

      <section className="rsec"><h3>{tr('rep.who')}</h3>
        <table className="rtbl"><thead><tr><th>{tr('rep.person')}</th><th>{tr('rep.nozzles')}</th><th>{tr('rep.litres')}</th></tr></thead>
          <tbody>{onNozzles(s.meters).map((p) => <tr key={p.name}><td>{p.name || '-'}</td><td className="wrapcell">{p.nozzles.join(', ')}</td><td>{fmtL(p.litres)}</td></tr>)}</tbody></table>
      </section>

      <section className="rsec"><h3>Credit</h3>
        {credit.length === 0 ? <small className="muted">None</small> : (
          <table className="rtbl"><thead><tr><th>Name</th><th>Fuel</th><th>Litres</th><th>Amount</th></tr></thead>
            <tbody>{credit.map((c, i) => <tr key={i}><td>{c.name}</td><td>{c.fuel || ''}</td><td>{c.litres ? fmtL(c.litres) : ''}</td><td>{fmtR(c.amount)}</td></tr>)}
              <tr className="rtot"><td colSpan="2">Total credit</td><td>{fmtL(s.debt.Petrol.litres + s.debt.Diesel.litres)}</td><td>{fmtR(s.debt.total)}</td></tr></tbody></table>)}
      </section>

      <section className="rsec"><h3>Cash to collect</h3>
        <table className="rtbl"><thead><tr><th>Salesperson</th><th>Sales</th><th>Credit</th><th>Cash to collect</th>{final && <><th>Counted</th><th>Difference</th></>}</tr></thead>
          <tbody>{workers.map((w, i) => { const t = final ? tally.rows.find((r) => r.name === w.name) : null, d = t ? Math.round((t.handed - t.needed) * 100) / 100 : 0;
            return <tr key={i}><td>{w.name}</td><td>{fmtR(w.sales)}</td><td>{fmtR(w.credit)}</td><td>{fmtR(w.collection)}</td>{final && <><td>{t ? fmtR(t.handed) : ''}</td><td className={t ? signClass(d) : ''}>{t ? fmtSigned(d) : ''}</td></>}</tr>; })}
            <tr className="rtot"><td>Total</td><td>{fmtR(workers.reduce((a, w) => a + (w.sales || 0), 0))}</td><td>{fmtR(workers.reduce((a, w) => a + (w.credit || 0), 0))}</td><td>{fmtR(cash)}</td>{final && <><td /><td /></>}</tr></tbody></table>
        {final && <small className="muted">Counted by {tally.tallied_by || 'owner'} on {when(tally.tallied_at)}</small>}
      </section>

      {s.remarks && s.remarks.length > 0 && <section className="rsec remarks" data-testid="remarks"><h3>⚠ {tr('rep.remarks')}</h3><ul>{s.remarks.map((r) => <li key={r}>{r}</li>)}</ul></section>}
      <section className="rsec"><h3>Signed / confirmed by</h3>
        <div className="signrow">
          <div><small>Closed by</small><b>{person(signoff && signoff.closedBy) || '—'}</b><small>{when(signoff && signoff.closedAt)}</small></div>
          <div><small>Confirmed by</small><b>{(signoff && signoff.confirmedBy) || (tally && tally.tallied_by) || 'Not yet'}</b><small>{when((signoff && signoff.confirmedAt) || (tally && tally.tallied_at))}</small>{signoff && signoff.signature && <img className="sigimg" src={signoff.signature} alt="Signature" />}</div>
        </div>
      </section>
    </div>
  );
}
