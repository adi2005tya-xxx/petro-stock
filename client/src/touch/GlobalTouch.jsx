import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { tr } from '../i18n.js';
import { haptic } from './gestures.jsx';
import { DateSheet, TimeSheet } from './Pickers.jsx';

// Mounted once for the whole app (staff app, owner portal, admin, Rojmel). It gives every screen, without editing the screen:
//  - the big on-screen number pad on every amount / litre / meter / dip box (with a "Use keyboard" link),
//  - a calendar sheet for every date box and hour/minute wheels for every time box,
//  - Esc closes the older pop-ups, a small tick on primary buttons, and pull-down-to-refresh.
const NUM = 'input[inputmode="decimal"],input[inputmode="numeric"],input[type="number"]';
const PAD = 'tel,url,email,password,search';
const setNative = (el, v) => { const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); d.set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
const isNum = (el) => el && el.matches && (el.matches(NUM) || (el.tagName === 'INPUT' && el.dataset.im)) && !el.readOnly && !el.disabled && !el.closest('[data-nokeypad]') && !PAD.split(',').includes(el.type);
const padOff = () => true;                  // the app's own number pad is switched off: the phone's keyboard is used (one keyboard only)
const labelOf = (el) => el.getAttribute('aria-label') || el.placeholder || (el.closest('label') && el.closest('label').childNodes[0] && el.closest('label').childNodes[0].textContent) || '';

function Keypad({ el, onClose, onKeyboard }) {
  const [, tick] = useState(0);
  const orig = el.dataset.im || 'decimal', decimal = orig !== 'numeric' && !(el.type === 'number' && el.step === '1');
  useEffect(() => { const f = () => tick((n) => n + 1); el.addEventListener('input', f); return () => el.removeEventListener('input', f); }, [el]);
  const fresh = useRef(true);                           // a box that already holds a number: the first digit typed replaces it
  const press = (k) => {
    haptic(6); let v = el.value || '';
    if (fresh.current && k !== '⌫') v = '';
    fresh.current = false;
    if (k === '⌫') v = v.slice(0, -1);
    else if (k === 'C') v = '';
    else if (k === '.') { if (!decimal || v.includes('.')) return; v = v === '' ? '0.' : v + '.'; }
    else { if (el.maxLength > 0 && v.length >= el.maxLength) return; v = v === '0' ? k : v + k; }
    setNative(el, v);
  };
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', decimal ? '.' : '', '0', '⌫'];
  const pad = useRef(null);
  // keep the box that is being filled visible: scroll the page until it sits just above the pad, so the digits typed can be seen
  useLayoutEffect(() => {
    const show = () => { const h = pad.current ? pad.current.getBoundingClientRect().height : 0, r = el.getBoundingClientRect(), room = window.innerHeight - h - 12; if (r.bottom > room || r.top < 60) window.scrollBy({ top: r.bottom - room + (r.height > 90 ? 0 : 24), behavior: 'smooth' }); };
    show(); const t = setTimeout(show, 120); return () => clearTimeout(t);
  }, [el]);
  return createPortal(
    <div ref={pad} className="tkeypad compact" role="dialog" aria-label={tr('touch.keypad')} onMouseDown={(e) => e.preventDefault()}>
      <div className="tkp-top"><button type="button" className="linkbtn" onClick={onKeyboard}>{tr('touch.useKeyboard')}</button><button type="button" className="tkp-x" aria-label={tr('touch.close')} onClick={onClose}>✕</button></div>
      <div className="tkp-grid">{keys.map((k, i) => (k ? <button key={k} type="button" aria-label={k === '⌫' ? 'Backspace' : undefined} onClick={() => press(k)}>{k}</button> : <span key={i} />))}</div>
      <div className="tkp-act one"><button type="button" className="primary" onClick={onClose}>{tr('touch.done')}</button></div>
    </div>, document.body);
}

