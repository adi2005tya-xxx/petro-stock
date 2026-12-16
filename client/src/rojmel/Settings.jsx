import ConnectPump from './ConnectPump.jsx';
import { useCallback, useEffect, useState } from 'react';
import { rj } from './rapi.js';
import { t, typeLabel, setLang, getLang } from './i18n.js';
import { LANGS } from './locales.js';
import { inr, dateTimeOf } from './fmt.js';
import { TYPES } from '../../shared/rojmelEngine.js';

const ROLE_KEYS = ['owner', 'manager', 'staff', 'ca'];
const BUILTIN = ['sale', 'credit_sale', 'collect', 'credit_purchase', 'supplier_pay', 'expense', 'bank_deposit', 'bank_withdraw', 'drawings', 'capital_in', 'staff_advance'];

function Business({ ctx }) {
  const b = ctx.business; const [f, setF] = useState({ name: b.name, language: b.language, approval_limit: b.approval_limit && Number(b.approval_limit) ? String(Number(b.approval_limit)) : '', gst_enabled: b.gst_enabled, day_close_reminder_time: b.day_close_reminder_time || '', start_page: String(ctx.startPage || 1) });
  const [msg, setMsg] = useState(''); const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => { setMsg(''); try { await rj('settings', {}, { ...f }); setLang(f.language); setMsg(t('saved')); ctx.reloadMe(); } catch (e) { setMsg(e.message); } };
  return (
    <div className="rj-card"><h3>{t('business')}</h3>
      <label>{t('business_name')}<input value={f.name} onChange={(e) => set('name', e.target.value)} /></label>
      <label>{t('language')}<select value={f.language} onChange={(e) => set('language', e.target.value)}>{Object.entries(LANGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>{t('approval_limit')}<input inputMode="decimal" value={f.approval_limit} onChange={(e) => set('approval_limit', e.target.value.replace(/[^0-9.]/g, ''))} data-testid="approval-limit" /></label>
      <p className="rj-hint">{t('approval_help')}</p>
      <label>{t('start_page')}<input inputMode="numeric" value={f.start_page} onChange={(e) => set('start_page', e.target.value.replace(/\D/g, ''))} data-testid="start-page" /></label>
      <label className="rj-check"><input type="checkbox" checked={f.gst_enabled} onChange={(e) => set('gst_enabled', e.target.checked)} /> {t('gst')}</label>
      <label>{t('reminder')}<input type="time" value={f.day_close_reminder_time} onChange={(e) => set('day_close_reminder_time', e.target.value)} /></label>
      <div className="rj-actions"><button className="rj-btn pri" data-testid="save-business" onClick={save}>{t('save')}</button></div>{msg && <p className={msg === t('saved') ? 'rj-ok' : 'rj-err'}>{msg}</p>}
    </div>
  );
}

function People() {
  const [users, setUsers] = useState([]); const [f, setF] = useState({ name: '', phone: '', role: 'staff', pin: '' }); const [err, setErr] = useState('');
  const load = useCallback(() => rj('users').then((x) => setUsers(x.users)).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const add = async () => { setErr(''); try { await rj('user_add', {}, f); setF({ name: '', phone: '', role: 'staff', pin: '' }); load(); } catch (e) { setErr(e.message); } };
  const upd = async (u, patch) => { setErr(''); try { await rj('user_update', {}, { user_id: u.id, ...patch }); load(); } catch (e) { setErr(e.message); } };
  return (
    <div className="rj-card"><h3>{t('people')}</h3>
      {users.map((u) => <div key={u.id} className={'rj-urow' + (u.active ? '' : ' off')}><span><b>{u.name}</b><small> {u.phone}</small></span>
        <select value={u.role} onChange={(e) => upd(u, { role: e.target.value })} aria-label={t('role')}>{ROLE_KEYS.map((r) => <option key={r} value={r}>{t(r)}</option>)}</select>
        <button className="rj-btn" onClick={() => upd(u, { active: !u.active })}>{u.active ? t('hide') : t('active')}</button></div>)}
      <span className="rj-lab">{t('add_person')}</span>
      <div className="rj-two"><input placeholder={t('name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} data-testid="user-name" /><input placeholder={t('phone')} inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} data-testid="user-phone" /></div>
      <div className="rj-two"><select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} data-testid="user-role">{ROLE_KEYS.map((r) => <option key={r} value={r}>{t(r)}</option>)}</select><input placeholder={t('pin')} inputMode="numeric" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, '').slice(0, 6) })} /></div>
      {err && <p className="rj-err">{err}</p>}<div className="rj-actions"><button className="rj-btn pri" data-testid="user-add" onClick={add}>{t('add')}</button></div>
    </div>
  );
}

