// Each page carries a Bloom filter over hidden posts in a humanctl-hidden
// meta tag. A cached post may have been hidden from a second device.
// The page tests each copied post against this filter and drops what matches, so a hidden post is never drawn
// from the copy. A Bloom filter has no misses: a key that was added always tests true. It can say true for a key
// that was not added (about 1 in 2000 here), which only keeps a visible post out of the first paint until the
// fresh feed lands. The filter is bits and says nothing readable about what is hidden. Its size follows the number
// of hidden posts (16 bits per key, 256 bits at least).

export const HIDDEN_META = 'humanctl-hidden';
/** The signed-in owner's id, put in the page beside the filter: a device's copy of boards belongs to one person. */
export const PERSON_META = 'humanctl-person';

/** FNV-1a over the key's UTF-16 units, from two starting values; four probes by double hashing. */
function bits(key: string, m: number): number[] {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < key.length; i += 1) {
    const c = key.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 13;
  }
  a >>>= 0;
  b = (b >>> 0) | 1;
  const out: number[] = [];
  for (let i = 0; i < 4; i += 1) out.push(((a + Math.imul(i, b)) >>> 0) % m);
  return out;
}

/** "<bits>.<hex>" for a list of keys; "0." when nothing is hidden. */
export function hiddenFilterMake(keys: string[]): string {
  if (!keys.length) return '0.';
  let m = 256;
  while (m < keys.length * 16 && m < 1048576) m *= 2;
  const nib = new Uint8Array(m / 4);
  for (const k of keys) for (const bit of bits(String(k), m)) nib[bit >> 2] = (nib[bit >> 2] ?? 0) | (1 << (bit & 3));
  let hex = '';
  for (const n of nib) hex += n.toString(16);
  return `${m}.${hex}`;
}

/** True when the key may be hidden. A filter that is missing or malformed says true for everything. */
export function hiddenFilterHas(filter: unknown, key: string): boolean {
  const s = typeof filter === 'string' ? filter : '';
  const dot = s.indexOf('.');
  const m = dot > 0 ? Number(s.slice(0, dot)) : NaN;
  const hex = s.slice(dot + 1);
  if (dot > 0 && m === 0 && hex === '') return false;
  if (!Number.isInteger(m) || m < 256 || hex.length !== m / 4 || /[^0-9a-f]/.test(hex)) return true;
  for (const bit of bits(String(key), m)) if (!(parseInt(hex[bit >> 2] ?? '0', 16) & (1 << (bit & 3)))) return false;
  return true;
}
