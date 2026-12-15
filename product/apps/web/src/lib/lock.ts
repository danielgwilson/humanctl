// Check GET /api/hidden/lock before showing hidden items. Wait for the first response and show an error
// if it fails. Only proceed when the server confirms the lock is off or issues a token for a WebAuthn
// signature. Release the token when Hidden turns off.
//
// Each feed refresh calls keepLock to keep the next challenge under four minutes old, so a tap
// can prompt the device immediately without a separate timer.

import { useSyncExternalStore } from 'react';

import { track } from './analytics';
import { api, type LockInfo } from './api';
import { hiddenGrace, hiddenOn, hideHidden, onHiddenOff, showHidden, type HiddenVia } from './hidden';
import { showToast } from './toast';
import { onLockedOut, setUnlockToken, unlockToken } from './unlock';

// ---- WebAuthn ----

const enc = (buf: ArrayBuffer): string => {
  let s = '';
  const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i += 1) s += String.fromCharCode(b[i]!);
  return btoa(s).replace(/[+]/g, '-').replace(/[/]/g, '_').replace(/=+$/, '');
};
const dec = (s: string): Uint8Array<ArrayBuffer> => {
  const t = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const b = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i += 1) b[i] = t.charCodeAt(i);
  return b;
};

/** This page can ask for a passkey: a secure address and a browser that has them. */
export const lockCan = (): boolean => typeof window !== 'undefined' && window.isSecureContext && typeof window.PublicKeyCredential === 'function' && Boolean(navigator.credentials?.get);
const phone = (): boolean => { const ua = navigator.userAgent; return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1); };
/** What the device calls its check. */
export function lockWord(): string {
  if (typeof navigator === 'undefined') return 'a passkey';
  const ua = navigator.userAgent;
  return phone() ? 'Face ID' : /Macintosh/.test(ua) ? 'Touch ID' : /Windows/.test(ua) ? 'Windows Hello' : /Android/.test(ua) ? 'your screen lock' : 'a passkey';
}
/** A short label for the passkey list, such as "iPhone · Safari". */
function deviceLabel(): string {
  const ua = navigator.userAgent;
  const dev = /iPhone/.test(ua) ? 'iPhone' : phone() ? 'iPad' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const br = /Edg[/]/.test(ua) ? 'Edge' : /Firefox[/]|FxiOS/.test(ua) ? 'Firefox' : /Chrome[/]|CriOS/.test(ua) ? 'Chrome' : /Safari[/]/.test(ua) ? 'Safari' : '';
  return dev + (br ? ` · ${br}` : '');
}

async function signOnce(info: { challenge: string; rpId: string; allow: string[] }): Promise<Record<string, string> | null> {
  try {
    const c = (await navigator.credentials.get({ publicKey: {
      challenge: dec(info.challenge), rpId: info.rpId, userVerification: 'required', timeout: 60000,
      allowCredentials: info.allow.map((id) => ({ type: 'public-key' as const, id: dec(id) })),
    } })) as PublicKeyCredential | null;
    const r = c?.response as AuthenticatorAssertionResponse | undefined;
    if (!c || !r) return null;
    return { id: enc(c.rawId), clientDataJSON: enc(r.clientDataJSON), authenticatorData: enc(r.authenticatorData), signature: enc(r.signature) };
  } catch {
    return null;
  }
}

async function makePasskey(info: { challenge: string; rpId: string; allow: string[] }): Promise<Record<string, string> | { dup: true } | null> {
  try {
    const c = (await navigator.credentials.create({ publicKey: {
      challenge: dec(info.challenge), rp: { id: info.rpId, name: 'humanctl' }, timeout: 60000, attestation: 'none',
      // One user for the whole server, so a device keeps one passkey for it and a second setup replaces the first.
      user: { id: new TextEncoder().encode('humanctl-hidden'), name: 'Hidden on humanctl', displayName: 'Hidden on humanctl' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }, { type: 'public-key', alg: -8 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      excludeCredentials: info.allow.map((id) => ({ type: 'public-key' as const, id: dec(id) })),
    } })) as PublicKeyCredential | null;
    const r = c?.response as AuthenticatorAttestationResponse | undefined;
    if (!c || !r) return null;
    return { id: enc(c.rawId), clientDataJSON: enc(r.clientDataJSON), attestationObject: enc(r.attestationObject), label: deviceLabel() };
  } catch (e) {
    // This device already holds one of the listed passkeys.
    return e instanceof Error && e.name === 'InvalidStateError' ? { dup: true } : null;
  }
}

// ---- the lock's state ----

/** Where the lock's first read stands. `unknown` and `syncing` and `failed` mean the server has not said: nothing shows. */
export type LockStatus = 'unknown' | 'syncing' | 'failed' | 'off' | 'on';
export interface LockState extends LockInfo { status: LockStatus; /** The server has answered: status is off or on. */ known: boolean; at: number }
const NONE: LockInfo = { on: false, here: 0, total: 0, can: false, rpId: '', allow: [], devices: [], challenge: '', setup: '' };
let st: LockState = { ...NONE, status: 'unknown', known: false, at: 0 };
/** The one read in flight; a second caller waits on it. */
let inflight: Promise<boolean> | null = null;
/** The prompt: idle, or the device is being asked (a second tap gets a toast, not a second prompt). */
type Phase = 'idle' | 'asking';
let phase: Phase = 'idle';
const listeners = new Set<() => void>();
const set = (next: Partial<LockState>): void => { st = { ...st, ...next }; for (const l of listeners) l(); };
const learn = (lock: LockInfo): void => set({ ...lock, status: lock.on ? 'on' : 'off', known: true, at: Date.now() });
export function useLock(): LockState {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => st, () => st);
}

