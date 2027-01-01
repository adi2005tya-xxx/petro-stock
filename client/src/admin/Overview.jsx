import { Copy } from './Pieces.jsx';
import HolidayLists from './HolidayLists.jsx';

export default function Overview({ pumps, onOpen, onAdd }) {
  if (!pumps) return <p className="ac-muted">Loading…</p>;
  const sum = (k) => pumps.reduce((a, p) => a + (p[k] || 0), 0);
  return (
    <>
      <HolidayLists />
      <div className="ac-stats">
        {[['Petrol pumps', pumps.length], ['Machines', sum('machines')], ['Meters', sum('meters')], ['People', sum('people')]].map(([l, n]) => <div key={l} className="ac-stat"><b>{n}</b><span>{l}</span></div>)}
      </div>
      <div className="ac-cards">
        {pumps.map((p) => (
          <article key={p.id} className="ac-card pump" onClick={() => onOpen(p.id)}>
            <div className="ac-row between"><h3>{p.name}</h3><span className={'ac-pill ' + (p.active ? 'ok' : 'off')}>{p.active ? 'Active' : 'Disabled'}</span></div>
            <p className="ac-muted">{[p.city, p.owner_name && 'Owner: ' + p.owner_name].filter(Boolean).join(' · ') || ' '}</p>
            <div className="ac-facts"><span><b>{p.machines}</b> machines</span><span><b>{p.meters}</b> meters</span><span><b>{p.people}</b> people</span></div>
            <div className="ac-row between" onClick={(e) => e.stopPropagation()}><code>/{p.code}</code><Copy text={`${location.origin}/${p.code}`} /></div>
          </article>))}
        <button className="ac-card add" onClick={onAdd}><span>＋</span>Add petrol pump</button>
      </div>
    </>
  );
}
