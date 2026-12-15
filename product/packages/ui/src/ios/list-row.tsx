// A fact row aligns the label and value on opposite sides. A page row combines an icon, label and chevron
// into one button. Separate grouped rows with an inset divider.
import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Glyph, type GlyphName } from '../icons/glyph';
import { cn } from '../lib/cn';

const ROW = 'relative flex min-h-row-compact items-center gap-12 px-row-inset py-row-padding-y not-first:hairline-t hairline-start-row-inset';

export interface ListRowProps {
  label: string;
  /** The value on the right: words, or a link (an <a> the row's owner builds with ListRowLink). */
  value: ReactNode;
  /** The value's words, when value is not a string, so the row can tell whether both fit on one line. */
  valueText?: string;
  /** Long values wrap and the row aligns to the top (the Details rows on an open post). */
  tall?: boolean;
}

// A row stacks its key over its value when the two together are longer than one line holds: 15 px text is
// about 7.6 px a character (lib/hub-blocks-page.ts:88).
const fitsOneLine = (chars: number, width: number): boolean => chars <= Math.floor((width - 36) / 7.6);

export function ListRow({ label, value, valueText, tall = false }: ListRowProps): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [stack, setStack] = useState(false);
  const chars = label.length + (valueText ?? (typeof value === 'string' ? value : '')).length;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || tall) return undefined;
    const fit = (): void => setStack(!fitsOneLine(chars, el.clientWidth));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [chars, tall]);
  return (
    <div
      ref={ref}
      data-slot="list-row"
      className={cn(ROW, 'justify-between type-subheadline', tall && 'items-start', stack && 'flex-col items-stretch justify-center gap-px')}
    >
      <span className={cn('min-w-0 wrap-anywhere', stack ? 'flex-none' : 'flex-1')}>{label}</span>
      <span className={cn('text-label-secondary tabular-nums wrap-anywhere', stack ? 'flex-none text-left' : 'max-w-3/5 text-right', tall && 'whitespace-pre-wrap')}>{value}</span>
    </div>
  );
}

export interface ListRowLinkProps {
  href: string;
  children: string;
}

/** A link inside a row's value: the accent, opening in a new tab. */
export function ListRowLink({ href, children }: ListRowLinkProps): ReactElement {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-tint-text">
      {children}
    </a>
  );
}

export interface ListRowButtonProps {
  label: string;
  glyph: GlyphName;
  onClick: () => void;
  /** The only row in its box (a page block): rounded with the box, and 44 px tall to a finger where 40 are drawn. */
  alone?: boolean;
}

/** A row that opens something: a page attached to a post. */
export function ListRowButton({ label, glyph, onClick, alone = false }: ListRowButtonProps): ReactElement {
  return (
    <ButtonPrimitive
      data-slot="list-row"
      type="button"
      onClick={onClick}
      className={cn(ROW, 'w-full justify-start gap-10 text-left type-subheadline-emphasized transition-hover pointer-hover:bg-fill-default', alone && 'squircle rounded-control after:absolute after:inset-x-0 after:-inset-y-2')}
    >
      <Glyph name={glyph} className="size-glyph-row flex-none text-label-secondary" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <Glyph name="chev" className="size-glyph-mini flex-none text-label-tertiary" />
    </ButtonPrimitive>
  );
}
