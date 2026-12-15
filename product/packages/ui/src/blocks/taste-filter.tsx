// Filter boards by status, project, machine or agent. Show a count beside each option, as in Linear and
// Raindrop. Tap a value to apply the filter and tap again to remove it.
import type { ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import { Pressable } from '../primitives/pressable';
import { Sheet } from '../ios/sheet';
import { cn } from '../lib/cn';

export interface TasteFilterValue {
  id: string;
  label: string;
  /** Boards with this value, under the other picks. */
  count: number;
  on: boolean;
}

export interface TasteFilterSection {
  id: string;
  title: string;
  values: TasteFilterValue[];
}

export interface TasteFilterSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sections: TasteFilterSection[];
  /** A value was tapped: its section and the value. */
  onPick: (section: string, value: string) => void;
  /** Put every pick down; shown only while one is on. */
  onClear?: () => void;
  /** The line under the title: "12 of 40 boards". */
  summary: string;
}

const ROW = 'relative flex min-h-tap-target w-full items-center gap-12 px-row-inset py-row-padding-y text-left type-subheadline not-first:hairline-t hairline-start-row-inset';

/** Every value of every kind in one scroll, each with its count and a check while it is on. */
export function TasteFilterSheet({ open, onOpenChange, sections, onPick, onClear, summary }: TasteFilterSheetProps): ReactElement {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Filter boards">
      <div className="pt-4 type-footnote text-label-secondary tabular-nums" aria-live="polite">{summary}</div>
      {sections.map((s) => (
        <section key={s.id} aria-label={s.title}>
          <p className="mt-section-label-top mb-section-label-bottom px-row-inset type-footnote-emphasized text-label-secondary">{s.title}</p>
          <div className="squircle relative overflow-hidden rounded-control bg-bg-grouped">
            {s.values.map((v) => (
              <Pressable key={v.id} type="button" aria-pressed={v.on} onClick={() => onPick(s.id, v.id)} className={cn(ROW, 'transition-hover pointer-hover:bg-fill-default')}>
                <span className="min-w-0 flex-1 truncate">{v.label}</span>
                <span className="type-subheadline text-label-secondary tabular-nums">{v.count}</span>
                <span className="size-glyph-row flex-none text-tint-text">{v.on ? <Glyph name="check" className="size-glyph-row" /> : null}</span>
              </Pressable>
            ))}
          </div>
        </section>
      ))}
      {onClear ? (
        <Pressable type="button" onClick={onClear} className="mt-section-label-top min-h-tap-target w-full rounded-control bg-fill-default type-subheadline-emphasized text-tint-text">
          Clear filters
        </Pressable>
      ) : null}
    </Sheet>
  );
}
