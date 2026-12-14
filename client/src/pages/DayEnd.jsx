import { useEffect, useState } from 'react';
import { api, inr } from '../api.js';
import { Avatar, Icon } from '../components.jsx';
import { waNumber, message } from '../dayend.js';

export default function DayEnd() {
  const [list, setList] = useState(null);
  const [opened, setOpened] = useState({});            // customers whose WhatsApp was opened, waiting for "mark sent"
  const [err, setErr] = useState('');
  const load = () => api('daily').then((d) => setList(d.customers)).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  const send = (c) => { window.open(`https://wa.me/${waNumber(c.phone)}?text=${encodeURIComponent(message(c))}`, '_blank'); setOpened({ ...opened, [c.customer_id]: true }); };
  async function mark(c) { try { await api('daily', { method: 'POST', body: { customer_id: c.customer_id } }); setOpened({ ...opened, [c.customer_id]: false }); load(); } catch (e) { setErr(e.message); } }
  async function markAll() { if (!window.confirm('Mark every customer as sent?')) return; try { await api('daily', { method: 'POST', body: { all: true } }); load(); } catch (e) { setErr(e.message); } }

  if (!list) return <div className="card">{err ? <p className="err">{err}</p> : <p className="muted">Loading…</p>}</div>;
  const pending = list.filter((c) => c.pending > 0).length;
  return (
    <div className="card">
      <h3>Day-end messages</h3>
      <p className="muted" style={{ margin: 0 }}>{list.length ? `${list.length - pending} of ${list.length} messages sent today` : 'No transactions today yet.'}</p>
      {list.length > 0 && <div className="progress"><div style={{ width: ((list.length - pending) / list.length) * 100 + '%' }} /></div>}
      {err && <p className="err">{err}</p>}
      {list.map((c) => {
        const num = waNumber(c.phone), sent = c.pending === 0;
        return (
          <div key={c.customer_id} className="dayrow">
            <div className="who"><Avatar c={c} size={48} />
              <span><b>{c.name}</b><small>{c.entries.length} transaction{c.entries.length > 1 ? 's' : ''} · credit {inr(c.debt)}{c.paid ? ` · paid ${inr(c.paid)}` : ''}</small>
                <small>{c.balance > 0 ? `Due ${inr(c.balance)}` : 'No balance due'}</small></span></div>
            <div className="dayact">
              {sent ? <span className="badge ok">✓ Sent</span> : !num ? <span className="badge warn">No phone number</span> : (<>
                <button className="primary" onClick={() => send(c)}><Icon name="send" size={18} /> Send on WhatsApp</button>
                {opened[c.customer_id] && <button onClick={() => mark(c)}>✓ Mark sent</button>}</>)}
              {c.pending > 0 && c.pending < c.entries.length && <small className="muted">new entries since last message</small>}
            </div>
          </div>);
      })}
      {pending > 0 && <button onClick={markAll}>Mark all as sent</button>}
    </div>
  );
}
