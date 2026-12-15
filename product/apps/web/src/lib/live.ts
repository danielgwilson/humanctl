// Keep one EventSource on /api/stream while the page is visible. Refresh on change and window focus.
// Poll every 15 seconds while disconnected and every fourth tick while connected.

import { useEffect, useRef } from 'react';

const TICK_MS = 15_000;
const SILENT_MS = 35_000;

export function useLive(refresh: () => Promise<void>, enabled: boolean): void {
  const fn = useRef(refresh);
  fn.current = refresh;
  useEffect(() => {
    if (!enabled) return undefined;
    let es: EventSource | null = null;
    let heard = Date.now();
    let ticks = 0;
    let running = false;
    let again = false;
    // Changes during a read queue exactly one more read.
    const read = async (): Promise<void> => {
      if (running) { again = true; return; }
      running = true;
      try { await fn.current(); } finally {
        running = false;
        if (again) { again = false; void read(); }
      }
    };
    const open = (): void => {
      if (es || document.visibilityState !== 'visible') return;
      es = new EventSource('/api/stream');
      heard = Date.now();
      es.addEventListener('hello', () => { heard = Date.now(); void read(); });
      es.addEventListener('change', () => { heard = Date.now(); void read(); });
      es.addEventListener('error', () => { if (es && es.readyState === EventSource.CLOSED) es = null; });
    };
    const close = (): void => { es?.close(); es = null; };
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') { open(); void read(); } else close();
    };
    const tick = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      ticks += 1;
      if (es && Date.now() - heard > SILENT_MS && es.readyState !== EventSource.OPEN) { close(); open(); }
      if (!es || es.readyState !== EventSource.OPEN || ticks % 4 === 0) void read();
    }, TICK_MS);
    const onFocus = (): void => { void read(); };
    const onOnline = (): void => { close(); open(); void read(); };
    open();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pagehide', close);
    window.addEventListener('pageshow', onVisible);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    return () => {
      clearInterval(tick);
      close();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pagehide', close);
      window.removeEventListener('pageshow', onVisible);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [enabled]);
}
