import { SearchScopes } from '../../src/blocks/search-scopes';
import type { CatalogEntry } from '../types';
import { Controlled, noop } from './kit';

const segments = [
  { id: 'all', label: 'All' },
  { id: 'needs', label: 'Needs you', count: 6 },
  { id: 'saved', label: 'Saved' },
  { id: 'pinned', label: 'Pinned' },
];

const at = (start: string, status?: Parameters<typeof SearchScopes>[0]['status']) => () => (
  <div className="px-gutter pt-4 pb-8">
    <Controlled initial={start}>{(v, set) => <SearchScopes segments={segments} value={v} onChange={set} {...(status ? { status } : {})} />}</Controlled>
  </div>
);

const entry: CatalogEntry = {
  item: 'search-scopes',
  summary: 'The search\'s scopes over the results, All, Needs you, Saved and Pinned, and under them the line that says what the list holds with Show all. A tap on a scope leaves the cursor in the search field.',
  props: [
    { name: 'segments', type: 'Segment[]', description: 'The scopes, Needs you with its count.' },
    { name: 'value', type: 'string', description: 'The scope that is on.' },
    { name: 'onChange', type: '(id: string) => void', description: 'A scope was picked.' },
    { name: 'status', type: 'SearchStatus', description: 'The line: the words, how many shown, saved or pinned, the total and Show all.' },
  ],
  usage: '<SearchScopes segments={scopes} value={scope} onChange={setScope} status={{ term: "radar", shown: 6, total: 195, onShowAll: endSearch }} />',
  states: [
    { id: 'open', title: 'Search open, All', frame: 'column', render: at('all') },
    { id: 'term', title: 'A word typed: “radar” · 6 posts · Show all 195', frame: 'column', render: at('all', { term: 'radar', shown: 6, total: 195, onShowAll: noop }) },
    { id: 'saved', title: 'Saved: 3 saved posts', frame: 'column', render: at('saved', { shown: 3, scope: 'saved', total: 195, onShowAll: noop }) },
    { id: 'focus', title: 'Keyboard focus on Show all', frame: 'column', render: at('all', { term: 'radar', shown: 6, total: 195, onShowAll: noop }), force: { selector: '[data-slot="search-scopes"] p button', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: at('needs'), reducedMotion: true },
  ],
  reference: ['phone-956-light/search-open.png', 'phone-800-light/search-term.png', 'phone-956-light/search-saved.png', 'laptop-797-light/search-term.png'],
};
export default entry;
