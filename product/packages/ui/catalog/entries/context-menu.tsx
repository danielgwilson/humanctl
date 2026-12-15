import { useEffect, useRef } from 'react';
import { ContextMenu } from '../../src/primitives/context-menu';
import type { CatalogEntry } from '../types';

/** Each item records its id on window, so a key test sees which one ran. */
const ran = (id: string) => (): void => {
  const w = window as unknown as { ran?: string[] };
  (w.ran ??= []).push(id);
};

const ITEMS = [
  { id: 'read', label: 'Mark unread', hint: 'U', onSelect: ran('read') },
  { id: 'archive', label: 'Archive', hint: 'E', onSelect: ran('archive') },
  { id: 'copy', label: 'Copy as markdown', hint: 'C', onSelect: ran('copy') },
];

/** The target: a row that opens the menu itself when `open`, as a right click at its left edge would. */
function Target({ open }: { open: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    ref.current.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 24, clientY: r.top + 24 }));
  }, [open]);
  return (
    <ContextMenu items={ITEMS} label="Post actions">
      <div ref={ref} data-slot="ctx-target" tabIndex={0} className="mx-gutter my-12 rounded-control bg-bg-grouped px-gutter py-12 type-body text-label-primary">
        A post the menu opens on. Right click or press Shift+F10.
      </div>
    </ContextMenu>
  );
}

const entry: CatalogEntry = {
  item: 'context-menu',
  summary: 'The menu a right click, a long press or Shift+F10 opens on a feed row, a post, a board card or a reply. Base UI ContextMenu in the post menu\'s glass. A field, a link and selected text keep the browser\'s menu; app chrome shows none.',
  props: [
    { name: 'items', type: 'Array<{ id; label; hint?; onSelect }>', description: 'One row each. hint is the key that runs the same action. An empty list draws no menu.' },
    { name: 'children', type: 'ReactNode', description: 'The target. It sits in a box that takes no space.' },
    { name: 'touch', type: 'boolean', description: 'false: a long press does not open it (a board card, where it would fight the swipe). Default true.' },
    { name: 'label', type: 'string', description: 'The accessible name of the menu.' },
    { name: 'targetKey', type: 'string', description: 'A change closes this menu while keeping its children mounted.' },
    { name: 'onOpenChange', type: '(open: boolean) => void', description: 'Called as it opens and closes.' },
  ],
  usage: '<ContextMenu items={[{ id: "read", label: "Mark unread", hint: "U", onSelect: markUnread }]}><PostCard ... /></ContextMenu>',
  states: [
    { id: 'closed', title: 'Closed: the target alone', frame: 'inline', render: () => <Target open={false} /> },
    { id: 'open', title: 'Open on a right click', frame: 'screen', render: () => <Target open /> },
    { id: 'focus', title: 'Keyboard focus on the target', frame: 'inline', render: () => <Target open={false} />, force: { selector: '[data-slot="ctx-target"]', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Open, reduced motion', frame: 'screen', render: () => <Target open />, reducedMotion: true },
  ],
  reference: ['phone-956-light/feed.png', 'laptop-797-light/feed.png'],
};
export default entry;
