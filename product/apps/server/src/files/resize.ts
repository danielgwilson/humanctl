// Resized WebP copies of a board's pictures, for the grid and the board on a weak signal. A copy is keyed by the
// original's sha256 and the width, kept in image-cache/ in the data folder, and written through a temp file and a
// rename so a half-written copy is never served. The cache holds nothing the originals do not: delete the folder at
// any time and the next request makes the copy again. The originals in the blob store are never touched.

import fs from 'node:fs';
import path from 'node:path';

import sharp from 'sharp';

export const CACHE_DIR = 'image-cache';
export const WIDTHS = [480, 960, 1440] as const;
/** Only these are decoded and resized; a gif may be animated and an svg is already small and sharp at any size. */
const RASTER = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif']);

/** The allowed width nearest to what was asked for; null when the value is not a positive number. */
export function snapWidth(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return WIDTHS.reduce((best, w) => (Math.abs(w - n) < Math.abs(best - n) ? w : best));
}

export const resizable = (name: string): boolean => RASTER.has(path.extname(name).toLowerCase());

/**
 * The path of the WebP copy of the blob at `original`, made now if the cache lacks it. Returns null when the copy
 * cannot be made (broken or unsupported image, disk error) or is not smaller than the original; the caller then
 * serves the original.
 */
export async function resizedCopy(dataDir: string, sha256: string, original: string, width: number): Promise<string | null> {
  const dir = path.join(dataDir, CACHE_DIR);
  const out = path.join(dir, `${sha256}-${width}.webp`);
  try {
    if (fs.existsSync(out)) return out;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = path.join(dir, `.${sha256}-${width}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`);
    try {
      await sharp(original, { limitInputPixels: 100_000_000 }).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 78 }).toFile(tmp);
      if (fs.statSync(tmp).size >= fs.statSync(original).size) { fs.rmSync(tmp, { force: true }); return null; }
      fs.renameSync(tmp, out);
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      throw e;
    }
    return out;
  } catch {
    return null;
  }
}
