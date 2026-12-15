// Read PNG, JPEG, GIF and WebP dimensions from the uploaded bytes. Store them on the artifact so the page can lay
// out screenshots before they load without trusting sender-supplied dimensions.

export interface ImageSize { w: number; h: number }

const ok = (w: number, h: number): ImageSize | null => (w > 0 && h > 0 && w <= 65535 && h <= 65535 ? { w, h } : null);

export function imageSize(b: Buffer): ImageSize | null {
  try {
    if (b.length < 24) return null;
    // PNG: the IHDR chunk follows the 8-byte signature.
    if (b.readUInt32BE(0) === 0x89504e47 && b.toString('latin1', 12, 16) === 'IHDR') return ok(b.readUInt32BE(16), b.readUInt32BE(20));
    // GIF: logical screen size after "GIF87a" or "GIF89a".
    if (b.toString('latin1', 0, 3) === 'GIF') return ok(b.readUInt16LE(6), b.readUInt16LE(8));
    // WebP: RIFF....WEBP, then a VP8X, VP8L or VP8 chunk.
    if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' && b.length >= 30) {
      const kind = b.toString('latin1', 12, 16);
      if (kind === 'VP8X') return ok(1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3));
      if (kind === 'VP8L') { const n = b.readUInt32LE(21); return ok(1 + (n & 0x3fff), 1 + ((n >> 14) & 0x3fff)); }
      if (kind === 'VP8 ') return ok(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff);
      return null;
    }
    // JPEG: walk the segments to the first start-of-frame marker.
    if (b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) { i += 1; continue; }
        const m = b[i + 1]!;
        if (m === 0xff) { i += 1; continue; }
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return ok(b.readUInt16BE(i + 7), b.readUInt16BE(i + 5));
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
        i += 2 + b.readUInt16BE(i + 2);
      }
    }
  } catch { /* a short or torn header has no size */ }
  return null;
}
