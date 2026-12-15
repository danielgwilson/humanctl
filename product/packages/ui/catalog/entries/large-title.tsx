import { LargeTitle } from '../../src/ios/large-title';
import { IconButton } from '../../src/primitives/icon-button';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const actions = <IconButton variant="header" glyph="more" label="More" menu onClick={noop} />;

const entry: CatalogEntry = {
  item: 'large-title',
  summary: 'The large title at the top of a tab, the date line over it with the tinted needs-you count, and round buttons beside it.',
  props: [
    { name: 'title', type: 'string', description: '"Sunday evening".' },
    { name: 'meta', type: 'string[]', description: 'The line over the title, joined with middle dots. Left out, with no count, narrow or after, no line is drawn.' },
    { name: 'count', type: '{ label, pressed, onPress }', description: 'The tinted count; a button that narrows the feed.' },
    { name: 'after', type: 'string', description: 'Plain words after the count, such as "offline".' },
    { name: 'narrow', type: '{ before, name, hue?, glyph?, after? }', description: 'What the feed is narrowed to: " in " + a project, " from " + a machine, " by " + an agent, in its color.' },
    { name: 'actions', type: 'ReactNode', description: 'Header IconButtons beside the title.' },
    { name: 'id', type: 'string', description: 'The heading\'s id, to name the region.' },
  ],
  usage: '<LargeTitle title="Sunday evening" meta={["Nov 29", "195 posts"]} count={{ label: "6 need you", pressed: false, onPress: narrow }} actions={<IconButton variant="header" glyph="gear" label="Settings" onClick={openSettings} />} />',
  states: [
    { id: 'at-rest', title: 'At rest: the title and the "..." button, no line', frame: 'column', render: () => <LargeTitle title="Sunday evening" actions={actions} /> },
    { id: 'default', title: 'Feed with the count and two buttons', frame: 'column', render: () => <LargeTitle title="Sunday evening" meta={['Nov 29', '195 posts']} count={{ label: '6 need you', pressed: false, onPress: noop }} actions={actions} /> },
    { id: 'narrowed', title: 'Narrowed to needs you', frame: 'column', render: () => <LargeTitle title="Sunday evening" meta={['Nov 29', '6 need you']} count={{ label: 'Show all 195', pressed: true, onPress: noop }} actions={actions} /> },
    { id: 'narrow-project', title: 'Narrowed to a project', frame: 'column', render: () => <LargeTitle title="Sunday evening" meta={['Nov 29', '3 posts']} narrow={{ before: ' in ', name: 'orchard', hue: 'teal' }} count={{ label: 'Show all 11', pressed: true, onPress: noop }} actions={actions} /> },
    { id: 'narrow-machine', title: 'Narrowed to a machine', frame: 'column', render: () => <LargeTitle title="Sunday evening" meta={['Nov 29', '8 posts']} narrow={{ before: ' from ', name: 'Studio', hue: 'indigo', glyph: 'laptop' }} count={{ label: 'Show all 11', pressed: true, onPress: noop }} actions={actions} /> },
    { id: 'narrow-agent', title: 'Narrowed to an agent', frame: 'column', render: () => <LargeTitle title="Sunday evening" meta={['Nov 29', '2 posts']} narrow={{ before: ' by ', name: 'Codex', after: ' in switchyard' }} count={{ label: 'Show all 11', pressed: true, onPress: noop }} actions={actions} /> },
    { id: 'nothing', title: 'Nothing needs you', frame: 'column', render: () => <LargeTitle title="Sunday evening" meta={['Nov 29', '0 posts', 'nothing needs you']} actions={<IconButton variant="header" glyph="more" label="More" menu onClick={noop} />} /> },
    { id: 'loading', title: 'Loading', frame: 'column', render: () => <LargeTitle title="Taste" meta={['Loading']} actions={<IconButton variant="header" glyph="more" label="More" menu onClick={noop} />} /> },
    { id: 'offline', title: 'Offline', frame: 'column', render: () => <LargeTitle title="Sunday evening" meta={['Nov 29', '195 posts']} count={{ label: '6 need you', pressed: false, onPress: noop }} after="offline" actions={actions} /> },
    { id: 'long', title: 'A long title wraps beside the buttons', frame: 'column', render: () => <LargeTitle title="Wednesday afternoon in the studio" meta={['Nov 26', '12 posts']} actions={actions} /> },
    { id: 'focus', title: 'Count with keyboard focus', frame: 'column', render: () => <LargeTitle title="Sunday evening" meta={['Nov 29', '195 posts']} count={{ label: '6 need you', pressed: false, onPress: noop }} actions={actions} />, force: { selector: '[data-slot="large-title"] p button', pseudo: ['focus-visible'] } },
  ],
  reference: ['phone-956-light/feed-top.png', 'phone-956-light/feed-needs-you.png', 'phone-956-light/feed-narrow-project.png', 'phone-956-light/feed-narrow-machine.png', 'phone-956-light/feed-narrow-agent.png', 'phone-956-light/feed-empty.png', 'phone-956-light/offline.png', 'laptop-797-light/feed-top.png'],
};
export default entry;
