// The large title at the top of a tab, with the date line over it and round buttons beside it
// (lib/hub-page.ts:113-118, markup :324; the buttons lib/hub-appearance-page.ts:170-175, lib/hub-hidden-page.ts:48-58).
// The needs-you count in the date line is a control: it narrows the feed (lib/hub-page.ts:116-117, :585-586).
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { Glyph } from '../icons/glyph';
import type { Hue } from '../lib/post-types';

export interface LargeTitleCount {
  /** "6 need you", "Show all 195". */
  label: string;
  /** True while the feed is narrowed to it. */
  pressed: boolean;
  onPress: () => void;
}

/**
 * What the feed is narrowed to, after the post count: " in " + the project in its color, " from " + the machine
 * with its glyph in its color, or " by " + the agent with " in <project>" after (lib/hub-identity-page.ts:122-131).
 */
export interface LargeTitleNarrow {
  before: string;
  name: string;
  hue?: Hue;
  glyph?: 'laptop' | 'cloud';
  after?: string;
}

export interface LargeTitleProps {
  title: string;
  /** The line over the title, its parts joined with a middle dot: ["3 posts"]. Empty: no line is drawn. */
  meta?: string[];
  /** The tinted count at the end of the date line. */
  count?: LargeTitleCount;
  /** Plain words after the count, such as "offline". */
  after?: string;
  /** What the feed is narrowed to, right after the date line's last part. */
  narrow?: LargeTitleNarrow;
  /** Round header buttons (IconButton variant="header"), in order, right-aligned beside the title. */
  actions?: ReactNode;
  /** Set on the h1 so a screen can name its region with it. */
  id?: string;
}

const SEP = ' · ';

export function LargeTitle({ title, meta = [], count, after, narrow, actions, id }: LargeTitleProps): ReactElement {
  const lead = meta.join(SEP);
  return (
    <header data-slot="large-title" className="relative px-gutter pt-6 pb-8">
      {lead || narrow || count || after ? <p className="type-footnote-emphasized text-label-secondary tabular-nums">
        {lead}
        {narrow ? (
          <>
            {narrow.before}
            <span className="title-narrow" style={narrow.hue ? ({ '--hue': `var(--color-project-${narrow.hue})` } as CSSProperties) : undefined}>
              {narrow.glyph ? <Glyph name={narrow.glyph} /> : null}
              {narrow.name}
            </span>
            {narrow.after}
          </>
        ) : null}
        {count ? (
          <>
            {lead ? SEP : null}
            <button
              type="button"
              aria-pressed={count.pressed}
              onClick={count.onPress}
              className="relative z-(--z-above) -my-title-count py-title-count type-footnote-emphasized text-tint-text"
            >
              {count.label}
            </button>
          </>
        ) : null}
        {after ? `${lead || count ? SEP : ''}${after}` : null}
      </p> : null}
      <div className="flex items-end gap-8">
        <h1 id={id} className="min-w-0 flex-1 origin-bottom-left type-large-title wrap-anywhere">
          {title}
        </h1>
        {actions ? <div className="mb-2 flex flex-none gap-8">{actions}</div> : null}
      </div>
    </header>
  );
}
