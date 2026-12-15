// Keep the Hidden unlock token in memory. While Hidden is on, send it as x-humanctl-unlock.
// A 401 with the locked flag triggers the hooks registered in lib/lock.ts.

let token = '';
export const unlockToken = (): string => token;
export const setUnlockToken = (t: string): void => { token = t; };

const hooks = new Set<() => void>();
export function onLockedOut(fn: () => void): () => void { hooks.add(fn); return () => hooks.delete(fn); }
export function lockedOut(): void { for (const h of hooks) h(); }
