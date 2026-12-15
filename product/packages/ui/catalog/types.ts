// What a catalog entry holds. ui:catalog reads these files with the TypeScript parser and fails an item with no
// entry, an entry with no item, or an entry missing its states, props or usage.
import type { ReactElement } from 'react';

export type Device = 'phone' | 'laptop' | 'tablet';
export type Pseudo = 'active' | 'hover' | 'focus' | 'focus-visible';

/**
 * column: the feed's column, full width on a phone and 640 px from 900 px.
 * screen: the whole window; parts that are fixed to the window draw inside it.
 * inline: the part at its own size, with a margin round it.
 */
export type Frame = 'column' | 'screen' | 'inline';

export interface CatalogState {
  /** kebab-case, unique in the entry; the shot is named after it. */
  id: string;
  title: string;
  frame: Frame;
  render: () => ReactElement;
  /** A pseudo-class the shot forces on an element in the frame, for pressed, hover and focus states. */
  force?: { selector: string; pseudo: Pseudo[] };
  /** Shot only these devices; phone and laptop by default. tablet is an 800 px window, shot only where listed. */
  devices?: Device[];
  /** Shot with prefers-reduced-motion: reduce. */
  reducedMotion?: boolean;
}

export interface CatalogProp {
  name: string;
  type: string;
  description: string;
}

export interface CatalogEntry {
  /** The registry item name. */
  item: string;
  summary: string;
  props: CatalogProp[];
  usage: string;
  states: CatalogState[];
  /** Captures of today's page that show this part, under examples/capture/shots/ in the planning packet. */
  reference: string[];
}
