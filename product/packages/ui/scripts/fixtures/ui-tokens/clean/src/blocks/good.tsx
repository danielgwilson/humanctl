// A part on tokens only.
import type { CSSProperties } from 'react';
import { cn } from './cn';
import { animate, springs } from './motion';

export function Good({ on, n, x }: { on: boolean; n: number; x: number }) {
  void animate(x, 0, springs.cardReturn);
  const style = { '--grow': 1.02, '--h': `${n}px`, opacity: 0.5, flex: 1, height: 0 } as CSSProperties;
  return <div style={style} className={cn('good p-12 size-avatar bg-bg-primary z-(--z-pushed) rounded-control opacity-78', on && 'text-label-primary')} />;
}
