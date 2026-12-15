import { addedCssFromPage } from '@humanctl/api';

// Serve each HTML card as a separate document. A srcdoc frame would inherit the page's CSP and lose inline styles.
// Loading the frame by src gives it its own policy (CARD_CSP).
//
// Recreate the board template's light and dark tokens, 17px/22px text defaults and any CSS added by the board's
// author. A transparent background and matching color scheme let the board show through in both themes.
//
// The sandbox runs no scripts and has an opaque origin. It cannot send sign-in cookies to load board files. After
// checking visibility, inline local pictures and fonts as data URLs. The CSP prevents remote loads.

// Light palette from the board engine's board.template.html.
const LIGHT = `--ground:#F1F1EF;--mat:#E3E3E0;--raise:#F8F8F6;--ink:#1B1C1F;--ink2:#4A4C52;--ink3:#6D6F76;--rule:#D5D5D1;--rule2:#B7B8B4;
--sel:#4D5580;--sel-t:#E1E3EE;--pos:#2E6A4E;--pos-t:#DBEAE1;--mid:#8A6420;--mid-t:#F0E5CE;--neg:#5C5E65;--neg-t:#E1E1DE;--avoid:#9A3B2E;--avoid-t:#F2DFDA;
--top:#1F5FA8;--top-t:#DCE8F6;--warn:#8C2B1E;--warn-t:#F5E0DB;--font:"Source Sans 3","Segoe UI","Helvetica Neue",Helvetica,sans-serif;
--f-t:-apple-system,"SF Pro Text","Inter","Inter Variable",system-ui,sans-serif;--f-d:-apple-system,"SF Pro Display","Inter","Inter Variable",system-ui,sans-serif;
--bg:#FFFFFF;--grouped:#F2F2F7;--field:#F2F2F7;--sheet:#FFFFFF;--disc:#FFFFFF;--label:#000000;--l2:rgba(60,60,67,.6);--l3:rgba(60,60,67,.3);--sep:rgba(60,60,67,.29);--fill:rgba(118,118,128,.12);
--tint:#007AFF;--red:#FF3B30;--green:#34C759;--orange:#FF9500;--love:#1A9CFF;--seg:#FFFFFF;--teal:#30B0C7;--s1:#30B0C7;--s2:#5856D6;--s3:#AF52DE;--s4:#007AFF;--s5:#A2845E;--s6:#32ADE6;`;
// Combine the engine's dark palette with the board's background colors so the card matches the page.
const DARK = `--sel:#A5ACDA;--sel-t:#262A3E;--pos:#7CC6A0;--pos-t:#15291E;--mid:#DDB062;--mid-t:#30260F;--neg:#A4A6AE;--neg-t:#26272B;--avoid:#EC9483;--avoid-t:#3A1F1A;
--top:#8FBEF0;--top-t:#15283D;--warn:#F3AFA3;--warn-t:#3B1E19;
--bg:#1C1C1E;--grouped:#2C2C2E;--field:#2C2C2E;--sheet:#2C2C2E;--disc:#3A3A3C;--label:#FFFFFF;--l2:rgba(235,235,245,.6);--l3:rgba(235,235,245,.3);--sep:rgba(84,84,88,.65);--fill:rgba(118,118,128,.24);
--tint:#0A84FF;--red:#FF453A;--green:#30D158;--orange:#FF9F0A;--love:#3DB0FF;--seg:#636366;--teal:#40C8E0;--s1:#40C8E0;--s2:#7D7AFF;--s3:#BF5AF2;--s4:#0A84FF;--s5:#AC8E68;--s6:#64D2FF;`;
// Apply the board's token mappings last so they take precedence.
const BOARD = '--raise:var(--field);--ink:var(--label);--ink2:var(--l2);--ink3:var(--l2);--mat:var(--grouped);--ground:var(--bg);--rule:var(--sep);--rule2:var(--l3);';

const BASE_CSS = [
  `:root{color-scheme:light;${LIGHT}${BOARD}}`,
  `@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){color-scheme:dark;${DARK}}}`,
  `:root[data-theme="dark"]{color-scheme:dark;${DARK}}`,
  // Give the board's text defaults low specificity so the card's own CSS wins.
  ':where(html){font:400 17px/22px var(--f-t);letter-spacing:-.43px;-webkit-font-smoothing:antialiased;color:var(--ink)}',
  ':where(html,body){margin:0;height:100%}',
  // Include padding in the card's width so it stays inside the frame.
  ':where(*,*::before,*::after){box-sizing:border-box}',
  // The card fills the frame and uses the inner box for container width units (cqw).
  ':where(.htm,.htm-in){width:100%;height:100%;overflow:hidden}:where(.htm-in){container-type:inline-size}',
].join('\n');