function Accounts({ ctx }) {
  const [f, setF] = useState({ name: '', kind: 'customer', opening: '' }); const [err, setErr] = useState(''); const [hidden, setHidden] = useState(false);
  const groups = [['customer', 'customers'], ['supplier', 'suppliers'], ['staff', 'staff_acc'], ['expense', 'heads'], ['bank', 'banks']];
  const add = async (force) => { setErr(''); try { await rj('account_add', {}, { ...f, force }); setF({ ...f, name: '', opening: '' }); ctx.reloadAccounts(); } catch (e) { if (e.code === 'similar' && window.confirm(e.message + '\n' + t('add_anyway') + '?')) add(true); else if (e.code !== 'similar') setErr(e.message); } };
  const toggle = async (a) => { setErr(''); try { await rj('account_edit', {}, { id: a.id, name: a.name, phone: a.phone, active: !a.active }); ctx.reloadAccounts(); } catch (e) { setErr(e.message); } };
  return (
    <div className="rj-card"><h3>{t('accounts')}</h3>
      {groups.map(([k, lab]) => { const rows = ctx.accounts.filter((a) => a.kind === k && !a.system && (hidden || a.active)); if (!rows.length) return null;
        return <div key={k}><span className="rj-lab">{t(lab)}</span>{rows.map((a) => <div key={a.id} className={'rj-urow' + (a.active ? '' : ' off')}><span><b>{a.name}</b>{a.balance !== undefined && <small> {k === 'expense' ? '' : (k === 'supplier' ? t('to_give') : t('to_get')) + ' ' + inr(a.balance, { decimals: false })}</small>}</span><button className="rj-btn" onClick={() => toggle(a)}>{a.active ? t('hide') : t('active')}</button></div>)}</div>; })}
      <label className="rj-check"><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} /> {t('show_hidden')}</label>
      <div className="rj-two"><input placeholder={t('name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} data-testid="acc-name" />
        <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} data-testid="acc-kind">{groups.map(([k, lab]) => <option key={k} value={k}>{t(lab)}</option>)}</select></div>
      <input placeholder={t('party_balance')} inputMode="decimal" value={f.opening} onChange={(e) => setF({ ...f, opening: e.target.value.replace(/[^0-9.]/g, '') })} />
      {err && <p className="rj-err">{err}</p>}<div className="rj-actions"><button className="rj-btn pri" data-testid="acc-add" onClick={() => add(false)}>{t('add')}</button></div>
    </div>
  );
}