const say = (msg: string, ms = 4000): void => showToast(msg, ms);
const fresh = (c: string): boolean => Boolean(c) && Date.now() - st.at < 240_000;

/** Read the lock. One read at a time: a call while one runs gets that read's answer. A failure after a first answer keeps it; before one, the status is `failed`. */
export function syncLock(): Promise<boolean> {
  if (inflight) return inflight;
  if (!st.known) set({ status: 'syncing' });
  inflight = (async () => {
    try {
      const r = await api.lock();
      if (!r.ok) { if (!st.known) set({ status: 'failed' }); return false; }
      learn(r.data.lock);
      return true;
    } catch {
      if (!st.known) set({ status: 'failed' });
      return false;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Learn the lock state once, then refresh the challenge on feed reads while the lock is on. */
export function keepLock(): void {
  if (st.status === 'unknown' || st.status === 'failed' || (st.on && st.here > 0 && !hiddenOn() && phase === 'idle' && !fresh(st.challenge) && !document.hidden)) void syncLock();
}

/** Proceed if the lock is off or the server issued a token after device verification. */
async function unlock(): Promise<boolean> {
  if (phase === 'asking') { say('Waiting for ' + lockWord()); return false; }
  phase = 'asking';
  try {
    // Until the server has answered, the lock may be on: wait for the read in flight, or try once more after a failure.
    if (!st.known) await syncLock();
    if (!st.known) { say('Could not check the Hidden lock. Hidden stays hidden. Try again.', 6000); return false; }
    if (!st.on) return true;
    if (!lockCan() || !st.can) { say(`Hidden is locked, and this address can not ask for ${lockWord()}. Open humanctl by its https name.`, 6000); return false; }
    if (!st.here) { say('Hidden is locked with a passkey made at another address. Open humanctl there.', 6000); return false; }
    if (!fresh(st.challenge)) await syncLock();
    const signed = await signOnce(st);
    set({ challenge: '' });
    const r = signed ? await api.lockUnlock(signed) : null;
    if (!r || !r.ok) { if (signed) say('Not unlocked'); void syncLock(); return false; }
    setUnlockToken(r.data.pass);
    hiddenGrace(900);
    track('hidden_unlocked', {});
    void syncLock();
    return true;
  } finally {
    phase = 'idle';
  }
}

/** Check the lock before showing hidden items. */
export async function showThroughLock(via: HiddenVia): Promise<void> {
  if (hiddenOn()) return;
  if (await unlock()) showHidden(via);
}

// When Hidden turns off, discard the token locally and revoke it on the server.
onHiddenOff(() => {
  const had = unlockToken();
  if (!had) return;
  void api.lockRelease().finally(() => { set({ challenge: '' }); void syncLock(); });
  setUnlockToken('');
});

// A token can fail after expiry, a server restart or a lock change on another device.
onLockedOut(() => {
  const was = hiddenOn();
  setUnlockToken('');
  if (was) { hideHidden('locked'); say('Hidden things are locked. Tap the eye to show them.'); }
  void syncLock();
});

/** Enabling the lock creates a passkey on this device. Disabling it requires another signature. */
export async function toggleLock(): Promise<void> {
  if (phase === 'asking' || !hiddenOn()) return;
  if (!lockCan() || !st.can) { say(`This address can not ask for ${lockWord()}. Open humanctl by its https name.`, 6000); return; }
  phase = 'asking';
  try {
    if (!st.on) {
      if (!fresh(st.setup)) await syncLock();
      const made = st.setup ? await makePasskey({ challenge: st.setup, rpId: st.rpId, allow: [] }) : null;
      set({ setup: '' });
      const r = made && !('dup' in made) ? await api.lockSetup(made) : null;
      if (!r || !r.ok) { if (made) say(`The lock was not set up: ${r ? r.error : 'no answer'}`); void syncLock(); return; }
      setUnlockToken(r.data.pass);
      hiddenGrace(900);
      learn(r.data.lock);
      track('hidden_lock_set', { on: true });
      say(`Lock on. Showing hidden things asks for ${lockWord()}.`);
    } else {
      if (!st.here) { say('This address has no passkey for the lock. Turn it off where it was set up.', 6000); return; }
      if (!fresh(st.challenge)) await syncLock();
      const signed = await signOnce(st);
      set({ challenge: '' });
      const r = signed ? await api.lockOff(signed) : null;
      if (!r || !r.ok) { if (signed) say('The lock is still on'); void syncLock(); return; }
      setUnlockToken('');
      hiddenGrace(900);
      learn(r.data.lock);
      track('hidden_lock_set', { on: false });
      say('Lock off');
    }
  } finally {
    phase = 'idle';
  }
}

/** Register another device or browser name after passing the lock. */
export async function addLockDevice(): Promise<void> {
  if (phase === 'asking' || !hiddenOn() || !st.on) return;
  phase = 'asking';
  try {
    if (!fresh(st.setup)) await syncLock();
    const made = st.setup ? await makePasskey({ challenge: st.setup, rpId: st.rpId, allow: st.allow }) : null;
    set({ setup: '' });
    if (made && 'dup' in made) { say('This device already has a passkey for the lock'); void syncLock(); return; }
    const r = made ? await api.lockSetup(made) : null;
    if (!r || !r.ok) { if (made) say(`Not added: ${r ? r.error : 'no answer'}`); void syncLock(); return; }
    setUnlockToken(r.data.pass);
    hiddenGrace(900);
    learn(r.data.lock);
    say(`Added ${r.data.label || 'this device'}`);
  } finally {
    phase = 'idle';
  }
}
