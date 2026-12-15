// Progress as a bar. Today's copies:
//   segments  one segment per step up to 12, the next one running (lib/hub-page.ts:164-168 .segs)
//   meter     one bar past 12 steps (lib/hub-page.ts:169-170 .meter)
//   board      the board's 3 px line under its bar (board.template.html:481-482 .pd-bar; track radius 3 px per the tokens)
import type { CSSProperties, ReactElement } from 'react';
import { cn } from '../lib/cn';

export interface ProgressBarProps {
  done: number;
  total: number;
  /** What the bar shows, for assistive tech: "4 of 9 formats". */
  label: string;
  variant?: 'steps' | 'board';
}

export function ProgressBar({ done, total, label, variant = 'steps' }: ProgressBarProps): ReactElement {
  const t = Math.max(1, total);
  const d = Math.max(0, Math.min(done, t));
  if (variant === 'board') {
    return (
      <div
        data-slot="progress-bar"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={t}
        aria-valuenow={d}
        className="progress-line relative mx-gutter block h-board-progress flex-none overflow-hidden rounded-track bg-fill-default tablet:mx-auto tablet:w-column tablet:max-w-full"
        style={{ '--p': d / t } as CSSProperties}
      />
    );
  }
  if (t <= 12) {
    return (
      <div
        data-slot="progress-bar"
        role="img"
        aria-label={label}
        className="progress-segments mt-10 grid gap-tight"
        style={{ '--n': t } as CSSProperties}
      >
        {Array.from({ length: t }, (_, i) => (
          <i
            key={i}
            className={cn(
              'relative h-progress overflow-hidden rounded-track',
              i < d ? 'bg-tint-text' : 'bg-fill-track',
              i === d && 'after:absolute after:inset-0 after:bg-tint-text after:animate-run',
            )}
          />
        ))}
      </div>
    );
  }
  return (
    <div data-slot="progress-bar" role="img" aria-label={label} className="mt-10 h-progress overflow-hidden rounded-track bg-fill-track">
      <i className="progress-meter block h-full w-full origin-left rounded-track bg-tint-text" style={{ '--p': d / t } as CSSProperties} />
    </div>
  );
}
