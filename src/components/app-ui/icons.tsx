/*
 * The app's glyphs as one inline SVG sprite. Render <IconSprite /> once per page (the site layout does)
 * and draw a glyph with <G name="..." />.
 */

const GLYPHS = {
  bubble: '<path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" d="M12 4.4c-4.8 0-8.6 3.2-8.6 7.2 0 2.3 1.3 4.4 3.4 5.7-.1 1.1-.7 2.1-1.5 3 1.8-.1 3.4-.7 4.7-1.7.6.1 1.3.2 2 .2 4.8 0 8.6-3.2 8.6-7.2S16.8 4.4 12 4.4Z"/>',
  smile: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19.6 11.2a8.4 8.4 0 1 1-6.8-6.8"/><path d="M8.6 14.2c.8 1.3 2 2 3.4 2s2.6-.7 3.4-2M9.2 9.8h.01M14.8 9.8h.01M18.6 3.2v5M16.1 5.7h5"/></g>',
  bookmark: '<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M7.2 4h9.6a1.6 1.6 0 0 1 1.6 1.6V20L12 15.8 5.6 20V5.6A1.6 1.6 0 0 1 7.2 4Z"/>',
  more: '<path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" d="M5.4 12h.01M12 12h.01M18.6 12h.01"/>',
  moreRing: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.7"/><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M7.9 12h.01M12 12h.01M16.1 12h.01"/>',
  laptop: '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="5.6" width="14" height="9.6" rx="1.8"/><path d="M2.8 18.4h18.4"/></g>',
  cloud: '<path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M7.4 18.4a4.2 4.2 0 0 1-.5-8.4 5.4 5.4 0 0 1 10.4 1.2 3.7 3.7 0 0 1-.5 7.2Z"/>',
  eyeOff: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.6 5.7A9.6 9.6 0 0 1 12 5.4c6.3 0 9.8 6.6 9.8 6.6a17 17 0 0 1-2.6 3.4M6.3 7.3A16.6 16.6 0 0 0 2.2 12s3.5 6.6 9.8 6.6c1.9 0 3.5-.6 4.9-1.4"/><path d="M9.9 9.9a3.1 3.1 0 0 0 4.3 4.3"/><path d="M4 3.6l16 16.8"/></g>',
  gear: '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M10.21 5.34L10.55 2.81L13.45 2.81L13.79 5.34A6.9 6.9 0 0 1 15.45 6.02L17.47 4.48L19.52 6.53L17.98 8.55A6.9 6.9 0 0 1 18.66 10.21L21.19 10.55L21.19 13.45L18.66 13.79A6.9 6.9 0 0 1 17.98 15.45L19.52 17.47L17.47 19.52L15.45 17.98A6.9 6.9 0 0 1 13.79 18.66L13.45 21.19L10.55 21.19L10.21 18.66A6.9 6.9 0 0 1 8.55 17.98L6.53 19.52L4.48 17.47L6.02 15.45A6.9 6.9 0 0 1 5.34 13.79L2.81 13.45L2.81 10.55L5.34 10.21A6.9 6.9 0 0 1 6.02 8.55L4.48 6.53L6.53 4.48L8.55 6.02A6.9 6.9 0 0 1 10.21 5.34Z"/><circle cx="12" cy="12" r="2.9"/></g>',
  search: '<g fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="10.6" cy="10.6" r="6.4"/><path d="M15.4 15.4l4.8 4.8"/></g>',
  mic: '<g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="9" y="3.4" width="6" height="11" rx="3"/><path d="M5.6 11.4a6.4 6.4 0 0 0 12.8 0M12 17.8v2.8"/></g>',
  info: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8.6"/><path d="M12 11.2v5M12 7.8v.1"/></g>',
  chevLeft: '<path fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" d="M15 5l-7 7 7 7"/>',
  chev: '<path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M9 5.4l6.6 6.6L9 18.6"/>',
  rewind: '<path fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" d="M8.8 4.8L4.2 9.4 8.8 14M4.6 9.4h10a4.9 4.9 0 0 1 0 9.8H9.4"/>',
  skip: '<path fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" d="M15.2 4.8l4.6 4.6-4.6 4.6M19.4 9.4h-10a4.9 4.9 0 0 0 0 9.8h5.2"/>',
  yes: '<path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M4.8 12.9l4.8 4.7L19.2 6.9"/>',
  no: '<path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" d="M6.2 6.2l11.6 11.6M17.8 6.2L6.2 17.8"/>',
  mixed: '<path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" d="M5.2 12h13.6"/>',
  love: '<path fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="M12 20.4s-7.6-4.7-7.6-10.2A4.3 4.3 0 0 1 8.7 5.9c1.4 0 2.6.7 3.3 1.8.7-1.1 1.9-1.8 3.3-1.8a4.3 4.3 0 0 1 4.3 4.3c0 5.5-7.6 10.2-7.6 10.2z"/>',
  star: '<path fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" d="M12 3.4l2.6 5.5 6 .8-4.4 4.2 1.1 6L12 17l-5.3 2.9 1.1-6-4.4-4.2 6-.8z"/>',
  check: '<path fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" d="M5.2 12.6l4.3 4.3 9.3-9.8"/>',
  play: '<path fill="currentColor" d="M8 5.3v13.4a.9.9 0 0 0 1.4.8l10.5-6.7a.9.9 0 0 0 0-1.6L9.4 4.5a.9.9 0 0 0-1.4.8Z"/>',
  lock: '<path fill="currentColor" d="M7.2 10V8a4.8 4.8 0 0 1 9.6 0v2h.4a2.6 2.6 0 0 1 2.6 2.6v6.2a2.6 2.6 0 0 1-2.6 2.6H6.8a2.6 2.6 0 0 1-2.6-2.6v-6.2A2.6 2.6 0 0 1 6.8 10zm2 0h5.6V8a2.8 2.8 0 0 0-5.6 0z"/>',
  up: '<path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M12 19.5V5M5.8 11.2L12 5l6.2 6.2"/>',
  down: '<path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M12 4.5V19M5.8 12.8L12 19l6.2-6.2"/>',
  left: '<path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M19.5 12H5M11.2 5.8L5 12l6.2 6.2"/>',
  right: '<path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M4.5 12H19M12.8 5.8L19 12l-6.2 6.2"/>',
  server: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4.5" width="16" height="6.4" rx="2"/><rect x="4" y="13.1" width="16" height="6.4" rx="2"/><path d="M7.6 7.7h.01M7.6 16.3h.01"/></g>',
  term: '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5.6 7.4l4.4 4.2-4.4 4.2M11.8 17h6.6"/></g>',
  phone: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="6.6" y="2.8" width="10.8" height="18.4" rx="2.8"/><path d="M10.6 18.2h2.8"/></g>',
  copy: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="8.4" y="8.4" width="11.2" height="11.2" rx="2.4"/><path d="M15.6 5.6V5.2a1.6 1.6 0 0 0-1.6-1.6H5.2a1.6 1.6 0 0 0-1.6 1.6V14a1.6 1.6 0 0 0 1.6 1.6h.4"/></g>',
  github: '<path fill="currentColor" d="M12 2.2a9.8 9.8 0 0 0-3.1 19.1c.5.1.7-.2.7-.5v-1.7c-2.7.6-3.3-1.3-3.3-1.3-.4-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.2-.2-4.5-1.1-4.5-4.9 0-1.1.4-2 1-2.7-.1-.2-.4-1.2.1-2.6 0 0 .8-.3 2.7 1a9.4 9.4 0 0 1 4.9 0c1.9-1.3 2.7-1 2.7-1 .5 1.4.2 2.4.1 2.6.6.7 1 1.6 1 2.7 0 3.8-2.3 4.7-4.5 4.9.4.3.7.9.7 1.9v2.8c0 .3.2.6.7.5A9.8 9.8 0 0 0 12 2.2Z"/>',
  arrowUpRight: '<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M7.5 16.5l9-9M9 7.5h7.5V15"/>',
  tabFeed: '<path fill="currentColor" fill-rule="evenodd" d="M7.7 3h10.6A3.7 3.7 0 0 1 22 6.7v12.6a3.7 3.7 0 0 1-3.7 3.7H7.7A3.7 3.7 0 0 1 4 19.3V6.7A3.7 3.7 0 0 1 7.7 3ZM8.2 6.8A1.2 1.2 0 0 0 7 8v3.8A1.2 1.2 0 0 0 8.2 13h9.6a1.2 1.2 0 0 0 1.2-1.2V8a1.2 1.2 0 0 0-1.2-1.2ZM7.9 15.3a.9.9 0 0 0 0 1.8h10.2a.9.9 0 0 0 0-1.8ZM7.9 18.4a.9.9 0 0 0 0 1.8h6.6a.9.9 0 0 0 0-1.8Z"/>',
  tabTaste: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.9" y="9.9" width="18.2" height="12.2" rx="3"/><path d="M6.6 6.4h12.8M9.4 3h7.2"/></g>',
  sbIcons: '<g fill="currentColor"><rect x="0" y="9" width="3.2" height="4.5" rx="1"/><rect x="5" y="6.6" width="3.2" height="6.9" rx="1"/><rect x="10" y="4" width="3.2" height="9.5" rx="1"/><rect x="15" y="1.2" width="3.2" height="12.3" rx="1"/><path d="M31 3.2c2.5 0 4.7 1 6.4 2.6l1.2-1.3A10.6 10.6 0 0 0 31 1.4a10.6 10.6 0 0 0-7.6 3.1l1.2 1.3A8.9 8.9 0 0 1 31 3.2Zm0 3.6c1.5 0 2.8.6 3.9 1.5l1.2-1.3A7.2 7.2 0 0 0 31 5a7.2 7.2 0 0 0-5.1 2l1.2 1.3A5.6 5.6 0 0 1 31 6.8Zm0 3.5c.6 0 1.1.2 1.5.6L31 12.6l-1.5-1.7c.4-.4.9-.6 1.5-.6Z"/><rect x="45.5" y="1.5" width="24" height="11.5" rx="3.6" fill="none" stroke="currentColor" stroke-opacity=".4"/><rect x="47.5" y="3.5" width="18.5" height="7.5" rx="2"/><path d="M71.2 5.4v3.8c.8-.3 1.3-1 1.3-1.9s-.5-1.6-1.3-1.9Z" fill-opacity=".45"/></g>',
} as const;

export type GlyphName = keyof typeof GLYPHS;

const VIEWBOX: Partial<Record<GlyphName, string>> = { sbIcons: "0 0 74 14", tabFeed: "0 0 26 26", tabTaste: "0 0 26 26" };

export function IconSprite() {
  const symbols = (Object.keys(GLYPHS) as GlyphName[])
    .map((name) => `<symbol id="g-${name}" viewBox="${VIEWBOX[name] ?? "0 0 24 24"}">${GLYPHS[name]}</symbol>`)
    .join("");
  return (
    <svg
      width="0"
      height="0"
      style={{ position: "absolute" }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: `<defs>${symbols}</defs>` }}
    />
  );
}

export function G({ name, className }: { name: GlyphName; className?: string }) {
  return (
    <svg className={className} aria-hidden="true" focusable="false">
      <use href={`#g-${name}`} />
    </svg>
  );
}
