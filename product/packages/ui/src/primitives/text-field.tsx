// shadcn base-nova `textarea` (shadcn 4.13.0, upstream copy in provenance/shadcn-4.13.0-base-nova/textarea.tsx),
// restyled to one shape for the reply field and the board drawer's note: a rounded box (board.template.html:849-852). Both grow with their text up to a cap, as today's script
// grows the reply field (lib/hub-page.ts:751); field-sizing is not used because Safari lacks it.
import { cva, type VariantProps } from 'class-variance-authority';
import { useLayoutEffect, useRef, type ReactElement, type RefObject } from 'react';
import { cn } from '../lib/cn';

export const textFieldVariants = cva(
  'block w-full min-w-0 resize-none border-0 bg-bg-grouped type-body text-label-primary outline-0 placeholder:text-label-secondary disabled:opacity-(--number-opacity-disabled-field)',
  {
    variants: {
      variant: {
        /** The reply field at the foot of an open post. */
        reply: 'squircle min-h-tap-target max-h-reply-field flex-1 rounded-control px-14 py-list-row-padding-y focus-visible:ring-2 focus-visible:ring-tint-text',
        /** The note in the board drawer. Today's note shows no focus (board.template.html:851); this one rings in the tint, as the reply field does. */
        note: 'squircle min-h-tap-target max-h-note-field rounded-control px-14 py-list-row-padding-y focus-visible:ring-2 focus-visible:ring-tint-text',
      },
    },
    defaultVariants: { variant: 'reply' },
  },
);

export interface TextFieldProps extends VariantProps<typeof textFieldVariants> {
  value: string;
  onChange: (value: string) => void;
  /** Shown while empty; also the accessible name unless `label` is given. */
  placeholder: string;
  label?: string;
  disabled?: boolean;
  /** Cmd+Enter or Ctrl+Enter, outside an IME composition. Plain Enter adds a line. */
  onSubmit?: () => void;
  id?: string;
  inputRef?: RefObject<HTMLTextAreaElement | null> | undefined;
  autoFocus?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
}

export function TextField({ value, onChange, placeholder, label, disabled, onSubmit, variant, id, inputRef, autoFocus, onFocus, onBlur }: TextFieldProps): ReactElement {
  const fallback = useRef<HTMLTextAreaElement>(null);
  const ref = inputRef ?? fallback;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const grow = (): void => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    grow();
    // Measure again once the web fonts are in and whenever the field's width changes: both move the line breaks.
    let live = true;
    void document.fonts?.ready.then(() => { if (live) grow(); });
    const ro = new ResizeObserver(grow);
    ro.observe(el);
    return () => {
      live = false;
      ro.disconnect();
    };
  }, [ref, value]);
  return (
    <textarea
      ref={ref}
      id={id}
      data-slot="text-field"
      rows={1}
      value={value}
      disabled={disabled}
      placeholder={placeholder}
      aria-label={label ?? placeholder}
      enterKeyHint="enter"
      aria-keyshortcuts={onSubmit ? 'Control+Enter Meta+Enter' : undefined}
      autoComplete="off"
      autoFocus={autoFocus}
      onChange={(e) => onChange(e.target.value)}
      {...(onFocus ? { onFocus } : {})}
      {...(onBlur ? { onBlur } : {})}
      onKeyDown={(e) => {
        if (onSubmit && e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
          e.preventDefault();
          onSubmit();
        }
      }}
      className={cn(textFieldVariants({ variant }))}
    />
  );
}
