import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
const AdminApp = React.lazy(() => import('./admin/AdminApp.jsx'));
const RojmelApp = React.lazy(() => import('./rojmel/RojmelApp.jsx'));
import './style.css';
import './theme.css';
import './tokens.css';
import './touch.css';
import './touch/motion.css';
import './lock/lock.css';
import './header/header.css';
import { startFitText } from './fitText.js';
import GlobalTouch from './touch/GlobalTouch.jsx';
import Guide from './touch/Guide.jsx';
import { startAutoTranslate } from './autoTranslate.js';

// /admin = platform admin portal; /rojmel = the rojmel page; /<pump-code> = that petrol pump's own link; / = the app
try {                                                        // a sign-in handed over by the admin portal (kept out of the address bar at once)
  const m = /[#&]as=([^&]+)/.exec(location.hash);
  if (m) { const a = JSON.parse(decodeURIComponent(escape(atob(m[1])))); localStorage.setItem('auth-v1', JSON.stringify(a)); if (a.pump && a.pump.code) localStorage.setItem('pump-code', a.pump.code); history.replaceState(null, '', location.pathname); }
} catch { /* ignore */ }
const seg = location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
const isAdmin = seg === 'admin';
const isRojmel = seg === 'rojmel';
export const PUMP_CODE = !isAdmin && !isRojmel && /^[a-z0-9._-]+$/.test(seg) ? seg : '';
if (PUMP_CODE) { try { localStorage.setItem('pump-code', PUMP_CODE); } catch { /* ignore */ } }
// A number box must never change because the mouse wheel or trackpad scrolled over it: leave the box as soon as the wheel turns on it (the page then scrolls as usual)
document.addEventListener('wheel', (e) => { const el = document.activeElement; if (el && el.tagName === 'INPUT' && el.type === 'number' && (el === e.target || el.contains(e.target))) el.blur(); }, { passive: true });
// if one screen ever fails, show a message with a way back instead of a blank page
class Guard extends React.Component {
  constructor(p) { super(p); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  render() {
    if (!this.state.err) return this.props.children;
    return <main><div className="card" style={{ textAlign: 'center' }}><h3>Something went wrong on this screen</h3><p className="muted">{String(this.state.err.message || this.state.err).slice(0, 160)}</p><button className="primary big" onClick={() => location.reload()}>Reload</button></div></main>;
  }
}
createRoot(document.getElementById('root')).render(<Guard><React.Suspense fallback={null}>{isAdmin ? <AdminApp /> : isRojmel ? <RojmelApp /> : <App />}</React.Suspense><GlobalTouch />{!isAdmin && !isRojmel && <Guide />}</Guard>);

startAutoTranslate();          // मराठी / हिंदी: the texts typed into the screens are swapped for their translation

// After a new version is published, an open tab can still ask for files of the old version that no longer exist: load the new version once instead of failing
window.addEventListener('vite:preloadError', (e) => {
  try { if (sessionStorage.getItem('reloaded-for-update')) return; sessionStorage.setItem('reloaded-for-update', '1'); } catch { /* ignore */ }
  e.preventDefault(); location.reload();
});

if (!isRojmel) startFitText();                       // text that would drop to a second line is made a little smaller instead
