import { useEffect, useState } from 'react';
import { rj, money, plain, short, nice, KIND } from './rapi.js';

const first = (t) => t.slice(0, 8) + '01';
const csvCell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';

export default function Report({ ctx }) {
  const [from, setFrom] = useState(first(ctx.today)); const [to, setTo] = useState(ctx.today);
  const [d, setD] = useState(null); const [err, setErr] = useState('');
  useEffect(() => { setErr(''); rj('summary', { from, to }).then(setD).catch((e) => setErr(e.message)); }, [from, to]);
  const month = (off) => {
    const x = new Date(ctx.today + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + off, 1);
    const f = x.toISOString().slice(0, 10), e = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    setFrom(f); setTo(e > ctx.today ? ctx.today : e);
  };
  async function exportCsv() {
    const x = await rj('export', { from, to });
    const rows = [['Date', 'Type', 'Mode', 'Party', 'Head', 'Amount', 'Note', 'Status'], ...x.entries.map((e) => [e.date, KIND[e.kind], e.mode, e.party || '', e.head || '', e.amount, e.note || '', e.voided ? 'Cancelled' : ''])];
    const blob = new Blob(['﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `rojmel_${from}_to_${to}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }
  return (
    <>
      <div className="rj-card">
        <div className="rj-two"><label>From<input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label><label>To<input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label></div>
        <div className="rj-chips"><button className="rj-btn" onClick={() => month(0)}>This month</button><button className="rj-btn" onClick={() => month(-1)}>Last month</button><button className="rj-btn" onClick={exportCsv}>⬇ Excel / CSV</button></div>
      </div>
      {err && <p className="rj-err">{err}</p>}
      {d && (
        <>
          <div className="rj-card rj-sum">
            <div><span>Opening cash ({short(d.from)})</span><b>{money(d.opening.cash)}</b></div>
            <div><span>+ Received</span><b className="g">{money(d.received)}</b></div>
            <div><span>− Paid</span><b className="r">{money(d.paid)}</b></div>
            <div className="tot"><span>Closing cash ({short(d.to)})</span><b>{money(d.closing.cash)}</b></div>
            <div><span>Bank at the end</span><b>{money(d.closing.bank)}</b></div>
          </div>
          <div className="rj-card rj-scroll">
            <h3>By head</h3>
            {!d.byHead.length && <p className="rj-muted">No entries in this period.</p>}
            {d.byHead.length > 0 && <table className="rj-tbl"><thead><tr><th>Head</th><th className="n">Received</th><th className="n">Paid</th></tr></thead><tbody>
              {[...new Set(d.byHead.map((h) => h.head))].map((h) => { const i = d.byHead.find((x) => x.head === h && x.kind === 'in'), o = d.byHead.find((x) => x.head === h && x.kind === 'out');
                return <tr key={h}><td>{h}</td><td className="n g">{i ? plain(i.amount) : ''}</td><td className="n r">{o ? plain(o.amount) : ''}</td></tr>; })}
            </tbody></table>}
          </div>
          <div className="rj-card rj-scroll">
            <h3>Day by day</h3>
            {d.byDay.length > 0 && <table className="rj-tbl"><thead><tr><th>Date</th><th className="n">Received</th><th className="n">Paid</th></tr></thead><tbody>
              {d.byDay.map((x) => <tr key={x.date}><td>{nice(x.date)}</td><td className="n g">{x.received ? plain(x.received) : ''}</td><td className="n r">{x.paid ? plain(x.paid) : ''}</td></tr>)}</tbody></table>}
            {!d.byDay.length && <p className="rj-muted">No entries in this period.</p>}
          </div>
          <div className="rj-bal">
            <div className="rj-card"><small>Parties owe you</small><b className="g">{money(d.toGet)}</b></div>
            <div className="rj-card"><small>You owe parties</small><b className="r">{money(d.toGive)}</b></div>
          </div>
        </>)}
    </>
  );
}
