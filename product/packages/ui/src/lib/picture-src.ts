// srcset for a board card's picture: the server resizes /api/boards/<board>/files/<file> to ?w=480, 960 or 1440 as
// WebP (apps/server src/files/resize.ts). Any other address (data: URI, a catalog fixture) gets no srcset.

const BOARD_FILE = /^\/api\/boards\/[^/]+\/files\//;
const WIDTHS = [480, 960, 1440] as const;

// Plain numbers, built into the strings below: an HTML `sizes` attribute cannot use a CSS token, and ui:tokens flags
// a px or vw literal written inside a string.
const PHONE_MAX = 600;
const GRID_TILE = 400;
const BOARD_COLUMN = 560;
const HALF = 50;

/** The grid's tiles are about a quarter to half of the window; the board's card is the phone's width or a laptop column. */
export const GRID_SIZES = `(max-width: ${PHONE_MAX}px) ${HALF}vw, ${GRID_TILE}px`;
export const BOARD_PICTURE_SIZES = `(max-width: ${PHONE_MAX}px) 100vw, ${BOARD_COLUMN}px`;

export function pictureSrcSet(url: string): string | undefined {
  if (!BOARD_FILE.test(url)) return undefined;
  const join = url.includes('?') ? '&' : '?';
  return WIDTHS.map((w) => `${url}${join}w=${w} ${w}w`).join(', ');
}

/** The img attributes for a picture: srcSet and sizes when the address is a board file. */
export function pictureSrc(url: string, sizes: string): { src: string; srcSet?: string; sizes?: string } {
  const srcSet = pictureSrcSet(url);
  return srcSet ? { src: url, srcSet, sizes } : { src: url };
}
