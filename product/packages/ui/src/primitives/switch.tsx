// An iOS switch on Base UI's Switch (shadcn base-nova `switch`, shadcn 4.13.0), restyled to today's Settings switch
// (lib/hub-settings-page.ts:160-169): 51 by 31 with a white knob, the accent when on (this page never uses green),
// the knob widening while pressed. Its tap area reaches 44 px tall.
import { Switch as SwitchPrimitive } from '@base-ui/react/switch';
import type { ReactElement } from 'react';

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** The accessible name. */
  label: string;
  disabled?: boolean;
  /** hidden: the Hidden lock's switch, in the hidden color when on (lib/hub-hidden-panel-page.ts:55 .hid-swt). */
  tone?: 'accent' | 'hidden';
}

export function Switch({ checked, onCheckedChange, label, disabled = false, tone = 'accent' }: SwitchProps): ReactElement {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onCheckedChange={(next) => onCheckedChange(next)}
      className={tone === 'hidden' ? 'ios-switch is-hidden' : 'ios-switch'}
    >
      <SwitchPrimitive.Thumb className="ios-switch-knob" />
    </SwitchPrimitive.Root>
  );
}
