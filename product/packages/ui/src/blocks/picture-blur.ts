// The page caches 16 px wide previews of the last 48 images, excluding hidden posts (apps/web lib/blur.ts).
// Show the preview behind the full image as it loads. With no cached preview, fade in the image.

export interface BlurStore {
  /** The copy for a picture, or null. */
  get: (url: string) => string | null;
  /** A picture has loaded: the store may keep its copy. */
  learn: (url: string, img: HTMLImageElement) => void;
}

let store: BlurStore | null = null;

export function setPictureBlur(s: BlurStore | null): void {
  store = s;
}

export const pictureBlur = (): BlurStore | null => store;

/** A 16 px wide copy of a loaded picture as a small JPEG (lqLearn, lib/hub-load-page.ts:122-131), or null. */
export function blurCopy(img: HTMLImageElement): string | null {
  if (!img.naturalWidth) return null;
  try {
    const w = 16;
    const h = Math.max(4, Math.min(36, Math.round((16 * img.naturalHeight) / img.naturalWidth)));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')?.drawImage(img, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.6);
  } catch {
    // A picture the canvas may not read (another origin): no copy.
    return null;
  }
}