function QuickButtons({ ctx }) {
  const cur = ctx.business.settings_quick || ctx.quickAll; const [list, setList] = useState(cur); const [msg, setMsg] = useState('');
  const [c, setC] = useState({ name: '', icon: '', direction: 'out', account_id: '' });
  const has = (id) => list.some((x) => x.id === id);
  const toggle = (id) => setList(has(id) ? list.filter((x) => x.id !== id) : [...list, { id, type: id }]);
  const roles = (x, r) => setList(list.map((y) => (y.id === x.id ? { ...y, roles: (y.roles || []).includes(r) ? y.roles.filter((z) => z !== r) : [...(y.roles || []), r] } : y)));
  const addCustom = () => { if (!c.name.trim()) return; setList([...list, { id: 'c_new' + list.length, custom: true, type: 'generic', name: c.name.trim(), icon: c.icon || '+', direction: c.direction, account_id: c.account_id ? Number(c.account_id) : null, roles: [] }]); setC({ name: '', icon: '', direction: 'out', account_id: '' }); };
  const save = async () => { setMsg(''); try { await rj('settings', {}, { name: ctx.business.name, language: ctx.business.language, approval_limit: ctx.business.approval_limit, gst_enabled: ctx.business.gst_enabled, day_close_reminder_time: ctx.business.day_close_reminder_time, quick: list }); setMsg(t('saved')); ctx.reloadMe(); } catch (e) { setMsg(e.message); } };
  return (
    <div className="rj-card"><h3>{t('quick_buttons')}</h3><p className="rj-hint">{t('quick_help')}</p>
      {BUILTIN.map((id) => <div key={id} className="rj-qrow"><label className="rj-check"><input type="checkbox" checked={has(id)} onChange={() => toggle(id)} data-testid={'qb-' + id} /> {t('t_' + id)}</label>
        {has(id) && <span className="rj-rolechips">{['owner', 'manager', 'staff'].map((r) => { const x = list.find((y) => y.id === id); return <button type="button" key={r} className={'rj-chip' + (!x.roles?.length || x.roles.includes(r) ? ' on' : '')} onClick={() => roles(x, r)}>{t(r)}</button>; })}</span>}</div>)}
      {list.filter((x) => x.custom).map((x) => <div key={x.id} className="rj-urow"><span>{x.icon} <b>{x.name}</b> <small>{x.direction === 'in' ? t('aaya') : t('gaya')}</small></span><button className="rj-btn" onClick={() => setList(list.filter((y) => y.id !== x.id))}>×</button></div>)}
      <span className="rj-lab">{t('custom_button')}</span>
      <div className="rj-two"><input placeholder={t('button_name')} value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} data-testid="cb-name" /><input placeholder="Tea" value={c.icon} maxLength={2} onChange={(e) => setC({ ...c, icon: e.target.value })} /></div>
      <div className="rj-two"><select value={c.direction} onChange={(e) => setC({ ...c, direction: e.target.value })}><option value="in">{t('aaya')}</option><option value="out">{t('gaya')}</option></select>
        <select value={c.account_id} onChange={(e) => setC({ ...c, account_id: e.target.value })}><option value="">{t('fixed_head')}</option>{ctx.accounts.filter((a) => a.kind === 'expense' && a.active && !a.system).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
      <div className="rj-actions"><button className="rj-btn" onClick={addCustom} data-testid="cb-add">{t('add')}</button><button className="rj-btn pri" onClick={save} data-testid="qb-save">{t('save')}</button></div>{msg && <p className={msg === t('saved') ? 'rj-ok' : 'rj-err'}>{msg}</p>}
    </div>
  );
}

function DeletePin({ ctx }) {
  const has = ctx.business.has_delete_pin; const [cur, setCur] = useState(''); const [a, setA] = useState(''); const [b, setB] = useState(''); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const d = (v) => v.replace(/\D/g, '').slice(0, 6);
  const save = async () => { setErr(''); setMsg(''); if (!/^\d{4,6}$/.test(a)) return setErr(t('pin_digits')); if (a !== b) return setErr(t('pin_mismatch')); try { await rj('set_delete_pin', {}, { pin: a, current: cur }); setCur(''); setA(''); setB(''); setMsg(t('saved')); ctx.reloadMe(); } catch (e) { setErr(e.code === 'pin' ? t('wrong_pin') : e.message); } };
  return (
    <div className="rj-card"><h3>{t('delete_pin_section')}</h3><p className="rj-hint">{t('set_pin_first')}</p>
      {has && <input type="password" inputMode="numeric" placeholder={t('current_pin')} value={cur} data-testid="cur-pin" onChange={(e) => setCur(d(e.target.value))} />}
      <div className="rj-two"><input type="password" inputMode="numeric" placeholder={t('new_pin')} value={a} data-testid="set-pin-a" onChange={(e) => setA(d(e.target.value))} /><input type="password" inputMode="numeric" placeholder={t('repeat_pin')} value={b} data-testid="set-pin-b" onChange={(e) => setB(d(e.target.value))} /></div>
      {err && <p className="rj-err">{err}</p>}{msg && <p className="rj-ok">{msg}</p>}
      <div className="rj-actions"><button className="rj-btn pri" data-testid="set-pin-save" onClick={save}>{has ? t('change_pin') : t('set_pin')}</button></div>
    </div>
  );
}

function Audit() {
  const [log, setLog] = useState(null); useEffect(() => { rj('audit').then((x) => setLog(x.log)).catch(() => setLog([])); }, []);
  return <div className="rj-card"><h3>{t('audit')}</h3>{!log ? <p className="rj-muted">{t('loading')}</p> : log.slice(0, 60).map((l) => <div key={l.id} className="rj-hist"><b>{l.action}</b> · {l.by || '—'} · {dateTimeOf(l.at)}{l.reason ? ' · ' + l.reason : ''}</div>)}</div>;
}

export default function Settings({ ctx }) {
  void typeLabel; void TYPES; void getLang;
  return <><Business ctx={ctx} /><ConnectPump /><DeletePin ctx={ctx} /><QuickButtons ctx={ctx} /><People /><Accounts ctx={ctx} /><Audit /></>;
}
