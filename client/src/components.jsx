import { toThumb } from './photo.js';

const PATHS = {
  plus: <path d="M12 5v14M5 12h14" />,
  camera: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" /><path d="M16 4.7a3.5 3.5 0 010 6.6M18 14.8c2 .6 3.4 2.3 3.8 5.2" /></>,
  send: <path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />,
  logout: <path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9" />,
  pump: <><path d="M4 21V5a2 2 0 012-2h6a2 2 0 012 2v16M3 21h12M7 8h4" /><path d="M14 9h2a2 2 0 012 2v6a1.5 1.5 0 003 0V9l-3-3" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c.8-4 4-6 8-6s7.2 2 8 6" /></>,
  wallet: <><path d="M3 7h16a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z" /><path d="M3 7l12-3v3M17 14h2" /></>,
  fuel: <><path d="M5 20V6a2 2 0 012-2h6a2 2 0 012 2v14M4 20h12M8 9h4" /><path d="M16 9l3 3v5a1.5 1.5 0 003 0v-6l-3-3" /></>,
};
export function Icon({ name, size = 24 }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name]}</svg>;
}

const COLORS = ['#16a34a', '#2563eb', '#d97706', '#9333ea', '#dc2626', '#0891b2', '#be185d'];

// Round photo of the customer, or a coloured circle with their first letter when there is no photo yet.
export function Avatar({ c, size = 56 }) {
  const style = { width: size, height: size, borderRadius: '50%', flex: 'none' };
  if (c.photo) return <img src={c.photo} alt={c.name} style={{ ...style, objectFit: 'cover' }} />;
  return <span style={{ ...style, background: COLORS[(c.name.charCodeAt(0) || 0) % COLORS.length], color: '#fff', display: 'inline-flex',
    alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: size * 0.45 }}>{c.name.trim()[0]?.toUpperCase() || '?'}</span>;
}

// "Take / choose photo" button: opens the camera (or gallery) and returns a small data URL.
export function PhotoButton({ onPick, children, className = '' }) {
  return (
    <label className={'photobtn ' + className}>
      {children}
      <input type="file" accept="image/*" hidden onChange={async (e) => {
        const f = e.target.files[0]; e.target.value = '';
        if (f) { try { onPick(await toThumb(f)); } catch { alert('Could not read that photo'); } }
      }} />
    </label>
  );
}
