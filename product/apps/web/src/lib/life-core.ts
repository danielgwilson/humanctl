// Keep this module free of imports. Vite inlines it as the first script in the head (vite.config.ts,
// lifeHead) to catch interruptions even while the bundle loads. The app reads window.__hubLife
// from lib/life.ts once it starts.
//
// Record the start time, recent events, visibility and pagehide in sessionStorage, mirrored to
// localStorage. On the next load, a visible page with no normal end queues page_died with its
// recent events. Two consecutive stops within 20 seconds of startup enable the light page until
// the user requests the full page or the build changes. Keep storage keys stable across upgrades.

export const LIFE_KEY = 'hub:life:v1';
export const LIGHT_KEY = 'hub:light:v1';
const QUICK_MS = 20_000;
const STALE_MS = 30 * 60_000;
const CRUMBS = 30;

export type Crumb = [number, string, string];
export interface LifeRecord { id: string; t0: number; at: number; vis: string; end: string; path: string; surface: string; build: string; deaths: number; light: boolean; crumbs: Crumb[] }
export type LifeProps = Record<string, string | number | boolean | null>;

/** Handle to the current load record on window.__hubLife. */
export interface Life {
  light: boolean;
  build: string;
  deaths: number;
  crumb: (name: string, detail?: string | number) => void;
  /** Events from before analytics is up wait here; lib/life.ts sends them. */
  waiting: Array<[string, LifeProps]>;
  /** Load the full page: forget the light page for this device and reload. */
  full: () => void;
}

declare global {
  interface Window { __hubLife?: Life }
}

/** Read the previous load record. */
export function lifeRead(prev: Partial<LifeRecord> | null, now: number): { died: boolean; quick: boolean; deaths: number } {
  if (!prev || typeof prev !== 'object' || !prev.t0) return { died: false, quick: false, deaths: 0 };
  const at = Number(prev.at) || 0;
  const died = !prev.end && prev.vis === 'visible' && now - at < STALE_MS;
  const quick = died && at - prev.t0 < QUICK_MS;
  return { died, quick, deaths: quick ? (Number(prev.deaths) || 0) + 1 : 0 };
}

/** Whether this load is the light page: a choice stored for this build, or two quick stops in a row. */
export const lifeLight = (stored: { build?: string } | null, deaths: number, build: string): boolean => Boolean(stored && stored.build === build) || deaths >= 2;

/** The crumbs as one short line: "0 boot, 212 state 190, 260 render 190". */
export const lifeLine = (crumbs: Crumb[] | undefined): string => (crumbs ?? []).map((c) => `${c[0]} ${c[1]}${c[2] ? ` ${c[2]}` : ''}`).join(', ').slice(0, 900);

/** Starts this load's record and returns its handle; a second call returns the first handle. */
export function bootLife(build: string): Life {
  if (window.__hubLife) return window.__hubLife;
  // The store is named by a getter: with site data blocked, reading window.localStorage itself throws (Chrome), and a
  // load must go on without its record.
  const read = (s: () => Storage, k: string): unknown => {
    try {
      return JSON.parse(s().getItem(k) ?? 'null');
    } catch {
      return null;
    }
  };
  const now = Date.now();
  let nav = '';
  try { nav = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type ?? ''; } catch { /* old browser */ }
  let prev = read(() => sessionStorage, LIFE_KEY) as Partial<LifeRecord> | null;
  // A browser that rebuilt the tab after its page stopped may hand it an empty sessionStorage. The mirror counts
  // only on a reload, so a second window is never read as the first one's end.
  if (!prev && (nav === 'reload' || nav === 'back_forward')) {
    const m = read(() => localStorage, LIFE_KEY) as Partial<LifeRecord> | null;
    if (m?.at && now - m.at < 120_000) prev = m;
  }
  const was = lifeRead(prev, now);
  let stored = read(() => localStorage, LIGHT_KEY) as { build?: string } | null;
  if (stored && stored.build !== build) {
    stored = null;
    try { localStorage.removeItem(LIGHT_KEY); } catch { /* best effort */ }
  }
  const light = lifeLight(stored, was.deaths, build);
  if (light && !stored) { try { localStorage.setItem(LIGHT_KEY, JSON.stringify({ build, since: now })); } catch { /* best effort */ } }
  if (light) document.documentElement.dataset.light = '';
  const rec: LifeRecord = { id: now.toString(36) + Math.random().toString(36).slice(2, 6), t0: now, at: now, vis: document.visibilityState, end: '', path: location.pathname, surface: 'web', build, deaths: was.deaths, light, crumbs: [] };
  const save = (): void => {
    const s = JSON.stringify(rec);
    try { sessionStorage.setItem(LIFE_KEY, s); } catch { /* private mode: the record is best effort */ }
    try { localStorage.setItem(LIFE_KEY, s); } catch { /* as above */ }
  };
  const life: Life = {
    light,
    build,
    deaths: was.deaths,
    waiting: [],
    crumb: (name, detail) => {
      const t = Date.now();
      rec.crumbs.push([t - rec.t0, String(name).slice(0, 24), detail === undefined ? '' : String(detail).slice(0, 40)]);
      if (rec.crumbs.length > CRUMBS) rec.crumbs.splice(1, rec.crumbs.length - CRUMBS);
      rec.at = t;
      rec.path = location.pathname;
      save();
    },
    full: () => {
      try { localStorage.removeItem(LIGHT_KEY); } catch { /* best effort */ }
      rec.deaths = 0;
      rec.end = 'full';
      save();
      location.reload();
    },
  };
  window.__hubLife = life;
  life.crumb('boot', nav);
  if (was.died && prev) {
    const last = prev.crumbs?.at(-1);
    life.waiting.push(['page_died', {
      died_surface: prev.surface ?? '', died_path: prev.path ?? '', died_build: prev.build ?? '',
      seconds_alive: Math.round(((prev.at ?? 0) - (prev.t0 ?? 0)) / 100) / 10, seconds_since: Math.round((now - (prev.at ?? now)) / 100) / 10,
      last_crumb: last ? last[1] : '', crumbs: lifeLine(prev.crumbs), quick: was.quick, deaths: was.deaths, was_light: Boolean(prev.light), light, nav,
    }]);
  }
  if (light && !stored) life.waiting.push(['light_mode_entered', { deaths: was.deaths, build }]);
  document.addEventListener('visibilitychange', () => {
    rec.vis = document.visibilityState;
    life.crumb(rec.vis);
  });
  window.addEventListener('pagehide', () => {
    rec.end = 'pagehide';
    rec.at = Date.now();
    save();
  });
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    rec.end = '';
    rec.vis = document.visibilityState;
    life.crumb('restored');
  });
  window.addEventListener('error', (e) => life.crumb('error', e.message));
  return life;
}
