// A terminated page cannot report its own failure. The next load checks the record left by life-core.ts
// in sessionStorage and its localStorage mirror. A visible page with no pagehide event triggers
// page_died with the last recorded actions.
//
// After two consecutive stops within 20 seconds of starting, the device switches to the light page.
// It shows the newest 30 posts without animations or blur until the user chooses
// the full page or the build changes.
//
// The page also reports page_ready after the first feed paint and api_failed for failed requests.

import { capture } from './analytics';

import { bootLife, type Life } from './life-core';

export { LIFE_KEY, LIGHT_KEY, lifeLight, lifeLine, lifeRead } from './life-core';
/** The light page draws this many posts. */
export const LIGHT_ROWS = 30;

let life: Life | null = null;

/** The app's start (main.tsx): the record the head script began, or one started here (the dev server's first load). */
export function startLife(build: string): void {
  life = window.__hubLife ?? bootLife(build);
  sendWaiting();
}

/** Sends the events the record queued before analytics was up (page_died, light_mode_entered), at once. */
export function sendWaiting(): void {
  for (const [name, props] of life?.waiting.splice(0) ?? []) capture(name, props);
}

export const crumb = (name: string, detail?: string | number): void => life?.crumb(name, detail);
export const isLight = (): boolean => Boolean(life?.light);
/** Load the full page: forget the light page for this device and reload. */
export const leaveLight = (): void => life?.full();

const t0 = typeof performance === 'undefined' ? 0 : performance.now();
const ms = (): number => Math.round(performance.now() - t0);
let msState = 0;
let ready = false;

/** A read of the feed landed: the first one is `state`, later ones `poll`. */
export function feedRead(rows: number): void {
  if (!msState) { msState = ms(); crumb('state', rows); } else crumb('poll');
}

/** Wait two frames after rendering the feed, then report elapsed time and row count in page_ready. */
export function feedDrawn(tab: string): void {
  if (ready) return;
  ready = true;
  const msRender = ms();
  const rows = (): number => document.querySelectorAll('[data-slot="post-card"][data-variant="row"]').length;
  crumb('render', rows());
  requestAnimationFrame(() => requestAnimationFrame(() => {
    crumb('painted');
    capture('page_ready', { ms_state: msState, ms_render: msRender, ms_painted: ms(), rows: rows(), nodes: document.getElementsByTagName('*').length, light: isLight(), tab });
  }));
}

/** A request the server refused or never answered; a refused sign-in is the signed-out line, not this. */
export function apiFailed(method: string, path: string, status: number): void {
  const p = path.split('?')[0] ?? path;
  crumb(`api ${status}`, p);
  capture('api_failed', { method, api_path: p.replace(/\/(posts|boards|files)\/.+/, '/$1/...'), status }, false);
}
