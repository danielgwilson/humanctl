// A picture over a post's 4 MB, made to fit. A 3x phone capture is often 8 to 10 MB, and the easy retry
// after a refusal was to drop the picture. It is drawn again as a JPEG in the browser `humanctl shot` uses (on white,
// since a JPEG has no see-through parts): at its own size at quality 85, then 72, then at smaller widths, until it is
// under 4 MB. A page over 4 MB is not changed. With no browser on the machine, the line says how to shrink it.
// A JPEG holds one frame and no see-through parts, so the line also says when a moving picture goes as its first
// frame and when see-through parts go white.

import { ARTIFACT_MAX_BYTES, extOf } from '@humanctl/api';

import { launchBrowser } from './commands/shot.ts';
import type { Io } from './io.ts';

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };

/** The picture as sent, or the line that says why it could not be made to fit. */
export type Fitted =
  | { bytes: Buffer; width: number; height: number; quality: number; from: { width: number; height: number }; stilled: boolean; whitened: boolean }
  | { problem: string };

interface Drawn { b64: string; width: number; height: number; quality: number; w0: number; h0: number; clear: boolean }

/** Whether a GIF has two frames or more, read from its blocks (an image descriptor is one frame). */
function gifFrames(b: Buffer): number {
  if (b.length < 13 || b.toString('latin1', 0, 3) !== 'GIF') return 0;
  let i = 13 + (b[10]! & 0x80 ? 3 * 2 ** ((b[10]! & 7) + 1) : 0);
  const skipBlocks = (): void => { while (i < b.length && b[i] !== 0) i += b[i]! + 1; i += 1; };
  let frames = 0;
  while (i < b.length) {
    const t = b[i]!;
    if (t === 0x3b) break;
    if (t === 0x21) { i += 2; skipBlocks(); continue; }
    if (t !== 0x2c) break;
    frames += 1;
    if (frames > 1) return frames;
    const flags = b[i + 9] ?? 0;
    i += 10 + (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0) + 1;
    skipBlocks();
  }
  return frames;
}

/** A picture with more than one frame: a GIF of two or more, a PNG with an animation chunk, or an animated WebP. */
export function moves(b: Buffer, ext: string): boolean {
  if (ext === '.gif') return gifFrames(b) > 1;
  if (ext === '.png') {
    for (let i = 8; i + 8 <= b.length;) {
      const type = b.toString('latin1', i + 4, i + 8);
      if (type === 'acTL') return true;
      if (type === 'IDAT') return false;
      i += 12 + b.readUInt32BE(i);
    }
    return false;
  }
  if (ext === '.webp') return b.length > 20 && b.toString('latin1', 12, 16) === 'VP8X' && (b[20]! & 0x02) !== 0;
  return false;
}

// Runs in the page (the CLI is built without the DOM's types, as shot.ts reads the page with strings): the picture at
// its own size, then smaller, each at quality 85 and then 72, until one is under max.
const DRAW = `async ({ b64, mime, max }) => {
  const img = new Image();
  img.src = 'data:' + mime + ';base64,' + b64;
  await img.decode();
  const w0 = img.naturalWidth, h0 = img.naturalHeight;
  // See-through parts: any pixel short of opaque, read at no more than 16 million pixels.
  const k = Math.min(1, Math.sqrt(16e6 / (w0 * h0)));
  const t = document.createElement('canvas');
  t.width = Math.max(1, Math.round(w0 * k));
  t.height = Math.max(1, Math.round(h0 * k));
  const tg = t.getContext('2d');
  let clear = false;
  if (tg) {
    tg.drawImage(img, 0, 0, t.width, t.height);
    const px = tg.getImageData(0, 0, t.width, t.height).data;
    for (let i = 3; i < px.length; i += 4) if (px[i] < 255) { clear = true; break; }
  }
  for (const scale of [1, 0.8, 0.65, 0.5, 0.35, 0.25]) {
    for (const quality of [0.85, 0.72]) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w0 * scale));
      c.height = Math.max(1, Math.round(h0 * scale));
      const g = c.getContext('2d');
      if (!g) return null;
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise((done) => c.toBlob(done, 'image/jpeg', quality));
      if (!blob || blob.size > max) continue;
      const u8 = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
      return { b64: btoa(s), width: c.width, height: c.height, quality: Math.round(quality * 100), w0, h0, clear };
    }
  }
  return null;
}`;

/** Each picture drawn again small enough for a post, with one browser for all of them. */
export async function fitPictures(items: Array<{ file: string; bytes: Buffer }>, io: Io): Promise<Fitted[]> {
  if (!items.length) return [];
  let browser;
  try { browser = await launchBrowser(io); } catch (e) {
    const why = String((e as Error).message).split('\n')[0];
    return items.map((x) => ({ problem: `${x.file} is ${x.bytes.length} bytes, over a post's ${ARTIFACT_MAX_BYTES}, and no browser started to make it fit (${why}). Save it as a JPEG, or at half its width, and attach that` }));
  }
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><title>fit</title>');
    const out: Fitted[] = [];
    for (const x of items) {
      const ext = extOf(x.file);
      const mime = MIME[ext] ?? 'image/png';
      // A string is evaluated as an expression and not called, so the call is written into it, its argument as JSON.
      const call = `(${DRAW})(${JSON.stringify({ b64: x.bytes.toString('base64'), mime, max: ARTIFACT_MAX_BYTES })})`;
      const drawn = await page.evaluate(call).then((r) => r as Drawn | null, (e: unknown) => ({ error: String((e as Error).message).split('\n')[0] }));
      if (drawn && 'error' in drawn) out.push({ problem: `${x.file} is ${x.bytes.length} bytes, over a post's ${ARTIFACT_MAX_BYTES}, and it could not be read as a picture (${drawn.error})` });
      else if (!drawn) out.push({ problem: `${x.file} is ${x.bytes.length} bytes and stays over a post's ${ARTIFACT_MAX_BYTES} even as a small JPEG; crop it and attach that` });
      else out.push({ bytes: Buffer.from(drawn.b64, 'base64'), width: drawn.width, height: drawn.height, quality: drawn.quality, from: { width: drawn.w0, height: drawn.h0 }, stilled: moves(x.bytes, ext), whitened: drawn.clear });
    }
    return out;
  } finally {
    await browser.close();
  }
}