/** The CSS a board's agent added to its built page (addedCssFromPage), safe inside the document's <style>. */
export function boardCss(builtPage: string): string {
  return styleSafe(addedCssFromPage(builtPage));
}

/** CSS inside a <style> element: a "</style" in it cannot end the element. */
export const styleSafe = (css: string): string => css.replace(/<\/style/gi, '<\\/style');

/** A picture address the card names that is not a data: URL, a fragment or another site's. */
const local = (u: string): boolean => !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(u.trim()) && u.trim() !== '';

/** A board file's address as a data: URI, or null when the board has no such picture or font. */
export type Inline = (address: string) => string | null;

/**
 * Limit total inlined characters per document, including repeated references. The CSP blocks references that exceed
 * the budget and remain external.
 */
export const DOC_INLINE_MAX = 16 * 1024 * 1024;

/** An inliner that spends at most `max` characters of data: URIs on one document. */
export function budgeted(inline: Inline, max: number = DOC_INLINE_MAX): Inline {
  let left = max;
  return (address) => {
    const uri = inline(address);
    if (uri === null || uri.length > left) return null;
    left -= uri.length;
    return uri;
  };
}

/** A cache of base64 bodies by blob, held under `max` characters in all; the oldest go first. */
export class ByteCache {
  private readonly map = new Map<string, string>();
  private size = 0;
  private readonly max: number;
  constructor(max: number) { this.max = max; }
  get(key: string): string | undefined {
    const v = this.map.get(key);
    if (v !== undefined) { this.map.delete(key); this.map.set(key, v); }
    return v;
  }
  set(key: string, value: string): void {
    if (value.length > this.max) return;
    const was = this.map.get(key);
    if (was !== undefined) { this.size -= was.length; this.map.delete(key); }
    this.map.set(key, value);
    this.size += value.length;
    for (const [k, v] of this.map) {
      if (this.size <= this.max) break;
      this.map.delete(k);
      this.size -= v.length;
    }
  }
  get bytes(): number { return this.size; }
}

/** The picture and font types a card's document takes inline, by extension. */
export const INLINE_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
};

/**
 * Every local picture address in a card's HTML or the board's CSS, as a data: URI from the board's files: attributes
 * src, poster and srcset, and CSS url(). An address the board holds no file for stays as written; the card's CSP
 * loads none.
 */
export function inlinePictures(text: string, inline: Inline): string {
  const one = (u: string): string => (local(u) ? inline(u) ?? u : u);
  return text
    .replace(/url\(\s*(['"]?)([^'")]*)\1\s*\)/gi, (_m, q: string, u: string) => `url(${q}${one(u)}${q})`)
    .replace(/\b(src|poster)(\s*=\s*)(["'])([^"']*)\3/gi, (_m, a: string, eq: string, q: string, u: string) => `${a}${eq}${q}${one(u)}${q}`)
    .replace(/\bsrcset(\s*=\s*)(["'])([^"']*)\2/gi, (_m, eq: string, q: string, set: string) =>
      `srcset${eq}${q}${set.split(',').map((part) => { const [u = '', ...rest] = part.trim().split(/\s+/); return [one(u), ...rest].join(' '); }).join(', ')}${q}`);
}

/** Board CSS and fonts must travel with the card. Loading remote resources would disclose the viewer. */
export function cardDocument(o: { html: string; css: string; theme?: 'light' | 'dark' }): string {
  const { html, css } = o;
  return `<!doctype html><html${o.theme ? ` data-theme="${o.theme}"` : ''}><head><meta charset="utf-8">`
    + `<style>${BASE_CSS}</style>${css ? `<style>${css}</style>` : ''}</head>`
    + `<body><div class="htm"><div class="htm-in">${html}</div></div></body></html>`;
}

/**
 * Only this app can frame the card. The sandbox allows inline styles and embedded pictures and fonts. Scripts,
 * external connections, base URLs and form submissions are disabled.
 */
export const CARD_CSP = [
  'sandbox', "default-src 'none'", "style-src 'unsafe-inline'", 'img-src data:',
  'font-src data:', "base-uri 'none'", "connect-src 'none'", "form-action 'none'", "frame-ancestors 'self'",
].join('; ');
