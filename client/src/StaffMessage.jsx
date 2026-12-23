import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSettings } from './settings.js';
import Sheet from './touch/Sheet.jsx';
import './staffmessage.css';

// The staff message: a fixed-size box (56px high). The text is auto-fitted: it starts at 14px and shrinks in half-pixel steps to 11px, at most 2 lines
// (3 lines at 11px). If it still does not fit it is cut with "…" and the whole message opens in a small sheet on tap.
export default function StaffMessage({ value, preview = false }) {
  const cfg = useSettings(); const v = value || cfg.staff_message;
  const text = ((v && v.text && v.text[v.language]) || '').trim(), lang = v ? v.language : 'en';
  const box = useRef(null), probe = useRef(null);
  const [size, setSize] = useState(14); const [cut, setCut] = useState(false); const [open, setOpen] = useState(false);
  const fit = useCallback(() => {
    const b = box.current, p = probe.current; if (!b || !p || !b.clientWidth) return;
    const room = b.clientHeight - 8; let s = 14, ok = false;
    for (; s >= 11; s -= 0.5) {
      p.style.fontSize = s + 'px';
      const lines = Math.round(p.getBoundingClientRect().height / (s * 1.3));
      if (lines <= (s > 11 ? 2 : 3) && p.getBoundingClientRect().height <= room) { ok = true; break; }
    }
    setSize(ok ? s : 11); setCut(!ok);
  }, []);
  useLayoutEffect(() => { fit(); }, [fit, text, lang]);
  useEffect(() => {
    let alive = true;
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => alive && fit());           // measure again once the Devanagari font is in
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null; if (ro && box.current) ro.observe(box.current);
    window.addEventListener('resize', fit);
    return () => { alive = false; if (ro) ro.disconnect(); window.removeEventListener('resize', fit); };
  }, [fit]);
  useEffect(() => { if (preview || !text) return undefined; document.body.classList.add('staffmsg-on'); return () => document.body.classList.remove('staffmsg-on'); }, [preview, text]);
  if (!text || (!preview && (!v || v.enabled === false))) return null;
  const font = lang === 'en' ? undefined : '"Noto Sans Devanagari","Noto Sans",system-ui,sans-serif';
  const inner = <span className={'smtext' + (cut ? ' cut' : '')} style={{ fontSize: size + 'px', fontFamily: font }} lang={lang}>{text}</span>;
  return (
    <>
      <div ref={box} className={'staffmsg' + (preview ? ' preview' : '')} data-testid="staff-message" role={cut ? 'button' : 'note'} tabIndex={cut ? 0 : undefined} onClick={cut ? () => setOpen(true) : undefined} onKeyDown={cut ? (e) => { if (e.key === 'Enter' || e.key === ' ') setOpen(true); } : undefined}>
        {inner}
        <span ref={probe} className="smprobe" aria-hidden="true" lang={lang} style={{ fontFamily: font }}>{text}</span>
      </div>
      {open && <Sheet title="" onClose={() => setOpen(false)}><p className="smfull" lang={lang} style={{ fontFamily: font }}>{text}</p></Sheet>}
    </>
  );
}
