// A segmented control on Base UI's ToggleGroup (shadcn base-nova `toggle-group`, shadcn 4.13.0), restyled to the
// feed's scopes, the control that shows when the needs-you count is tapped (lib/hub-search-page.ts:82-90, :129).
// One segment is always on; the thumb slides to it. Two sizes: tall is the feed's scopes (38 px); regular is
// today's Settings control (.sg-seg, lib/hub-settings-page.ts:170-176: 36 px, rounder by 2 px, its own shadow).
import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import type { CSSProperties, ReactElement } from 'react';
import { cn } from '../lib/cn';

export interface Segment {
  id: string;
  label: string;
  /** A count after the label, in the accent (today: "Needs you 6"). */
  count?: number;
}

export interface SegmentedControlProps {
  segments: Segment[];
  value: string;
  onChange: (id: string) => void;
  /** The accessible name of the group. */
  label: string;
  /** tall (default): the feed's scopes. regular: Settings. chips: Linear-style rounded chips, the active one filled, no track. */
  size?: 'tall' | 'regular' | 'chips';
}

export function SegmentedControl({ segments, value, onChange, label, size = 'tall' }: SegmentedControlProps): ReactElement {
  const regular = size === 'regular';
  const chips = size === 'chips';
  const at = Math.max(0, segments.findIndex((s) => s.id === value));
  const style = { '--segments': segments.length, '--at': at } as CSSProperties;
  return (
    <ToggleGroup
      data-slot="segmented-control"
      aria-label={label}
      value={[value]}
      onValueChange={(next: unknown[]) => {
        const id = next[0];
        if (typeof id === 'string') onChange(id);
      }}
      data-size={size}
      className={cn('segmented relative', chips ? 'flex gap-4' : 'grid bg-fill-default', !chips && (regular ? 'rounded-segment-track-regular p-segment-inset-regular' : 'rounded-popover p-tight'))}
      style={style}
    >
      {chips ? null : <i className="segmented-thumb" aria-hidden="true" />}
      {segments.map((s) => (
        <Toggle
          key={s.id}
          value={s.id}
          className={cn(
            'relative whitespace-nowrap type-subheadline-medium after:absolute after:inset-x-0',
            chips
              ? 'min-h-segment-regular min-w-tap-target rounded-popover px-8 text-label-secondary after:-inset-y-snug data-pressed:bg-fill-default data-pressed:text-label-primary data-pressed:type-subheadline-emphasized pointer-hover:not-data-pressed:bg-fill-default'
              : cn('text-label-primary', regular ? 'min-h-segment-regular rounded-segment-regular px-8 after:-inset-y-snug' : 'min-h-segment-tall rounded-segment px-4 after:-inset-y-tight', 'data-pressed:type-subheadline-emphasized pointer-hover:not-data-pressed:bg-fill-default'),
          )}
        >
          {s.label}
          {s.count !== undefined ? <b className="ml-snug type-footnote-emphasized text-tint-text tabular-nums">{s.count}</b> : null}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
