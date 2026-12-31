import { useEffect, useRef, useState } from 'react';
import { tr, lang, setLang } from '../i18n.js';
import { ThemeSwitch } from '../themeMode.jsx';
import { leftLogo, placeLine } from '../../shared/brand.js';
import { ROLE_LABEL } from '../config.js';

// The top band. Laptop: an 80 px band in the hero colours (logo on a white tile, pump name and place, day / date / shift, the person's round button).
// Phone: a 64 px white bar (logo, name, short date and shift below it, the person's button). The logo, name and place come from the pump's own settings.
const LOC = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' };
const IST = { timeZone: 'Asia/Kolkata' };
const lettersOf = (s, n = 2) => Array.from(String(s || '').split(/\s+/).filter(Boolean)).slice(0, n).map((w) => Array.from(w)[0]).join('').toUpperCase();
export const shiftNow = () => { const h = Number(new Date().toLocaleTimeString('en-GB', { ...IST, hour: '2-digit', hour12: false }).slice(0, 2)); return h >= 6 && h < 18 ? 'day' : 'night'; };
const Sun = () => <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="currentColor" /><g stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></g></svg>;
const Moon = () => <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" fill="currentColor" /></svg>;

function AccountMenu({ auth, canSettings, goSettings, onLock }) {
  const [open, setOpen] = useState(false); const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const f = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); }, k = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', f); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('pointerdown', f); document.removeEventListener('keydown', k); };
  }, [open]);
  const me = auth.name || ROLE_LABEL[auth.role] || '';
  return (
    <div className="hb-account" ref={box}>
      <button type="button" className="hb-initials" data-testid="account-btn" aria-label={me} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{lettersOf(me) || '?'}</button>
      {open && (
        <div className="hb-pop" role="menu">
          <div className="hb-who"><b title={me}>{me}</b><small>{ROLE_LABEL[auth.role] || auth.role}</small></div>
          {canSettings && <button type="button" role="menuitem" data-testid="menu-settings" onClick={() => { setOpen(false); goSettings(); }}>{tr('hdr.settings')}</button>}
          {auth.kind && !auth.viaAdmin && <button type="button" role="menuitem" data-testid="lock-now" onClick={() => { setOpen(false); onLock(); }}>🔒 {tr('lock.now')}</button>}
          <div className="hb-row"><small>{tr('hdr.language')}</small>
            <div className="seg" role="group" aria-label={tr('hdr.language')}>{[['en', 'English'], ['hi', 'हिन्दी'], ['mr', 'मराठी']].map(([k, n]) => <button key={k} type="button" data-testid={'lang-' + k} className={lang() === k ? 'on' : ''} aria-pressed={lang() === k} onClick={() => { setLang(k); location.reload(); }}>{n}</button>)}</div></div>
          <div className="hb-row"><small>{tr('hdr.appearance')}</small><ThemeSwitch /></div>
          <button type="button" role="menuitem" className="hb-out" data-testid="menu-signout" onClick={() => { try { localStorage.removeItem('auth-v1'); localStorage.removeItem('pump-settings-v1'); } catch { /* ignore */ } location.reload(); }}>{tr('hdr.signout')}</button>
        </div>)}
    </div>
  );
}

export default function AppHeader({ auth, cfg, pumpFallback, closing, closeTitle, canSettings, goSettings, onLock, className = '' }) {
  const name = cfg.heading || pumpFallback || 'Petrol Pump', place = placeLine(cfg), logo = leftLogo(cfg);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);
  const l = lang(), shift = shiftNow();
  const day = now.toLocaleDateString(LOC[l] || 'en-IN', { ...IST, weekday: 'long' });
  const date = now.toLocaleDateString(LOC[l] || 'en-IN', { ...IST, day: 'numeric', month: 'short', year: 'numeric' });
  const short = now.toLocaleDateString(LOC[l] || 'en-IN', { ...IST, weekday: 'short', day: 'numeric', month: 'short' });
  const shiftTxt = tr(shift === 'day' ? 'lock.day' : 'lock.night');
  return (
    <header className={'appbar newbar ' + (closing ? 'closing ' : 'branded ') + className} data-testid="app-header">
      <div className="hb-brand">
        <span className="hb-logo" aria-hidden={logo ? undefined : 'true'}>{logo ? <img src={logo} alt="" /> : <b>{lettersOf(name)}</b>}</span>
        <span className="hb-text">
          <b className="hb-name" title={name} data-testid="hb-name">{name}</b>
          {place && <small className="hb-place" title={place} data-testid="hb-place">{place}</small>}
          <small className="hb-sub">{short} · <span className={'hb-s ' + shift}>{shift === 'day' ? <Sun /> : <Moon />}{shiftTxt}</span></small>
        </span>
      </div>
      <div className="barclose"><div className="bartitle">{closeTitle || ' '}</div><div id="bar-extra" /></div>
      <div className="hb-right">
        <span className="hb-when" data-testid="hb-when"><b>{day}</b><small>{date}</small></span>
        <span className={'hb-shift ' + shift} data-testid="hb-shift">{shift === 'day' ? <Sun /> : <Moon />}{shiftTxt}</span>
        <AccountMenu auth={auth} canSettings={canSettings} goSettings={goSettings} onLock={onLock} />
      </div>
    </header>
  );
}
