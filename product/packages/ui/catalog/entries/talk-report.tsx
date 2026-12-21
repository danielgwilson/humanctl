import type { ReactElement } from 'react';
import { TalkReport } from '../../src/blocks/talk-report';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const at = (node: ReactElement): ReactElement => <div className="flex flex-col pt-12">{node}</div>;

const entry: CatalogEntry = {
  item: 'talk-report',
  summary: 'A status message below the board progress line shows whether the server saved the recording and added comments. The action opens the first affected card or retries an upload.',
  props: [
    { name: 'tone', type: "'busy' | 'ok' | 'warn' | 'note'", description: 'Red title for `warn`.' },
    { name: 'title', type: 'string', description: 'What happened.' },
    { name: 'text', type: 'string', description: 'What was kept and what to do.' },
    { name: 'action', type: '{ label: string; onPress: () => void }', description: 'One thing to do.' },
    { name: 'onClose', type: '() => void', description: 'Dismiss the message. Omit while recording.' },
  ],
  usage: '<TalkReport tone="ok" title="Words are on 2 cards" text={words} action={{ label: "See the comment", onPress: open }} onClose={close} />',
  states: [
    { id: 'recording-audio-only', title: 'Recording with no transcriber', frame: 'column', render: () => at(<TalkReport tone="warn" title="Recording audio only" text="This server does not turn speech into words, so no comments will be added. You will see what was kept after you stop." />) },
    { id: 'processing', title: 'Working on the words', frame: 'column', render: () => at(<TalkReport tone="busy" title="Working on your words" text="Your recording arrived. The words are not on the cards yet." onClose={noop} />) },
    { id: 'words', title: 'Words reached cards', frame: 'column', render: () => at(<TalkReport tone="ok" title="Words are on 2 cards" text="Each is that card's comment (#2, #3). The audio is kept." action={{ label: 'See the comment on #2', onPress: noop }} onClose={noop} />) },
    { id: 'audio', title: 'Audio only', frame: 'column', render: () => at(<TalkReport tone="warn" title="Audio kept, no words" text="This server does not turn speech into words, or the words found no free card. Typed comments stay as you wrote them." onClose={noop} />) },
    { id: 'silent', title: 'Silence', frame: 'column', render: () => at(<TalkReport tone="warn" title="No speech heard" text="The recording was silent, so nothing was kept. Check the microphone and record again." onClose={noop} />) },
    { id: 'failed', title: 'Processing failed', frame: 'column', render: () => at(<TalkReport tone="warn" title="Could not process the recording" text="The server could not finish it. The audio is kept. Record again to try once more." onClose={noop} />) },
    { id: 'unsent', title: 'Not sent yet', frame: 'column', render: () => at(<TalkReport tone="warn" title="Recording not sent yet" text="The connection dropped. This page keeps the audio and sends it when it can. Keep this page open." action={{ label: 'Send now', onPress: noop }} />) },
    { id: 'refused', title: 'Refused', frame: 'column', render: () => at(<TalkReport tone="warn" title="Recording not kept" text="The server refused the recording. Nothing was saved. Record again." onClose={noop} />) },
    { id: 'focus-keys', title: 'Keyboard focus on its button', frame: 'column', render: () => at(<TalkReport tone="ok" title="Words are on 1 card" text="Each is that card's comment (#2). The audio is kept." action={{ label: 'See the comment on #2', onPress: noop }} onClose={noop} />), force: { selector: '.talk-report-action', pseudo: ['focus-visible'] } },
  ],
  reference: [],
};
export default entry;
