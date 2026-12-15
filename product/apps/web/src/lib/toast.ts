// The page shares one toast (@humanctl/ui ios/toast). Each new message replaces the previous one.

import { useSyncExternalStore } from 'react';

export interface ToastState { message: string | null; action?: { label: string; onPress: () => void } }

let state: ToastState = { message: null };
let timer = 0;
const listeners = new Set<() => void>();
const set = (next: ToastState): void => {
  state = next;
  for (const l of listeners) l();
};

/** Show a message for three seconds by default. Pass zero to keep it visible. */
export function showToast(message: string, ms = 3000, action?: ToastState['action']): void {
  window.clearTimeout(timer);
  set({ message, ...(action ? { action } : {}) });
  if (ms) timer = window.setTimeout(() => set({ message: null }), ms);
}

export function useToast(): ToastState {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => state, () => state);
}
