// Expose an unstyled Base UI button for registry components such as post tiles, reaction chips and board controls.
// Blocks access Base UI through this primitive. App screens compose the styled components.
import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { useRef, type ReactElement, type ReactNode } from 'react';
import { TapStartContext, type TapStart } from './tap-target';

/** A screen can disappear under a finger. Sibling screens sharing this
 *  group check the same pointer press. Keyboard activation stays local. */
export function TapGroup({ children }: { children: ReactNode }): ReactElement {
  const start = useRef<TapStart | null>(null);
  return <TapStartContext value={start}>{children}</TapStartContext>;
}

export type PressableProps = ButtonPrimitive.Props;

export function Pressable({ type = 'button', ...props }: PressableProps): ReactElement {
  return <ButtonPrimitive type={type} {...props} />;
}
