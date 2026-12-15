// Small helpers the entries share: no-op handlers and controlled wrappers, so a state renders without an app.
import { useState, type ReactElement, type ReactNode } from 'react';

export const noop = (): void => {};

export function Controlled<T>({ initial, children }: { initial: T; children: (value: T, set: (v: T) => void) => ReactNode }): ReactElement {
  const [v, setV] = useState<T>(initial);
  return <>{children(v, setV)}</>;
}
