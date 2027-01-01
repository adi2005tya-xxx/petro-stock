import { useEffect, useState } from 'react';
import { api, clearAuth } from '../api.js';
import { ThemeSwitch, ComfortSwitch, AccentPicker } from '../themeMode.jsx';
import { toast } from '../ui.jsx';
import Templates from '../owner/Templates.jsx';
import StaffMessageSettings from '../owner/StaffMessageSettings.jsx';
import TestingDefaults from '../owner/TestingDefaults.jsx';
import CrewDefaults from '../owner/CrewDefaults.jsx';
import CrewRule from '../owner/CrewRule.jsx';
import { Holidays, TankLow } from '../owner/LockSettings.jsx';
import { sharedComputer, setSharedComputer } from '../pinLock.jsx';
import { waApp, setWaApp } from '../dayend.js';
import Attendance from './Attendance.jsx';
import Chips from '../touch/Chips.jsx';
import { lang, setLang } from '../i18n.js';
import CreditExclusions from '../owner/CreditExclusions.jsx';
import { tr } from '../i18n.js';

// Settings: appearance, the owner's team (add managers and salespeople), and sign out
const KIND = { manager: 'Manager', worker: 'Salesperson', owner: 'Owner' };


// Each settings group is a closed row with a title; tapping it opens it (only the groups you open are shown)
function WhatsAppApp() { const [v, setV] = useState(waApp()); return <div className="card"><Chips label={tr('wa.title')} value={v} onChange={(x) => { setV(x); setWaApp(x); }} options={[['auto', 'wa.auto'], ['personal', 'wa.personal'], ['business', 'wa.business']].map(([value, l]) => ({ value, label: tr(l) }))} /><small className="muted">{tr('wa.hint')}</small></div>; }
function SharedComputer() { const [on, setOn] = useState(sharedComputer()); return <label className="switchrow"><span><b>{tr('shared.title')}</b><small>{tr('shared.sub')}</small></span><input type="checkbox" role="switch" data-testid="shared-computer" checked={on} onChange={(e) => { setOn(e.target.checked); setSharedComputer(e.target.checked); }} /></label>; }
function Fold({ icon, title, hint, children }) {
  const [open, setOpen] = useState(false);
  return (
    <section className={'card fold' + (open ? ' open' : '')}>
      <button type="button" className="foldhead" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="foldicon" aria-hidden>{icon}</span>
        <span className="foldtitle"><b>{title}</b>{hint && <small>{hint}</small>}</span>
        <span className="foldchev" aria-hidden>▾</span>
      </button>
      {open && <div className="foldbody">{children}</div>}
    </section>
  );
}

