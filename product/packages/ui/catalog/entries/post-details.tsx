import { PostDetails } from '../../src/blocks/post-details';
import type { CatalogEntry } from '../types';

const ROWS: Array<[string, string]> = [
  ['Unblocks', 'The deposit flow ships this week'],
  ['Why now', 'Classes open Friday'],
  ['Machine', 'Studio (studio-macbook-pro)'],
  ['Kind', 'MacBook Pro'],
  ['Session', '8c1f2a'],
  ['Folder', '~/code/kiln'],
  ['Agent', 'Claude Code'],
];
const wrap = (open: boolean) => () => <div className="px-gutter pb-12">{open ? <OpenDetails /> : <PostDetails rows={ROWS} />}</div>;
function OpenDetails() {
  return <div ref={(el) => el?.querySelector('details')?.setAttribute('open', '')}><PostDetails rows={ROWS} /></div>;
}

const entry: CatalogEntry = {
  item: 'post-details',
  summary: "The open post's Details: why, and where it came from (lib/hub-page.ts:734-741).",
  props: [{ name: 'rows', type: 'Array<[label, value]>', description: 'Unblocks, Why now, If ignored, Why the default, Machine, Kind, Repository, Session, Folder, Agent.' }],
  usage: '<PostDetails rows={rows} />',
  states: [
    { id: 'closed', title: 'Closed', frame: 'column', render: wrap(false) },
    { id: 'open', title: 'Open', frame: 'column', render: wrap(true) },
    { id: 'focus-keys', title: 'Keyboard focus', frame: 'column', render: wrap(false), force: { selector: '[data-slot="post-details"] summary', pseudo: ['focus-visible'] } },
  ],
  reference: ['phone-956-light/item-ask-details.png'],
};
export default entry;
