// Shrinks a picture chosen by the user so it can be stored inside the business profile.
// Firestore keeps each record under 1 MB, so logo and banner are kept small (about 150 KB each at most).
const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp'];
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // refuse very large originals before decoding
export const MAX_STORED_BYTES = 150 * 1024;      // what is kept in the database

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This picture could not be read. Try a different file.')); };
    img.src = url;
  });
}

function drawScaled(img, maxW, maxH, scale, whiteBackground) {
  const ratio = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight) * scale;
  const w = Math.max(1, Math.round(img.naturalWidth * ratio));
  const h = Math.max(1, Math.round(img.naturalHeight * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (whiteBackground) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

/**
 * Returns { dataUrl, width, height, bytes } for a picture that fits inside maxWidth x maxHeight
 * and is at most MAX_STORED_BYTES. PNG keeps transparency; everything else is stored as JPEG.
 */
export async function shrinkImage(file, { maxWidth, maxHeight }) {
  if (!ACCEPTED.includes(file.type)) throw new Error('Please choose a PNG, JPEG or WebP picture.');
  if (file.size > MAX_UPLOAD_BYTES) throw new Error('That picture is larger than 8 MB. Choose a smaller one.');
  const img = await loadImage(file);
  const keepPng = file.type === 'image/png';

  let scale = 1;
  for (let attempt = 0; attempt < 8; attempt++) {
    const canvas = drawScaled(img, maxWidth, maxHeight, scale, !keepPng);
    const candidates = keepPng ? [['image/png', undefined]] : [];
    for (const q of [0.9, 0.8, 0.7, 0.6]) candidates.push(['image/jpeg', q]);
    for (const [type, quality] of candidates) {
      const dataUrl = canvas.toDataURL(type, quality);
      const bytes = Math.round((dataUrl.length - dataUrl.indexOf(',') - 1) * 0.75);
      if (bytes <= MAX_STORED_BYTES) return { dataUrl, width: canvas.width, height: canvas.height, bytes };
    }
    scale *= 0.75; // still too big: make it smaller and try again
  }
  throw new Error('This picture is too detailed to store. Try a simpler or smaller picture.');
}
