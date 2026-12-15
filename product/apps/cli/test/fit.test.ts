// Which pictures move (fit.ts): a JPEG holds one frame, so the fit line says when one stops moving.

import { PNG as Png } from 'pngjs';
import { describe, expect, it } from 'vitest';

import { moves } from '../src/fit.ts';

/** A GIF of `frames` 1 x 1 frames, each behind a graphic control block, with a comment block between. */
function gif(frames: number): Buffer {
  const frame = [0x21, 0xf9, 4, 0, 10, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x4c, 0x01, 0];
  const comment = [0x21, 0xfe, 3, 0x61, 0x62, 0x63, 0];
  const body = Array.from({ length: frames }, () => [...frame, ...comment]).flat();
  return Buffer.from([...Buffer.from('GIF89a'), 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255, ...body, 0x3b]);
}

/** A PNG with an animation chunk (acTL) put before its picture data, as an animated PNG has. */
function apng(): Buffer {
  const png = Png.sync.write(new Png({ width: 1, height: 1 }));
  const at = 8 + 12 + png.readUInt32BE(8);
  const acTL = Buffer.alloc(20);
  acTL.writeUInt32BE(8, 0); acTL.write('acTL', 4, 'latin1'); acTL.writeUInt32BE(2, 8); acTL.writeUInt32BE(0, 12);
  return Buffer.concat([png.subarray(0, at), acTL, png.subarray(at)]);
}

/** A WebP header with the VP8X flags byte: 0x02 says it is animated. */
function webp(flags: number): Buffer {
  const b = Buffer.alloc(30);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(22, 4); b.write('WEBP', 8, 'latin1'); b.write('VP8X', 12, 'latin1'); b.writeUInt32LE(10, 16); b[20] = flags;
  return b;
}

describe('moves', () => {
  it('reads a GIF of two frames as moving, one frame as still', () => {
    expect([moves(gif(1), '.gif'), moves(gif(2), '.gif'), moves(gif(5), '.gif')]).toEqual([false, true, true]);
  });

  it('reads an animated PNG and WebP as moving, and the plain ones as still', () => {
    expect([moves(apng(), '.png'), moves(Png.sync.write(new Png({ width: 1, height: 1 })), '.png')]).toEqual([true, false]);
    expect([moves(webp(0x02), '.webp'), moves(webp(0x10), '.webp')]).toEqual([true, false]);
  });

  it('reads a broken or cut file as still', () => {
    expect([moves(Buffer.from('GIF8'), '.gif'), moves(gif(2).subarray(0, 30), '.gif'), moves(Buffer.alloc(0), '.png'), moves(gif(2), '.jpg')]).toEqual([false, false, false, false]);
  });
});
