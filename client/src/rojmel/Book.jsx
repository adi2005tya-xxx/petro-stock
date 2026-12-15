import { useCallback, useEffect, useState } from 'react';
import { rj, money, plain, addDays, nice, KIND } from './rapi.js';
import Entry from './Entry.jsx';

function Row({ e, onClick }) {
  return (
    <button className={'rj-row' + (e.voided ? ' void' : '')} onClick={onClick}>
      <span className="rj-row-main"><b>{e.party || e.head || KIND[e.kind]}</b><small>{[e.party && e.head, e.mode === 'bank' && 'Bank', e.note, e.voided && 'Cancelled' + (e.void_reason ? ': ' + e.void_reason : '')].filter(Boolean).join(' · ')}</small></span>
      <span className={'rj-amt-' + e.kind}>{plain(e.amount)}</span>
    </button>
  );
}

export default function Book({ ctx }) {
  const { today, heads, parties, reloadParties } = ctx;
  const [date, setDate] = useState(today);
  const [d, setD] = useState(null); const [err, setErr] = useState(''); const [sheet, setSheet] = useState(null);
  const load = useCallback(() => { rj('day', { date }).then((x) => { setD(x); setErr(''); }).catch((e) => setErr(e.message)); }, [date]);
  useEffect(() => { setD(null); load(); }, [load]);
  if (!d) return <div className="rj-card">{err ? <p className="rj-err">{err}</p> : <p className="rj-muted">Loading…</p>}</div>;
  const live = d.entries;
  const ins = live.filter((e) => e.kind === 'in'), outs = live.filter((e) => e.kind === 'out'), cr = live.filter((e) => e.kind === 'given' || e.kind === 'taken');
  const t = d.totals, sumOf = (a) => a.filter((e) => !e.voided).reduce((s, e) => s + e.amount, 0);
  const open = (e) => setSheet({ entry: e });
  const add = (kind) => setSheet({ preset: { kind, date } });

  return (
    <>
      <div className="rj-card rj-datebar">
        <button className="rj-btn" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}>‹</button>
        <label className="rj-datepick"><b>{nice(date)}</b><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        <button className="rj-btn" aria-label="Next day" onClick={() => setDate(addDays(date, 1))}>›</button>
        {date !== today && <button className="rj-btn pri" onClick={() => setDate(today)}>Today</button>}
      </div>

      <div className="rj-bal">
        <div className="rj-card"><small>Opening cash</small><b>{money(d.opening.cash)}</b>{d.opening.bank !== 0 && <small className="rj-muted">Bank {money(d.opening.bank)}</small>}</div>
        <div className="rj-card rj-close"><small>Closing cash</small><b>{money(d.closing.cash)}</b>{d.closing.bank !== 0 && <small className="rj-muted">Bank {money(d.closing.bank)}</small>}</div>
      </div>

      <div className="rj-addbar">
        <button className="rj-btn in" onClick={() => add('in')}>＋ Received</button>
        <button className="rj-btn out" onClick={() => add('out')}>＋ Paid</button>
        <button className="rj-btn" onClick={() => add('given')}>＋ Credit</button>
      </div>

      <div className="rj-cols">
        <div className="rj-card">
          <div className="rj-colh in"><b>Jama · Received</b><span>{money(sumOf(ins))}</span></div>
          {!ins.length && <p className="rj-muted rj-empty">Nothing received</p>}
          {ins.map((e) => <Row key={e.id} e={e} onClick={() => open(e)} />)}
        </div>
        <div className="rj-card">
          <div className="rj-colh out"><b>Naame · Paid</b><span>{money(sumOf(outs))}</span></div>
          {!outs.length && <p className="rj-muted rj-empty">Nothing paid</p>}
          {outs.map((e) => <Row key={e.id} e={e} onClick={() => open(e)} />)}
        </div>
      </div>

      {cr.length > 0 && (
        <div className="rj-card">
          <div className="rj-colh"><b>On credit today</b><span className="rj-muted">ledger only, no cash</span></div>
          {cr.map((e) => <Row key={e.id} e={e} onClick={() => open(e)} />)}
        </div>)}

      <div className="rj-card rj-sum">
        <div><span>Opening cash</span><b>{money(d.opening.cash)}</b></div>
        <div><span>+ Received in cash</span><b className="g">{money(t.in_cash)}</b></div>
        <div><span>− Paid in cash</span><b className="r">{money(t.out_cash)}</b></div>
        <div className="tot"><span>Closing cash</span><b>{money(d.closing.cash)}</b></div>
        {(t.in_bank > 0 || t.out_bank > 0 || d.opening.bank !== 0) && <div><span>Bank: {money(d.opening.bank)} + {plain(t.in_bank)} − {plain(t.out_bank)}</span><b>{money(d.closing.bank)}</b></div>}
      </div>
      {err && <p className="rj-err">{err}</p>}
      {sheet && <Entry {...sheet} heads={heads} parties={parties} today={today} onClose={() => setSheet(null)} onPartyAdded={reloadParties}
        onSaved={(close) => { if (close) setSheet(null); load(); reloadParties(); }} />}
    </>
  );
}
