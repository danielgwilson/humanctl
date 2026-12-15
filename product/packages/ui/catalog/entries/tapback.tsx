import { useState, type ReactElement } from 'react';
import { Tapback } from '../../src/blocks/tapback';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

function Anchored({ mine }: { mine: string[] }): ReactElement {
  const [el, setEl] = useState<HTMLElement | null>(null);
  return (
    <div className="relative h-full min-h-dvh">
      <span ref={setEl} className="absolute top-1/2 right-gutter block size-tap-target" />
      <Tapback open={Boolean(el)} anchor={el} mine={mine} onPick={noop} onClose={noop} />
    </div>
  );
}

const entry: CatalogEntry = {
  item: 'tapback',
  summary: 'The Tapback set: six reactions in a glass capsule over the button that opened it (lib/hub-page.ts:193-197, :923-937).',
  props: [
    { name: 'open', type: 'boolean', description: 'Shown.' },
    { name: 'anchor', type: 'HTMLElement | null', description: 'The add-reaction button.' },
    { name: 'mine', type: 'string[]', description: 'Your existing reactions appear pressed.' },
    { name: 'onPick', type: '(emoji) => void', description: 'Add a reaction or remove it if already selected.' },
    { name: 'onClose', type: '() => void', description: 'Escape, a tap elsewhere, a scroll.' },
  ],
  usage: '<Tapback open={Boolean(tap)} anchor={tap?.anchor ?? null} mine={mine} onPick={react} onClose={close} />',
  states: [
    { id: 'open', title: 'Open with no reactions from you', frame: 'screen', render: () => <Anchored mine={[]} /> },
    { id: 'mine', title: 'Your heart reaction selected', frame: 'screen', render: () => <Anchored mine={['\u2764\uFE0F']} /> },
    { id: 'focus-keys', title: 'Keyboard focus', frame: 'screen', render: () => <Anchored mine={[]} />, force: { selector: '[data-slot="tapback"] button', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'screen', render: () => <Anchored mine={[]} />, reducedMotion: true },
  ],
  reference: [],
};
export default entry;
