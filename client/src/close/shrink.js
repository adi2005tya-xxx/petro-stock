// Shrinks a camera picture (a data URL) so it can be kept with the reading: longest side `max` px, JPEG, under `cap` characters (about 200 KB)
export async function shrinkJpeg(dataUrl, max = 1000, cap = 270000) {
  if (!dataUrl) return null;
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl; });
  const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  let q = 0.7, out = c.toDataURL('image/jpeg', q); while (out.length > cap && q > 0.25) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
  return out;
}
