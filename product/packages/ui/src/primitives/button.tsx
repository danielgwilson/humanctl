// shadcn base-nova `button` (shadcn 4.13.0, upstream copy in provenance/shadcn-4.13.0-base-nova/button.tsx) on
// Base UI's Button, restyled to today's answer buttons: lib/hub-page.ts:172-179 (.btn, .fill, .gray) and the
// board drawer's answers, board.template.html:852-861 (.pd-sh-v button).
import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { Glyph, type GlyphName } from '../icons/glyph';
import { cn } from '../lib/cn';

export const buttonVariants = cva(
  'squircle relative inline-flex min-w-0 flex-col items-center justify-center rounded-control text-center wrap-anywhere transition-press select-none active:scale-(--number-press-scale) active:opacity-(--number-press-opacity) disabled:pointer-events-none disabled:opacity-(--number-opacity-disabled) data-disabled:pointer-events-none data-disabled:opacity-(--number-opacity-disabled) pointer-hover:brightness-94',
  {
    variants: {
      variant: {
        /** The default answer: the accent as picked, with its label color. */
        fill: 'bg-tint-fill text-tint-on',
        /** Every other answer. */
        gray: 'bg-fill-default text-label-primary',
        /** A board answer in the drawer: its answer color at 14 percent, solid once chosen. */
        answer: 'answer-tone aria-pressed:answer-tone-solid',
      },
      /** `full` fills the width of its container. */
      width: {
        auto: '',
        full: 'w-full',
      },
      /** Clips what a host puts inside the button (the run handoff's countdown fill). */
      clip: {
        true: 'overflow-hidden',
        false: '',
      },
      size: {
        default: 'min-h-button px-14 py-6 type-headline',
        answer: 'min-h-board-answer gap-6 px-8 py-6 type-headline',
        answerCompact: 'min-h-board-answer gap-2 px-4 py-6 type-subheadline-emphasized',
      },
    },
    defaultVariants: { variant: 'gray', size: 'default', width: 'auto', clip: false },
  },
);

export type ButtonTone = 'love' | 'yes' | 'mixed' | 'no' | 'tint';

export interface ButtonProps extends VariantProps<typeof buttonVariants> {
  children: ReactNode;
  /** A second, smaller line under the label: an option's description. */
  detail?: string;
  /** A glyph before the label (a board answer's check, cross or dash); over it in size answerCompact. */
  glyph?: GlyphName;
  /** The answer color for variant="answer". */
  tone?: ButtonTone;
  /** For an answer that is a toggle (the board drawer): true once chosen. */
  pressed?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  /** A keyboard shortcut the page binds, announced to assistive tech (today: 1 to 6 on the answer buttons). */
  shortcut?: string;
  type?: 'button' | 'submit';
}

const TONE: Record<ButtonTone, string> = {
  love: 'var(--color-answer-love)',
  yes: 'var(--color-answer-yes)',
  mixed: 'var(--color-answer-mixed)',
  no: 'var(--color-answer-no)',
  tint: 'var(--color-tint-text)',
};

export function Button({ children, detail, glyph, variant, size, width, clip, tone, pressed, disabled, onClick, shortcut, type = 'button' }: ButtonProps): ReactElement {
  const style = tone ? ({ '--answer': TONE[tone] } as CSSProperties) : undefined;
  return (
    <ButtonPrimitive
      data-slot="button"
      type={type}
      disabled={disabled}
      onClick={onClick}
      aria-pressed={pressed}
      aria-keyshortcuts={shortcut}
      className={cn(buttonVariants({ variant, size, width, clip }))}
      style={style}
    >
      <span className={cn('flex items-center justify-center', glyph && (size === 'answerCompact' ? 'flex-col gap-2' : 'gap-6'))}>
        {glyph ? <Glyph name={glyph} className="size-glyph-compact flex-none" /> : null}
        <span>{children}</span>
      </span>
      {detail ? <small className="block type-footnote opacity-78">{detail}</small> : null}
    </ButtonPrimitive>
  );
}
