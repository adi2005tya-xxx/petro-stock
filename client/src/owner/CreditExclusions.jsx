import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { tr } from '../i18n.js';
import { toast } from '../ui.jsx';

// Owner › Settings: the names of accounts that are not for credit (like "MS Testing" / "HS Testing").
// They stay in Customers with a "No credit" tag, but they are not offered when adding credit and no credit can be added to them.
export default function CreditExclusions() {
  const [names, setNames] = useState(null); const [name, setName] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const post = async (action, nm) => { setBusy(true); setErr(''); try { const d = await api('customers', { method: 'POST', body: { action, name: nm } }); setNames(d.names); return true; } catch (e) { setErr(e.message); return false; } finally { setBusy(false); } };
  useEffect(() => { api('customers?exclusions=1').then((d) => setNames(d.names)).catch((e) => setErr(e.message)); }, []);
  const add = async (e) => { e.preventDefault(); if (name.trim().length >= 2 && await post('exclusion_add', name)) setName(''); };
  const remove = async (nm) => { if (await post('exclusion_remove', nm)) toast(tr('nc.removed'), 'ok', { ms: 5000, action: { label: tr('rem.undo'), run: () => post('exclusion_add', nm) } }); };
  return (
    <div className="ncbox">
      <small className="muted">{tr('nc.help')}</small>
      <div className="tchips">{names && names.map((n) => <span key={n} className="ncname">{n}<button type="button" aria-label={`${tr('rem.delete')} ${n}`} onClick={() => remove(n)}>✕</button></span>)}{names && !names.length && <small className="muted">{tr('nc.empty')}</small>}</div>
      <form className="ncform" onSubmit={add}><input value={name} maxLength={60} placeholder={tr('nc.placeholder')} aria-label={tr('nc.placeholder')} onChange={(e) => setName(e.target.value)} /><button type="submit" className="primary" disabled={busy || name.trim().length < 2}>{tr('nc.add')}</button></form>
      {err && <p className="err">{err}</p>}
    </div>
  );
}
