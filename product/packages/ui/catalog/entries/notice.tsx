import { Notice } from '../../src/ios/notice';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const LIGHT = { title: 'Light page', text: 'This page stopped twice in a row on this device, so it shows the newest 30 posts without motion or blur.', action: { label: 'Load the full page', onPress: noop } };

const entry: CatalogEntry = {
  item: 'notice',
  summary: 'A notice at the top of a list: a bold line, words under it and a button (lib/hub-diag-page.ts:101-104, the light page).',
  props: [
    { name: 'title', type: 'string', description: 'The bold first line.' },
    { name: 'text', type: 'string', description: 'The words under it.' },
    { name: 'verbatim', type: 'boolean', description: 'Keep line breaks and allow text selection for drafts.' },
    { name: 'action', type: '{ label: string; onPress: () => void }', description: 'A button under the words.' },
  ],
  usage: '<Notice title="Light page" text={why} action={{ label: "Load the full page", onPress: leaveLight }} />',
  states: [
    { id: 'light-page', title: 'The light page', frame: 'column', render: () => <div className="pt-12"><Notice {...LIGHT} /></div> },
    { id: 'draft', title: 'Unsent comment', frame: 'column', render: () => <div className="pt-12"><Notice verbatim title="Check the comments before sending this." text={'Keep this curve.\nTry a lighter fill.'} action={{ label: 'Restore as comment', onPress: noop }} /></div> },
    { id: 'focus-keys', title: 'Keyboard focus on its button', frame: 'column', render: () => <div className="pt-12"><Notice {...LIGHT} /></div>, force: { selector: '.notice-action', pseudo: ['focus-visible'] } },
  ],
  reference: [],
};
export default entry;
