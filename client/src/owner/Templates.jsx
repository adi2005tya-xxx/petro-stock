import { useRef, useState } from 'react';
import { api } from '../api.js';
import { tr } from '../i18n.js';
import { PLACEHOLDERS, SAMPLE, aiPrompt, message, paymentMessage } from '../dayend.js';
import { setTemplates, useTemplates } from '../templates.js';

// Owner: design the WhatsApp messages sent to customers. Several templates per kind, one in use. A ready prompt helps an AI write the wording.
export default function Templates() {
  const { templates } = useTemplates();
  const [kind, setKind] = useState('statement');
  const [edit, setEdit] = useState(null);                       // { id?, name, body }
  const [msg, setMsg] = useState(''); const [copied, setCopied] = useState(false);
  const area = useRef(null);
  const list = templates.filter((x) => x.kind === kind);
  const post = async (body) => { setMsg(''); try { const d = await api('customers', { method: 'POST', body: { kind, ...body } }); setTemplates(d.templates); return true; } catch (e) { setMsg(e.message); return false; } };
  const insert = (k) => {
    const el = area.current, tag = `{${k}}`; if (!el) return;
    const a = el.selectionStart ?? edit.body.length, z = el.selectionEnd ?? a;
    setEdit({ ...edit, body: edit.body.slice(0, a) + tag + edit.body.slice(z) });
    setTimeout(() => { el.focus(); el.setSelectionRange(a + tag.length, a + tag.length); }, 0);
  };
  const preview = (body) => (kind === 'payment' ? paymentMessage(SAMPLE.payment.entry, SAMPLE.payment.name, 'Shree Petroleum', body) : message(SAMPLE.statement, 'Shree Petroleum', body));
  async function copy() { try { await navigator.clipboard.writeText(aiPrompt(kind)); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* the text can be selected by hand */ } }

  return (
    <section className="card tpl">
      <div className="seg tplseg">{['statement', 'payment'].map((k) => <button key={k} type="button" className={kind === k ? 'on' : ''} onClick={() => { setKind(k); setEdit(null); }}>{tr('tpl.' + k)}</button>)}</div>
      {msg && <p className="err">{msg}</p>}
      {!edit && (<>
        <div className={'tplrow' + (!list.some((x) => x.active) ? ' on' : '')}><span><b>{tr('tpl.standard')}</b><small>{tr('tpl.standardHint')}</small></span>
          {list.some((x) => x.active) ? <button type="button" onClick={() => post({ action: 'template_use' })}>{tr('tpl.use')}</button> : <span className="badge ok">✓ {tr('tpl.inUse')}</span>}</div>
        {list.map((x) => (
          <div key={x.id} className={'tplrow' + (x.active ? ' on' : '')}><span><b>{x.name}</b><small>{x.body.split('\n')[0].slice(0, 70)}</small></span>
            <span className="tplact">{x.active ? <span className="badge ok">✓ {tr('tpl.inUse')}</span> : <button type="button" onClick={() => post({ action: 'template_use', id: x.id })}>{tr('tpl.use')}</button>}
              <button type="button" onClick={() => setEdit({ id: x.id, name: x.name, body: x.body })}>{tr('tpl.edit')}</button>
              <button type="button" className="mini" aria-label={tr('tpl.delete')} onClick={() => window.confirm(tr('tpl.confirmDelete')) && post({ action: 'template_delete', id: x.id })}>✕</button></span></div>))}
        <button type="button" className="primary" onClick={() => setEdit({ name: '', body: '' })}>+ {tr('tpl.new')}</button>
        <div className="aibox tplframe">
          <b>✨ {tr('tpl.aiTitle')}</b><small className="muted">{tr('tpl.aiSteps')}</small>
          <textarea readOnly rows={7} value={aiPrompt(kind)} onFocus={(e) => e.target.select()} aria-label={tr('tpl.aiTitle')} />
          <button type="button" onClick={copy}>{copied ? '✓ ' + tr('tpl.copied') : tr('tpl.copy')}</button>
        </div>
      </>)}
      {edit && (<div className="tpledit">
        <div className="tplframe"><label className="lbl">{tr('tpl.name')}<input value={edit.name} maxLength={60} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label></div>
        <div className="tplframe"><label className="lbl">{tr('tpl.body')}<textarea ref={area} rows={9} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></label>
          <small className="muted">{tr('tpl.insert')}</small>
          <div className="chipsrow tplchips">{PLACEHOLDERS[kind].map(([k, d]) => <button key={k} type="button" title={d} onClick={() => insert(k)}>{`{${k}}`}</button>)}</div></div>
        <div className="tplframe"><b>{tr('tpl.preview')}</b>
          <div className="wabg"><pre className="tplprev wabubble">{edit.body.trim() ? preview(edit.body) : '—'}</pre></div></div>
        <div className="row"><button type="button" onClick={() => setEdit(null)}>{tr('tpl.cancel')}</button>
          <button type="button" className="primary" disabled={edit.name.trim().length < 2 || edit.body.trim().length < 5} onClick={async () => { if (await post({ action: 'template_save', id: edit.id, name: edit.name, body: edit.body })) setEdit(null); }}>{tr('tpl.save')}</button></div>
      </div>)}
    </section>
  );
}
