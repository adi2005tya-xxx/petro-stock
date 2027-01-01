import { useEffect, useState } from 'react';
import { waUrl } from '../dayend.js';
import { createPortal } from 'react-dom';

// Text that saves when you leave the box (or press Enter), only if it changed.
export function Editable({ value, onSave, placeholder, className = '', type = 'text', inputMode }) {
  const [v, setV] = useState(value ?? '');
  useEffect(() => setV(value ?? ''), [value]);
  const commit = () => { if (String(v).trim() !== String(value ?? '').trim()) onSave(String(v).trim()); };
  return <input className={className} type={type} inputMode={inputMode} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

const ROLE_TEXT = { owner: 'Owner', manager: 'Manager', worker: 'Worker' };

// The login that was just created or reset. The password is shown only now.
export function CredentialSheet({ cred, pumpName, onClose }) {
  const [copied, setCopied] = useState(false);
  const text = `${pumpName ? pumpName + '\n' : ''}Login for ${cred.name || cred.username}${cred.role ? ' (' + ROLE_TEXT[cred.role] + ')' : ''}\nLink: ${location.origin}${cred.code ? '/' + cred.code : ''}\nUsername: ${cred.username}\nPassword: ${cred.password}`;
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { window.prompt('Copy this', text); } };
  return createPortal(
    <div className="modal"><div className="modalcard credcard">
      <h3>Login created</h3>
      <p className="muted" style={{ margin: 0 }}>{cred.name ? <b>{cred.name}</b> : null}{cred.role ? ' · ' + ROLE_TEXT[cred.role] : ''}</p>
      <div className="credbox"><small>Username</small><b data-t="cred-user">{cred.username}</b><small>Password</small><b data-t="cred-pass">{cred.password}</b></div>
      <small className="muted">The password is shown only now. Share it, or reset it later from the People tab.</small>
      <div className="row"><button onClick={copy}>{copied ? '✓ Copied' : 'Copy'}</button>
        <a className="btnlink" href={waUrl('', text)} target="_blank" rel="noreferrer">WhatsApp</a></div>
      <button className="primary big" onClick={onClose}>Done</button>
    </div></div>, document.body);
}