const ACT = { unlock: 'Report edited', meter_reset: 'Meter reset' };
function Changes() {
  const [list, setList] = useState(null);
  useEffect(() => { api('shifts?changes=1').then((r) => setList(r.changes)).catch(() => setList([])); }, []);
  return (
    <div className="card"><h3>Change history</h3>
      <small className="muted">Why a report was edited or a meter was reset.</small>
      {!list ? <p className="muted">Loading…</p> : !list.length ? <p className="muted">Nothing changed yet.</p> : list.map((c, i) => (
        <div key={i} className="chg"><b>{ACT[c.action] || c.action}</b> · {c.date} Shift {c.no}<small className="muted"> · {c.role} · {new Date(c.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</small><div>{c.reason || '—'}</div></div>
      ))}
    </div>
  );
}

function Readings() {
  const [list, setList] = useState(null); const [pic, setPic] = useState(null);
  useEffect(() => { api('shifts?meterlog=1').then((r) => setList(r.readings)).catch(() => setList([])); }, []);
  async function show(r) {
    setPic({ r, src: null });
    try { const x = await api(`shifts?photo=1&shift=${r.shift_id}&nozzle=${r.nozzle_id}`); setPic({ r, src: x.photo }); } catch { setPic({ r, src: '' }); }
  }
  return (
    <div className="card"><h3>Past meter readings</h3>
      <small className="muted">Closing readings with the photo captured by the scanner.</small>
      {!list ? <p className="muted">Loading…</p> : !list.length ? <p className="muted">No readings yet.</p> : list.map((r) => (
        <div key={r.shift_id + '-' + r.nozzle_id} className="chg"><b>{r.meter}</b> · {r.date} Shift {r.no}<div>{r.opening ?? '—'} → <b>{r.closing}</b><small className="muted"> · {r.source === 'scan' ? 'scanned' : 'typed'}{r.worker ? ' · ' + r.worker : ''}{r.reset_reason ? ' · reset: ' + r.reset_reason : ''}</small>
          {r.has_photo && <> <button type="button" className="mini" onClick={() => show(r)}>📷 Photo</button></>}</div></div>
      ))}
      {pic && <div className="photomodal" onClick={() => setPic(null)}><div className="card" onClick={(e) => e.stopPropagation()}><b>{pic.r.meter} · {pic.r.date} Shift {pic.r.no}</b>{pic.src === null ? <p className="muted">Loading…</p> : pic.src ? <img src={pic.src} alt="Meter reading" style={{ width: '100%', borderRadius: 10 }} /> : <p className="err">Photo not available</p>}<button type="button" onClick={() => setPic(null)}>Close</button></div></div>}
    </div>
  );
}

function Team() {
  const [people, setPeople] = useState(null); const [err, setErr] = useState('');
  const [kind, setKind] = useState('worker'); const [name, setName] = useState(''); const [username, setUsername] = useState(''); const [busy, setBusy] = useState(false);
  const [cred, setCred] = useState(null);
  const load = () => api('workers?team=1').then((d) => { setPeople(d.people); setErr(''); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  async function add(e) {
    e.preventDefault(); if (busy) return; setBusy(true); setErr('');
    try { const r = await api('workers', { method: 'POST', body: { action: 'team_add', kind, name, username: username.trim() || undefined } }); setCred(r.credentials); setName(''); setUsername(''); toast(`${r.credentials.name} added`, 'ok'); load(); }
    catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  async function change(p, body, okText) {
    try { const r = await api('workers', { method: 'POST', body: { action: 'team_update', id: p.id, ...body } }); if (r.credentials) setCred({ ...r.credentials, name: p.name }); toast(okText, 'ok'); load(); }
    catch (x) { setErr(x.message); }
  }
  const copy = async () => { try { await navigator.clipboard.writeText(`Username: ${cred.username}\nPassword: ${cred.password}`); toast('Copied', 'ok'); } catch { toast('Select and copy the text', 'warn'); } };
  return (
    <div className="card" data-testid="team">
      <h3>Team</h3>
      <small className="muted">Add the managers and salespeople who sign in on this pump.</small>
      {err && <p className="err" role="alert">{err}</p>}
      {cred && (
        <div className="credbox2" data-testid="new-credentials" role="status">
          <b>{cred.name}: write this down. The password is shown only once.</b>
          <span>Username <code>{cred.username}</code></span><span>Password <code>{cred.password}</code></span>
          <div className="row"><button type="button" onClick={copy}>Copy</button><button type="button" onClick={() => setCred(null)}>Done</button></div>
        </div>)}
      {people === null && !err && <div className="skel"><i /><i /><i /></div>}
      {people && people.map((p) => (
        <div key={p.id} className={'teamrow' + (p.active ? '' : ' off')}>
          <span className="who2"><b>{p.name}</b><small className="muted">{KIND[p.role] || p.role} · {p.username}{p.active ? '' : ' · switched off'} · {p.pins ? tr('pin.isSet', { n: p.pins }) : tr('pin.notSet')}</small></span>
          <span className="teamact">{p.pins > 0 && <button type="button" className="mini" data-testid={'resetpin-' + p.id} onClick={() => window.confirm(tr('pin.resetAsk', { name: p.name })) && change(p, { reset_pin: true }, tr('pin.resetDone'))}>{tr('pin.reset')}</button>}</span>
          {p.role !== 'owner' && (
            <span className="teamact">
              <button type="button" className="mini" onClick={() => window.confirm(`Make a new password for ${p.name}?`) && change(p, { reset: true }, 'New password made')}>New password</button>
              <button type="button" className="mini" onClick={() => change(p, { active: !p.active }, p.active ? `${p.name} switched off` : `${p.name} switched on`)}>{p.active ? 'Switch off' : 'Switch on'}</button>
            </span>)}
        </div>))}
      <form className="card inner" onSubmit={add}>
        <b>Add a person</b>
        <div className="seg">{['worker', 'manager'].map((k) => <button type="button" key={k} data-testid={'team-kind-' + k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{KIND[k]}</button>)}</div>
        <input data-testid="team-name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input data-testid="team-username" placeholder="Username (optional, made from the name)" value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" />
        <button className="primary" data-testid="team-add" disabled={busy || name.trim().length < 2}>{busy ? 'Adding…' : `Add ${KIND[kind].toLowerCase()}`}</button>
      </form>
    </div>
  );
}

export default function SettingsPage({ role, goAttendance }) {
  const owner = role === 'owner';
  return (
    <>
      {role === 'sales' && <Fold icon="📅" title="Attendance" hint="The days and shifts you worked"><Attendance role={role} /></Fold>}
      <Fold icon="🌐" title={tr('lang.title')} hint={tr('lang.sub')}><div className="card"><Chips label={tr('lang.title')} value={lang()} onChange={(l) => { setLang(l); location.reload(); }} options={[{ value: 'en', label: 'English' }, { value: 'mr', label: 'मराठी' }, { value: 'hi', label: 'हिंदी' }]} /><small className="muted">{tr('lang.help')}</small></div></Fold>
      <Fold icon="🎨" title="Appearance" hint="Theme and text size"><div className="card"><ThemeSwitch /><AccentPicker /><ComfortSwitch /></div></Fold>
      {owner && <Fold icon="💬" title={tr('staffmsg.title')} hint={tr('staffmsg.sub')}><StaffMessageSettings /></Fold>}
      {owner && <Fold icon="📨" title={tr('tpl.title')} hint={tr('tpl.sub')}><Templates /></Fold>}
      {owner && <Fold icon="🚫" title={tr('nc.title')} hint={tr('nc.sub')}><CreditExclusions /></Fold>}
      {role !== 'sales' && <Fold icon="💬" title={tr('wa.title')} hint={tr('wa.sub')}><WhatsAppApp /></Fold>}
      <Fold icon="💻" title={tr('shared.title')} hint={tr('shared.sub')}><SharedComputer /></Fold>
      {owner && <Fold icon="📅" title={tr('hol.title')} hint={tr('hol.sub')}><Holidays /></Fold>}
      {owner && <Fold icon="🛢️" title={tr('tlow.title')} hint={tr('tlow.sub')}><TankLow /></Fold>}
      {owner && <Fold icon="🧭" title={tr('rule.title')} hint={tr('rule.hint')}><CrewRule /></Fold>}
      {owner && <Fold icon="👥" title={tr('crewdef.title')} hint={tr('crewdef.sub')}><CrewDefaults /></Fold>}
      {owner && <Fold icon="🧪" title={tr('tdef.title')} hint={tr('tdef.sub')}><TestingDefaults /></Fold>}
      {owner && <Fold icon="👥" title="Team" hint="Add managers and salespeople, new passwords, switch off"><Team /></Fold>}
      {owner && <Fold icon="🕘" title="Change history" hint="Reports edited and meters reset"><Changes /></Fold>}
      {owner && <Fold icon="⛽" title="Past meter readings" hint="Closing readings with the scanner photo"><Readings /></Fold>}
      <div className="card"><h3>Account</h3><button type="button" data-testid="sign-out" onClick={() => { clearAuth(); location.reload(); }}>Sign out</button></div>
    </>
  );
}
