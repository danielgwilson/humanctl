// Show a slow connection message after a load stays active for ms milliseconds.
// Reset as soon as it ends.
import { useEffect, useState } from 'react';

export const SLOW_MS = 4000;
export const SLOW_LINE = 'Still loading, slow connection';
export const OFFLINE_LINE = 'Can not reach humanctl, retrying';

export function useSlow(active: boolean, ms: number = SLOW_MS): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active) { setSlow(false); return undefined; }
    const t = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(t);
  }, [active, ms]);
  return slow;
}
