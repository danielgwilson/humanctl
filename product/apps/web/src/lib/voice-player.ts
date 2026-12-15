// Share one player across voice notes. Play /api/voice/<id> or the local recording while uploading.
// Starting a note stops the previous one. Tap the bars to seek. The active bubble uses audio events
// to show progress and reports unplayable clips.

import { useSyncExternalStore } from 'react';

export interface PlayerState { id: string | null; playing: boolean; at: number }

let state: PlayerState = { id: null, playing: false, at: 0 };
let el: HTMLAudioElement | null = null;
const listeners = new Set<() => void>();
const set = (next: Partial<PlayerState>): void => {
  state = { ...state, ...next };
  for (const l of listeners) l();
};

export interface PlayerHooks { notify: (line: string, ms?: number) => void; track: (event: string) => void }
let hooks: PlayerHooks = { notify: () => undefined, track: () => undefined };
export const setPlayerHooks = (h: PlayerHooks): void => { hooks = h; };

function audioFor(id: string, url: string): HTMLAudioElement {
  if (el && state.id === id) return el;
  el?.pause();
  const a = new Audio(url);
  a.preload = 'auto';
  a.addEventListener('timeupdate', () => { if (el === a) set({ at: a.currentTime }); });
  a.addEventListener('play', () => { if (el === a) set({ playing: true }); });
  a.addEventListener('pause', () => { if (el === a) set({ playing: false }); });
  a.addEventListener('ended', () => { if (el === a) set({ playing: false, at: 0 }); });
  a.addEventListener('error', () => {
    if (el !== a) return;
    // An error can arrive before Back. Release playback before dropping
    // the reference the route cleanup would otherwise pause.
    stopVoice();
    hooks.notify('This voice note cannot be played in this browser.', 3500);
  });
  el = a;
  set({ id, playing: false, at: 0 });
  return a;
}

/** Include ?hidden=1 while Hidden is on so clips attached to hidden posts can play. */
export const clipUrl = (id: string, hidden = false): string => `/api/voice/${encodeURIComponent(id)}${hidden ? '?hidden=1' : ''}`;

/** Plays or pauses a note; `url` defaults to the server's copy. */
export function toggleVoice(id: string, url = clipUrl(id)): void {
  const a = audioFor(id, url);
  if (a.paused) { void a.play().catch(() => undefined); hooks.track('voice_played'); } else a.pause();
}

/** Plays from a point on the bars, 0 to 1 of `seconds`. */
export function seekVoice(id: string, fraction: number, seconds: number, url?: string): void {
  const a = audioFor(id, url ?? clipUrl(id));
  a.currentTime = Math.max(0, Math.min(1, fraction)) * (Number.isFinite(a.duration) && a.duration > 0 ? a.duration : seconds);
  set({ at: a.currentTime });
  if (a.paused) { void a.play().catch(() => undefined); hooks.track('voice_played'); }
}

/** Stops the player (a note that is replaced, or the post closing). */
export function stopVoice(): void {
  el?.pause();
  el = null;
  set({ id: null, playing: false, at: 0 });
}

export function useVoicePlayer(): PlayerState {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => state, () => state);
}
