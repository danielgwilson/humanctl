// A name's color, the same on every screen and in the CLI's JSON (boards queue's stints carry it as today's did,
// lib/hub-taste-run.ts runHue). Plain TS that imports nothing, so the CLI reads it through @humanctl/board/hue under
// node's module rules; its hues are a subset of lib/post-types.ts Hue.

export const TILE_HUES = ['blue', 'indigo', 'purple', 'pink', 'orange', 'teal', 'brown'] as const;

/** One color per name, the same on every screen: an FNV-1a hash of the name picks a hue (lib/hub-tiles-page.ts:40-45). */
export function hueOf(name: string): (typeof TILE_HUES)[number] | 'gray' {
  const s = name.toLowerCase().trim();
  if (!s || s === 'fleet' || s === 'unknown') return 'gray';
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return TILE_HUES[(h >>> 0) % TILE_HUES.length] ?? 'gray';
}
