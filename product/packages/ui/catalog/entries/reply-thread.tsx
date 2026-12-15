import { ReplyThread, type ThreadReply } from '../../src/blocks/reply-thread';
import { Reactions } from '../../src/blocks/reactions';
import type { CatalogEntry } from '../types';
import { bookingFlow } from '../fixtures/feed';
import { noop } from './kit';
import { VoiceNote } from '../../src/blocks/voice-note';

const PEAKS = '5tqvtrurre6665rtart7666srstmolkrn87qtrpmkhhrqabg';

// The thread of the reference capture's booking post (item-thread-end.png), text replies only.
const replies: ThreadReply[] = [
  { id: 'r1', from: 'agent', text: 'The seat map is drawn from the studio floor plan, so wheel 7 sits by the window as it does in the room.', time: { label: '6:24 PM', iso: '2026-11-30T02:24:00.000Z' } },
  { id: 'r2', from: 'human', text: 'Love the seat map. Can the deposit line say it comes off the class price?', time: { label: '6:26 PM', iso: '2026-11-30T02:26:00.000Z' } },
  { id: 'r3', from: 'agent', text: 'Yes. It now reads "$25 now, taken off the class price". Preview at https://kiln.example.test/booking', time: { label: '6:29 PM', iso: '2026-11-30T02:29:00.000Z' } },
];
const rx = [
  { emoji: '❤️', count: 1, mine: true },
  { emoji: '👍', count: 1, mine: false },
];

const entry: CatalogEntry = {
  item: 'reply-thread',
  summary: 'A thin line separates the post from its replies. Agent replies appear on the left with a tile, name and time. Your replies appear in tinted bubbles on the right with the time below. Pending text replies appear dimmed with “Sending”.',
  props: [
    { name: 'replies', type: 'ThreadReply[]', description: 'id, from (human or agent), name, text and time, oldest first.' },
    { name: 'onMenuOpenChange', type: '(open: boolean) => void', description: 'Called when a reply menu opens or closes.' },
    { name: 'author', type: 'PostAuthor', description: 'The post\'s sender: the tile and name beside an agent\'s reply.' },
    { name: 'sending', type: 'string | { voice: ReactNode }', description: 'Your pending text reply shows “Sending”. A pending voice note shows “Transcribing”.' },
  ],
  usage: '<ReplyThread replies={post.replies} author={post.author} sending={pending} />',
  states: [
    { id: 'thread', title: 'Two agent replies and one of yours below the reactions', frame: 'column', render: () => (
      <>
        <Reactions variant="thread" reactions={rx} onReact={noop} onAddReaction={noop} />
        <ReplyThread replies={replies} author={bookingFlow.author} />
      </>
    ) },
    { id: 'voice', title: 'Voice replies with and without a transcript', frame: 'column', render: () => (
      <ReplyThread
        author={bookingFlow.author}
        replies={[
          replies[0]!,
          { id: 'v1', from: 'human', text: 'Ship it, and keep the seat map.', voice: <VoiceNote peaks={PEAKS} seconds={7} transcript="Ship it, and keep the seat map." playing={false} progress={0} onToggle={noop} onSeek={noop} />, time: { label: '6:31 PM', iso: '2026-11-30T02:31:00.000Z' } },
          { id: 'v2', from: 'human', text: '', voice: <VoiceNote peaks={PEAKS} seconds={64} transcript="" playing={false} progress={0} onToggle={noop} onSeek={noop} />, time: { label: '6:33 PM', iso: '2026-11-30T02:33:00.000Z' } },
        ]}
      />
    ) },
    { id: 'voice-sending', title: 'A voice note on its way: Transcribing', frame: 'column', render: () => <ReplyThread replies={replies.slice(0, 1)} author={bookingFlow.author} sending={{ voice: <VoiceNote peaks={PEAKS} seconds={7} transcript="" pending playing={false} progress={0} onToggle={noop} onSeek={noop} /> }} /> },
    { id: 'sending', title: 'Your reply while sending', frame: 'column', render: () => <ReplyThread replies={replies.slice(0, 1)} author={bookingFlow.author} sending="Keep the map, drop the banner." /> },
    { id: 'long', title: 'A long reply and a long name', frame: 'column', render: () => (
      <ReplyThread
        author={bookingFlow.author}
        replies={[
          { id: 'l1', from: 'agent', name: 'Claude Code on the build box with a long session name', text: 'Pricing, the seat map, the confirmation email and the reminder text all changed. The email now says the deposit comes off the class price, and the reminder goes out 48 hours before so a refund is still possible.', time: { label: 'Yesterday', iso: '2026-11-29T02:24:00.000Z' } },
          { id: 'l2', from: 'human', text: 'ok', time: { label: 'Now', iso: '2026-11-30T02:40:00.000Z' } },
        ]}
      />
    ) },
    { id: 'focus', title: 'Keyboard focus on a link in a reply', frame: 'column', render: () => <ReplyThread replies={replies} author={bookingFlow.author} />, force: { selector: '[data-slot="reply-thread"] a', pseudo: ['focus-visible'] } },
  ],
  reference: ['phone-956-light/item-thread-end.png', 'phone-956-light/reply-sending.png'],
};
export default entry;
