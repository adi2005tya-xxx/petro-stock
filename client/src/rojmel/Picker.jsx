import { useMemo, useState } from 'react';
import { rj } from './rapi.js';
import { t } from './i18n.js';
import { inr } from './fmt.js';
import { similarNames } from '../../shared/rojmelNames.js';

// Search-and-pick for a party or head: recent ones as chips, "+ New" right in the same field, a warning when a similar name already exists.
export default function Picker({ accounts, kinds, newKind, value, onChange, reloadAccounts, showBalance, placeholder, dropdown }) {
  const [focus, setFocus] = useState(false); const [q, setQ] = useState(''); const [adding, setAdding] = useState(null); const [err, setErr] = useState(''); const [kind, setKind] = useState(newKind || 'customer');
  const list = useMemo(() => accounts.filter((a) => kinds.includes(a.kind) && a.active), [accounts, kinds]);
  const sel = list.find((a) => a.id === Number(value));
  const recent = useMemo(() => list.filter((a) => a.usage?.length).sort((x, y) => String(y.usage.map((u) => u.last_at).sort().pop()).localeCompare(String(x.usage.map((u) => u.last_at).sort().pop()))).slice(0, 6), [list]);
  const found = q.trim() ? list.filter((a) => a.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : [];
  const exact = list.some((a) => a.name.toLowerCase() === q.trim().toLowerCase());

  async function create(force) {
    setErr('');
    try {
      const r = await rj('account_add', {}, { name: q.trim(), kind: newKind || kind, force: !!force });
      await reloadAccounts(); onChange(r.id); setQ(''); setAdding(null);
    } catch (e) {
      if (e.code === 'similar') setAdding({ similar: similarNames(q.trim(), list.map((a) => a.name)) });
      else if (e.code === 'duplicate') { const a = list.find((x) => x.name.toLowerCase() === q.trim().toLowerCase()); if (a) { onChange(a.id); setQ(''); setAdding(null); } else setErr(e.message); }
      else setErr(e.message);
    }
  }
  const pick = (a) => { onChange(a.id); setQ(''); setAdding(null); };

  if (sel) return (
    <div className="rj-picked"><span><b>{sel.name}</b>{showBalance && sel.balance !== undefined && <small> · {t('baaki')} {inr(sel.balance, { decimals: false })}</small>}</span><button type="button" className="rj-x" aria-label={t('edit')} onClick={() => onChange('')}>×</button></div>
  );
  const body = (
    <>
      {!q && recent.length > 0 && <div className="rj-chips"><small>{t('recent')}</small>{recent.map((a) => <button type="button" key={a.id} className="rj-chip" onClick={() => pick(a)}>{a.name}</button>)}</div>}
      {found.map((a) => <button type="button" key={a.id} className="rj-opt" onClick={() => pick(a)}><span>{a.name}</span>{showBalance && a.balance !== undefined && <small>{inr(a.balance, { decimals: false })}</small>}</button>)}
      {q.trim().length > 0 && !exact && !adding && <button type="button" className="rj-opt new" onClick={() => create(false)}>+ {t('create_named', { name: q.trim() })}</button>}
      {!newKind && q.trim().length > 0 && !exact && <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="kind">{kinds.map((k) => <option key={k} value={k}>{t(k === 'customer' ? 'customer' : k === 'supplier' ? 'supplier' : k === 'staff' ? 'staff_acc' : k === 'expense' ? 'heads' : k)}</option>)}</select>}
      {adding?.similar && (
        <div className="rj-warn">{t('similar', { names: adding.similar.join(', ') })}
          <div className="rj-actions"><button type="button" className="rj-btn" onClick={() => { const a = list.find((x) => x.name === adding.similar[0]); if (a) pick(a); }}>{t('use_existing')}</button><button type="button" className="rj-btn" onClick={() => create(true)}>{t('add_anyway')}</button></div>
        </div>)}
      {err && <p className="rj-err">{err}</p>}
    </>
  );
  return (
    <div className={'rj-picker' + (dropdown ? ' dd' : '')}>
      <input type="search" data-testid="picker-search" placeholder={placeholder || t('search')} value={q} onChange={(e) => { setQ(e.target.value); setAdding(null); setErr(''); }} onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 120)} autoComplete="off" />
      {dropdown ? ((focus || adding || err) && (q || recent.length > 0 || adding || err) && <div className="rj-pdrop" onMouseDown={(e) => { if (e.target.tagName !== 'SELECT' && e.target.tagName !== 'OPTION') e.preventDefault(); }}>{body}</div>) : body}
    </div>
  );
}
