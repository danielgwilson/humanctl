// A notice (src/notices.ts, the --notices stream of feed follow) as a Claude Code channel message.
//
// Pinned against https://code.claude.com/docs/en/channels-reference (read 2026-12-07, Claude Code 2.1.337 here):
//   - a channel is an MCP server on stdio that declares capabilities.experimental['claude/channel'] = {};
//   - it pushes `notifications/claude/channel` with params { content: string, meta?: Record<string, string> };
//   - each meta entry becomes an attribute on the <channel source="..."> tag; a key with anything but letters,
//     digits and underscores is silently dropped, so every key here is an identifier.
// Not confirmed: whether the tag's attribute values are escaped by Claude Code; values here are plain tokens
// (ids, kinds, counts), and the words are in content.

import { SafeName } from '@humanctl/api';

import { noticeView, type Notice, type NoticeLine } from '../notices.ts';
import { threadKey } from '../thread-key.ts';

export interface ChannelMessage { content: string; meta: Record<string, string> }

/**
 * The message for a notice, or null when it is not one to push. A reply, an answer, a vote or a board note is the
 * person acting on the item; a reaction alone needs nothing from the session. The notice carries counts and the
 * command that reads the words. Only an exact thread read has a matching reply destination.
 */
export function toChannelMessage(n: Notice, line: NoticeLine): ChannelMessage | null {
  const c = n.counts;
  if (c.replies + c.answers + c.votes + c.notes === 0) return null;
  const key = threadKey(n);
  return {
    content: line.text,
    meta: {
      ...(SafeName.safeParse(n.id).success ? { item: n.id } : {}),
      ...(key && (c.replies || c.answers) ? { thread: key } : {}),
      item_type: noticeView(n).kind,
      from: 'person',
      replies: String(c.replies),
      answers: String(c.answers),
      votes: String(c.votes),
      notes: String(c.notes),
      read: line.read,
      at: n.lastAt,
    },
  };
}
