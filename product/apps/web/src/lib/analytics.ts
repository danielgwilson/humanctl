// Local debug builds can show action names in DevTools. Discard properties
// even there. This module has no storage, external scripts or network calls.
type Props = Record<string, string | number | boolean | null>;

export const track: (name: string, props?: Props) => void = (name) => {
  if (import.meta.env.DEV && !import.meta.env.TEST) console.debug('[humanctl]', name);
};
export const capture: (name: string, props?: Props, instantly?: boolean) => void = track;
