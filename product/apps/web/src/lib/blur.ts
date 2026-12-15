import { storageKey } from '@humanctl/board/storage';
// Show a 16 px preview behind each image while it loads again. Keep up to 48 previews in localStorage
// under hub:lq:v1. Disable preview reads and writes while Hidden is on. Changes to hidden items clear
// the previews along with the cached feed (lib/feed-copy.ts).
import { blurCopy, setPictureBlur } from '@humanctl/ui/blocks/picture-blur';

import { hiddenOn } from './hidden';

const KEY = storageKey('hub:lq:v1');
const MAX = 48;

let map: Record<string, string> | null = null;

function load(): Record<string, string> {
  if (map) return map;
  try {
    const m = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    map = m && typeof m === 'object' && !Array.isArray(m) ? (m as Record<string, string>) : {};
  } catch {
    map = {};
  }
  return map;
}

/** Clear previews when the hidden items change. */
export function dropBlurs(): void {
  map = {};
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Storage is off: there are no copies.
  }
}

/** Hands the registry's pictures this store, once. */
export function startBlurs(): void {
  setPictureBlur({
    get: (url) => (hiddenOn() ? null : load()[url] ?? null),
    learn: (url, img) => {
      const m = load();
      if (hiddenOn() || m[url]) return;
      const copy = blurCopy(img);
      if (!copy) return;
      // The newest 48 stay.
      map = Object.fromEntries([...Object.entries(m), [url, copy]].slice(-MAX));
      try {
        localStorage.setItem(KEY, JSON.stringify(map));
      } catch {
        // Storage is full or off: the copy lasts for this load.
      }
    },
  });
}