export default function GlobalTouch() {
  const [kp, setKp] = useState(null);                 // the number box being filled
  const [dt, setDt] = useState(null);                 // { el, type }
  const [pull, setPull] = useState(0);
  const kpRef = useRef(null); kpRef.current = kp;

  useEffect(() => {
    let refocusing = null;
    const open = (el) => {
      if (padOff() || el.dataset.kb === '1') return;
      if (!el.dataset.im) el.dataset.im = el.getAttribute('inputmode') || 'decimal';
      const was = el.getAttribute('inputmode');
      el.setAttribute('inputmode', 'none');           // the phone's own keyboard stays down while the pad is up
      if (was !== 'none' && document.activeElement === el) { refocusing = el; el.blur(); setTimeout(() => { try { el.focus({ preventScroll: true }); } catch { /* ignore */ } refocusing = null; }, 0); }       // focused by the program (not a tap): the phone already raised its keyboard, so take the focus back to put it away
      if (kpRef.current !== el) setKp(el);
      setTimeout(() => { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch { /* ignore */ } }, 60);
    };
    const pd = (e) => {                               // before the box takes focus: make sure the phone will not raise its keyboard
      const el = e.target.closest && e.target.closest('input'); if (!el) return;
      if (isNum(el) && !padOff() && el.dataset.kb !== '1') { if (!el.dataset.im) el.dataset.im = el.getAttribute('inputmode') || 'decimal'; el.setAttribute('inputmode', 'none'); }
      if ((el.type === 'date' || el.type === 'time') && !el.disabled && !el.readOnly && !el.dataset.native) e.preventDefault();
    };
    const click = (e) => {
      const el = e.target.closest && e.target.closest('input'); if (!el) return;
      if ((el.type === 'date' || el.type === 'time') && !el.disabled && !el.readOnly && !el.dataset.native) { e.preventDefault(); setDt({ el, type: el.type }); return; }
      if (isNum(el)) open(el);
    };
    const fin = (e) => { const el = e.target; if (isNum(el)) open(el); };
    const fout = (e) => { const t = e.target; if (refocusing === t) return; if (t.dataset && t.dataset.im) { t.setAttribute('inputmode', t.dataset.im); if (t.dataset.kb === '1') t.dataset.kb = ''; } };     // leaving the box gives it its own keyboard type back
    const key = (e) => {
      const el = e.target;
      if ((e.key === 'Enter' || e.key === ' ') && el.matches && el.matches('input[type=date],input[type=time]') && !el.dataset.native) { e.preventDefault(); setDt({ el, type: el.type }); return; }
      if (e.key === 'Escape') {
        if (kpRef.current) { setKp(null); return; }
        const pops = document.querySelectorAll('.modal,.photomodal,.rscrim,.ccmodal'); if (pops.length) pops[pops.length - 1].click();     // the older pop-ups close with Esc too
      }
    };
    const away = (e) => { if (kpRef.current && !e.target.closest('.tkeypad') && !(e.target.closest && e.target.closest('input') === kpRef.current)) { if (!isNum(e.target.closest && e.target.closest('input'))) setKp(null); } };
    const tick = (e) => { const b = e.target.closest && e.target.closest('button.primary,.tchip,.rcheck'); if (b && !b.disabled) haptic(8); };
    document.addEventListener('pointerdown', pd, true); document.addEventListener('click', click, true); document.addEventListener('focusin', fin, true); document.addEventListener('focusout', fout, true);
    document.addEventListener('keydown', key, true); document.addEventListener('click', away); document.addEventListener('pointerdown', tick);
    return () => { document.removeEventListener('pointerdown', pd, true); document.removeEventListener('click', click, true); document.removeEventListener('focusin', fin, true); document.removeEventListener('focusout', fout, true); document.removeEventListener('keydown', key, true); document.removeEventListener('click', away); document.removeEventListener('pointerdown', tick); };
  }, []);

  useEffect(() => { document.body.classList.toggle('kp-open', !!kp); return () => document.body.classList.remove('kp-open'); }, [kp]);

  // pull down at the top of a screen to refresh the lists (screens listen to 'app-refresh')
  useEffect(() => {
    let y0 = null, dy = 0;
    const ts = (e) => { y0 = window.scrollY <= 0 && e.touches.length === 1 && !e.target.closest('.tsheet,.tkeypad,input,textarea,select,.scrollx,.twheel') ? e.touches[0].clientY : null; dy = 0; };
    const tm = (e) => { if (y0 === null) return; dy = Math.max(0, e.touches[0].clientY - y0); setPull(Math.min(110, dy * 0.6)); };
    const te = () => { if (y0 !== null && dy * 0.6 > 70) { haptic(12); window.dispatchEvent(new Event('app-refresh')); setPull(60); setTimeout(() => setPull(0), 700); } else setPull(0); y0 = null; dy = 0; };
    window.addEventListener('touchstart', ts, { passive: true }); window.addEventListener('touchmove', tm, { passive: true }); window.addEventListener('touchend', te); window.addEventListener('touchcancel', te);
    return () => { window.removeEventListener('touchstart', ts); window.removeEventListener('touchmove', tm); window.removeEventListener('touchend', te); window.removeEventListener('touchcancel', te); };
  }, []);

  const closeKp = () => { const el = kp; setKp(null); if (el && el.dataset.im) { /* keep inputmode none until blur so the keyboard does not pop up on Done */ } };
  const useKeyboard = () => { const el = kp; setKp(null); if (!el) return; el.dataset.kb = '1'; el.setAttribute('inputmode', el.dataset.im || 'decimal'); el.blur(); setTimeout(() => el.focus(), 30); };
  return (
    <>
      {kp && <Keypad key={kp.id || 'kp'} el={kp} onClose={closeKp} onKeyboard={useKeyboard} />}
      {dt && dt.type === 'date' && <DateSheet value={dt.el.value} min={dt.el.min} max={dt.el.max} onPick={(v) => setNative(dt.el, v)} onClose={() => setDt(null)} />}
      {dt && dt.type === 'time' && <TimeSheet value={dt.el.value} clearable onPick={(v) => setNative(dt.el, v)} onClose={() => setDt(null)} />}
      {pull > 0 && <div className="tpull" style={{ transform: `translate(-50%, ${pull - 40}px)` }} aria-hidden="true">↻</div>}
    </>
  );
}
