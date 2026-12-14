import { toThumb } from './photo.js';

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
