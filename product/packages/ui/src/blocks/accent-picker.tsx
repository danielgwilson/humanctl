// Eleven macOS-style system colors appear in spectrum order, excluding green. Indigo is the default.
// Tap the color well after the presets to restore the custom color and open the system picker.
// Changes apply immediately.
import { useLayoutEffect, useRef, type CSSProperties, type ReactElement } from 'react';
import { Pressable } from '../primitives/pressable';

export type AccentName = 'red' | 'orange' | 'yellow' | 'teal' | 'cyan' | 'blue' | 'indigo' | 'purple' | 'pink' | 'brown' | 'graphite';
export type AccentChoice = AccentName | 'custom';

export const ACCENT_ROW: ReadonlyArray<{ id: AccentName; label: string }> = [
  { id: 'red', label: 'Red' }, { id: 'orange', label: 'Orange' }, { id: 'yellow', label: 'Yellow' }, { id: 'teal', label: 'Teal' },
  { id: 'cyan', label: 'Cyan' }, { id: 'blue', label: 'Blue' }, { id: 'indigo', label: 'Indigo' }, { id: 'purple', label: 'Purple' },
  { id: 'pink', label: 'Pink' }, { id: 'brown', label: 'Brown' }, { id: 'graphite', label: 'Graphite' },
];

export interface AccentPickerProps {
  value: AccentChoice;
  /** The custom color in #RRGGBB format, or an empty string before selection. */
  picked: string;
  onChange: (accent: AccentName) => void;
  /** A color from the well: on a tap (the color picked before) and on each change. */
  onPick: (hex: string) => void;
}

export function AccentPicker({ value, picked, onChange, onPick }: AccentPickerProps): ReactElement {
  const well = useRef<HTMLInputElement>(null);
  // Open the well with the selected color or fall back to the Indigo token.
  useLayoutEffect(() => {
    const el = well.current;
    if (!el) return;
    const start = picked || getComputedStyle(el).getPropertyValue('--color-accent-well-start').trim();
    if (/^#[0-9a-f]{6}$/i.test(start) && el.value.toLowerCase() !== start.toLowerCase()) el.value = start;
  }, [picked]);
  return (
    <div data-slot="accent-picker" role="radiogroup" aria-label="Accent" className="accent-picker">
      {ACCENT_ROW.map((a) => (
        <Pressable
          key={a.id}
          role="radio"
          aria-checked={a.id === value}
          aria-label={a.label}
          title={a.label}
          onClick={() => onChange(a.id)}
          className={`accent-swatch accent-swatch-${a.id}`}
        >
          <i />
        </Pressable>
      ))}
      <label className="accent-swatch accent-well" aria-checked={value === 'custom'} title="Pick a color" style={picked ? ({ '--pick': picked } as CSSProperties) : undefined}>
        <input
          ref={well}
          type="color"
          aria-label="Pick a color"
          onClick={() => { if (picked && value !== 'custom') onPick(picked); }}
          onChange={(e) => onPick(e.currentTarget.value)}
        />
        <i />
      </label>
    </div>
  );
}
