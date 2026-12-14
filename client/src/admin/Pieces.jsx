import { useState } from 'react';
import { say } from './adminApi.js';

export const Chip = ({ fuel }) => <span className={'ac-chip ' + fuel}>{fuel}</span>;
export function Toggle({ on, onChange, label }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={'ac-switch' + (on ? ' on' : '')} onClick={() => onChange(!on)}><i /></button>;
}
export const Field = ({ label, hint, children }) => <label className="ac-f"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
export function Copy({ text, label = 'Copy link' }) {
  const [ok, setOk] = useState(false);
  return <button type="button" className="ac-btn ghost sm" onClick={async () => { try { await navigator.clipboard.writeText(text); setOk(true); say('Link copied'); setTimeout(() => setOk(false), 1500); } catch { window.prompt('Copy this', text); } }}>{ok ? '✓ Copied' : label}</button>;
}
export const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
