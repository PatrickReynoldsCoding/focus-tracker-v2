// Pictures put on a notebook page are shrunk in the browser before they are kept (D79, step 4):
// the long side at most 1600 px, WebP at quality 0.8 (JPEG where the browser cannot write WebP),
// and its data: address never more than 400 KB (the server's limit for one photo): lower quality
// first, then smaller, until it fits.
import { IMG_CHARS, shrinkTries } from './layer-model';

async function decode(file: Blob): Promise<{ img: CanvasImageSource; w: number; h: number; done: () => void }> {
  if ('createImageBitmap' in window) {
    try {
      const b = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { img: b, w: b.width, h: b.height, done: () => b.close() };
    } catch {
      /* fall back to an <img> */
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await img.decode();
  return { img, w: img.naturalWidth, h: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
}

/** The picture as a small data: address, or null when it cannot be read. */
export async function shrinkImage(file: Blob): Promise<string | null> {
  let pic;
  try {
    pic = await decode(file);
  } catch {
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    let last = '';
    for (const t of shrinkTries(pic.w, pic.h)) {
      canvas.width = t.w;
      canvas.height = t.h;
      const g = canvas.getContext('2d');
      if (!g) return null;
      g.fillStyle = 'white'; // a transparent picture lands on white, as a print would
      g.fillRect(0, 0, t.w, t.h);
      g.drawImage(pic.img, 0, 0, t.w, t.h);
      let url = canvas.toDataURL('image/webp', t.q);
      if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', t.q);
      last = url;
      if (url.length <= IMG_CHARS) return url;
    }
    return last.length <= IMG_CHARS ? last : null;
  } finally {
    pic.done();
  }
}
