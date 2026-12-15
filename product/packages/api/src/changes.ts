// What changed, for an agent: the live stream's `change` events, the inbox, and `feed follow`. Today's change
// (lib/hub-store.ts HubChange) carries its kind, the item it touched, and the person's words: a reply's
// text, an answer's choice and note, Seen on or off, a vote. An agent needs no read after it to know what was said.

import { z } from '@hono/zod-openapi';

import { Host, IsoTime } from './common.ts';

export const ChangeItem = z.object({
  type: z.enum(['post', 'note', 'ask', 'artifact']),
  host: z.string(), workspace: z.string(), id: z.string(),
  session: z.string().optional().openapi({ description: 'The agent session that posted the item: origin.harnessSession, else origin.session. Absent on items posted without one.' }),
  ask: z.literal(true).optional().openapi({ description: "A post with a choices block: today's ask. The type stays post, so ?kind=ask still means the imported asks; the CLI prints it as today's item.type ask." }),
}).openapi('ChangeItem');

export const Change = z.object({
  seq: z.number().int().openapi({ description: 'The event\'s place in the log; the stream\'s event id. Send it back as Last-Event-ID to replay what came after.' }),
  ts: IsoTime,
  kind: z.string().openapi({ description: 'The event type: reply.add, reaction.set, post.answer, ask.answer, post.seen, post.close, ask.close, post.put, artifact.put, vote.set, board_note.set, mark.set; pin.set for a pin added, edited or removed on a card (today a board note).' }),
  human: z.boolean().openapi({ description: 'True when the person did it.' }),
  id: z.string().openapi({ description: 'The event id.' }),
  item: ChangeItem.optional(),
  text: z.string().optional().openapi({ description: "A reply's text (a voice reply's transcript), or an answer's or a close's note." }),
  voice: z.object({ id: z.string(), seconds: z.number() }).optional().openapi({ description: 'A voice reply: the audio is at /api/voice/<id>.' }),
  choice: z.string().optional().openapi({ description: "An answer's choice id." }),
  emoji: z.string().optional().openapi({ description: 'reaction.set: the emoji, with on.' }),
  on: z.boolean().optional().openapi({ description: 'post.seen: false is Mark unread. mark.set and reaction.set: false clears it.' }),
  mark: z.string().optional(),
  until: z.string().optional(),
  status: z.string().optional().openapi({ description: 'post.close and ask.close: withdrawn, expired, closed or deleted.' }),
  vote: z.object({ board: z.string(), card: z.string(), n: z.number().int().optional(), v: z.string().optional(), prev: z.string().optional(), action: z.string().optional(), pin: z.number().int().optional() }).optional()
    .openapi({ description: 'vote.set, board_note.set and pin.set: the board, the card, its number and the answer; action is vote, undo, clear, note or pin (today\'s log actions), and pin the pin\'s number.' }),
}).openapi('Change');
export type Change = z.output<typeof Change>;

export const INBOX_MAX = 500;

export const InboxQuery = z.object({
  since: IsoTime.optional().openapi({ param: { name: 'since', in: 'query' }, description: 'Only what the person did after this time. Pass `now` from the last answer once you acted on everything in it.' }),
  host: Host.optional().openapi({ param: { name: 'host', in: 'query' }, description: "One machine's items. A token always gets its own host's." }),
});

export const InboxResponse = z.object({
  ok: z.literal(true),
  now: IsoTime,
  host: z.string().nullable(),
  since: z.string().nullable(),
  items: z.array(Change).openapi({ description: `What the person did, oldest first: replies, reactions, answers, Seen, marks, board votes and notes. The newest ${INBOX_MAX}.` }),
  truncated: z.boolean(),
}).openapi('Inbox');
export type InboxResponse = z.output<typeof InboxResponse>;
