import { useEffect, useRef, useState } from 'react';
import { useSettings, pumpName } from '../settings.js';
import { api } from '../api.js';
import { Avatar, Icon } from '../components.jsx';
import { waNumber, message } from '../dayend.js';
import { fmtR } from './fmt.js';
import { useTemplates } from '../templates.js';

// WhatsApp statement for each customer who had credit or payments in this shift. The manager presses Send in WhatsApp, then marks it sent.
export default function Statements({ data, act }) {
  const [custs, setCusts] = useState([]);
  const [opened, setOpened] = useState({});
  const { active } = useTemplates();
  const cfg = useSettings(); const shop = cfg.heading || pumpName() || undefined;
  // Send on WhatsApp opens the customer's own chat. When the manager comes back to the app, that statement counts as sent.
  const waiting = useRef(null); const left = useRef(false);
  useEffect(() => {
    const f = async () => {
      if (document.visibilityState === 'hidden') { if (waiting.current) left.current = true; return; }
      if (waiting.current && left.current) { const id = waiting.current; waiting.current = null; left.current = false; setOpened((o) => ({ ...o, [id]: false })); await act({ action: 'notified', customer_id: id }); }
    };
    document.addEventListener('visibilitychange', f); window.addEventListener('focus', f);
    return () => { document.removeEventListener('visibilitychange', f); window.removeEventListener('focus', f); };
  }, [act]);
  useEffect(() => { api('customers').then((d) => setCusts(d.customers)).catch(() => {}); }, []);
  const groups = new Map();
  for (const e of data.entries.filter((x) => x.confirmed)) {
    if (!groups.has(e.customer_id)) groups.set(e.customer_id, { customer_id: e.customer_id, name: e.name, entries: [], debt: 0, paid: 0, pending: 0 });
    const g = groups.get(e.customer_id); g.entries.push(e);
    if (e.kind === 'debt') g.debt += e.amount; else g.paid += e.amount;
    if (!e.notified) g.pending++;
  }
  const list = [...groups.values()].map((g) => { const c = custs.find((x) => x.id === g.customer_id) || {}; return { ...g, phone: c.phone, photo: c.photo, balance: c.balance ?? 0 }; });
  if (!list.length) return <div className="card"><h3>WhatsApp statements</h3><p className="muted" style={{ margin: 0 }}>No customer entries in this shift.</p></div>;
  const sent = list.filter((c) => c.pending === 0).length;
  return (
    <div className="card">
      <h3>WhatsApp statements</h3>
      <p className="muted" style={{ margin: 0 }}>{sent} of {list.length} sent</p>
      <div className="progress"><div style={{ width: (sent / list.length) * 100 + '%' }} /></div>
      {list.map((c) => {
        const num = waNumber(c.phone);
        return (
          <div key={c.customer_id} className="dayrow">
            <div className="who"><Avatar c={c} size={44} /><span><b>{c.name}</b><small>credit {fmtR(c.debt)}{c.paid ? ` · paid ${fmtR(c.paid)}` : ''}</small></span></div>
            <div className="dayact">
              {c.pending === 0 ? <span className="badge ok">✓ Sent</span> : !num ? <span className="badge warn">No phone number</span> : (<>
                <button className="primary" onClick={() => { waiting.current = c.customer_id; left.current = false; window.open(`https://wa.me/${num}?text=${encodeURIComponent(message(c, shop, active('statement')))}`, '_blank'); setOpened({ ...opened, [c.customer_id]: true }); }}><Icon name="send" size={18} /> Send on WhatsApp</button>
                {opened[c.customer_id] && <button onClick={async () => { await act({ action: 'notified', customer_id: c.customer_id }); setOpened({ ...opened, [c.customer_id]: false }); }}>✓ Mark sent</button>}</>)}
            </div>
          </div>);
      })}
    </div>
  );
}
