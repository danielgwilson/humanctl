// Agent tokens (D-6): `hct_` plus 48 hex, stored as sha256, scopes held on the
// server row and changed there without a reissue.

import { z } from '@hono/zod-openapi';

import { Host, IsoTime } from './common.ts';

/**
 * What a token may do, always only for its own host:
 *   post          put posts
 *   board.put     put boards
 *   answers.read  read and wait for answers to its posts and votes on its boards
 *   feed.read     read the feed of its host
 *   legacy:all    today's power, given to imported tokens until narrowed: all of the above
 */
export const SCOPES = ['post', 'board.put', 'answers.read', 'feed.read', 'legacy:all'] as const;
export const Scope = z.enum(SCOPES).openapi('Scope');
export type Scope = z.output<typeof Scope>;
/** Default scopes allow agents to post, publish boards and read answers and Feed items on their own host. */
export const DEFAULT_SCOPES: Scope[] = ['post', 'board.put', 'answers.read', 'feed.read'];

export const TOKEN_RE = /^hct_[0-9a-f]{48}$/;

export const TokenIssueRequest = z.strictObject({
  host: Host.openapi({ description: 'The machine the token writes as. Every post and board it puts carries this host.' }),
  label: z.string().max(64).optional(),
  scopes: z.array(Scope).min(1).optional().openapi({ description: `Defaults to ${DEFAULT_SCOPES.join(', ')}.` }),
}).openapi('TokenIssueRequest');

export const TokenView = z.object({
  tokenId: z.string(),
  prefix: z.string().openapi({ description: 'The first 10 characters, for listing and revoking.' }),
  host: Host,
  label: z.string().nullable(),
  scopes: z.array(z.string()),
  createdAt: IsoTime,
  revokedAt: IsoTime.nullable(),
  lastUsedAt: IsoTime.nullable().openapi({ description: 'The newest of its last write in the log and its last request since the server started; null when neither.' }),
}).openapi('Token');
export type TokenView = z.output<typeof TokenView>;

export const TokenIssued = TokenView.extend({
  token: z.string().openapi({ description: 'Shown once. The server keeps only its sha256.' }),
}).openapi('TokenIssued');

export const TokenScopesRequest = z.strictObject({ scopes: z.array(Scope).min(1) }).openapi('TokenScopesRequest');
export const TokenList = z.object({ tokens: z.array(TokenView) }).openapi('TokenList');
