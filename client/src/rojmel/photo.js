// shrink a picked photo on the phone before it is stored: longest side `max` px, JPEG, under `cap` characters
export async function shrink(file, max = 900, cap = 180000) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src);
  let q = 0.7, out = c.toDataURL('image/jpeg', q); while (out.length > cap && q > 0.2) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
  return out;
}
