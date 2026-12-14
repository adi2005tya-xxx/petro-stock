// Centre-crop an image file to a small square JPEG (data URL) so it stays tiny to store and send.
export async function toThumb(file, size = 128) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(bmp.width, bmp.height), sx = (bmp.width - s) / 2, sy = (bmp.height - s) / 2;
  const c = document.createElement('canvas'); c.width = c.height = size;
  c.getContext('2d').drawImage(bmp, sx, sy, s, s, 0, 0, size, size);
  return c.toDataURL('image/jpeg', 0.72);
}
