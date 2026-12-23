import { useEffect, useState } from 'react';

// Small shared pieces of the design system (see theme.css): status chip, toast, skeleton, empty state, success screen
const ICON = { ok: '✓', warn: '!', bad: '✕', idle: '○' };
export function Status({ kind = 'idle', children }) { return <span className={'st ' + kind}><i aria-hidden="true">{ICON[kind]}</i>{children}</span>; }
export function FieldMsg({ kind = 'bad', children }) { return children ? <div className={'fieldmsg ' + kind} role={kind === 'bad' ? 'alert' : 'status'}><i aria-hidden="true">{ICON[kind]}</i><span>{children}</span></div> : null; }

// toast('Saved', 'ok') from anywhere; <Toaster /> is mounted once in the app
// toast('Deleted', 'ok', { action: { label: 'Undo', run }, ms: 5000 }): an Undo button instead of an "are you sure?" box
export const toast = (message, kind = 'ok', opt = {}) => { try { window.dispatchEvent(new CustomEvent('app-toast', { detail: { message, kind, action: opt.action, ms: opt.ms, id: Date.now() + Math.random() } })); } catch { /* ignore */ } };
export function Toaster() {
  const [list, setList] = useState([]);
  useEffect(() => {
    const f = (e) => { const t = e.detail; setList((l) => [...l.slice(-2), t]); setTimeout(() => setList((l) => l.filter((x) => x.id !== t.id)), t.ms || 3500); };
    window.addEventListener('app-toast', f); return () => window.removeEventListener('app-toast', f);
  }, []);
  return <div className="toaster" aria-live="polite">{list.map((t) => <div key={t.id} className={'toast ' + t.kind}><i aria-hidden="true">{ICON[t.kind] || ICON.ok}</i><span>{t.message}</span>{t.action && <button type="button" className="toastundo" onClick={() => { setList((l) => l.filter((x) => x.id !== t.id)); t.action.run(); }}>{t.action.label}</button>}</div>)}</div>;
}

export const Skeleton = ({ rows = 3, cards = false }) => <div className="skel" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <i key={i} className={cards ? 'card' : ''} style={cards ? undefined : { width: i === 0 ? '55%' : '100%' }} />)}</div>;

export function Empty({ icon = '📋', title, text, action, onAction }) {
  return <div className="card empty2"><span className="ico" aria-hidden="true">{icon}</span><b>{title}</b>{text && <p>{text}</p>}{action && <button className="primary big" onClick={onAction}>{action}</button>}</div>;
}
export function Success({ title, text, action, onAction }) {
  return <div className="card success" role="status"><div className="tick" aria-hidden="true">✓</div><h2>{title}</h2>{text && <p>{text}</p>}{action && <button className="primary big" onClick={onAction}>{action}</button>}</div>;
}
