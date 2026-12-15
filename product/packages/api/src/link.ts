// A machine requests a token with humanctl login. Its owner approves the request
// at /link/<code>. The next poll delivers the token. Pending links survive restarts
// and expire after LINK_TTL_S. Each code works once.

import { z } from '@hono/zod-openapi';

import { Host, IsoTime } from './common.ts';
import { DEFAULT_SCOPES } from './tokens.ts';

/** Allow one hour to approve a machine, including time spent restarting the server. */
export const LINK_TTL_S = 3600;
/** How long a link outlives its token's issue, so a poll whose answer was lost gets the same token again. */
export const LINK_GRACE_S = 120;
/** How often the CLI polls. */
export const LINK_POLL_S = 2;
/** New machines receive the default agent scopes. */
export const LINK_SCOPES = DEFAULT_SCOPES;
/** A code: two groups of four from an alphabet without look-alikes (no 0, O, 1, I, L). */
export const LINK_CODE_RE = /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/;

export const LinkCode = z.string().regex(LINK_CODE_RE).openapi({ example: 'KDQX-7HMP' });

export const LinkStartRequest = z.strictObject({
  host: Host.openapi({ description: 'The machine the token will write as.' }),
  label: z.string().trim().min(1).max(64).optional().openapi({ description: 'What the token list calls it; defaults to "<harness> on <host>".' }),
  harness: z.string().trim().min(1).max(32).optional().openapi({ description: 'The agent harness asking (claude-code, codex), shown on the page.' }),
}).openapi('LinkStartRequest');

export const LinkStartResponse = z.object({
  ok: z.literal(true),
  code: LinkCode.openapi({ description: 'Shown on the machine and on the page, to compare.' }),
  url: z.string().openapi({ description: 'The page that allows it: <the site>/link/<code>.' }),
  poll: z.string().openapi({ description: 'The secret this machine polls with; only it can collect the token.' }),
  interval: z.number().int().openapi({ description: 'Seconds between polls.' }),
  expiresIn: z.number().int().openapi({ description: 'Seconds the link waits for an Allow.' }),
}).openapi('LinkStartResponse');

export const LinkPollRequest = z.strictObject({
  poll: z.string().min(1).max(200),
  ack: z.boolean().optional().openapi({ description: 'The machine has stored the token: the link is spent now, not at the end of the grace window.' }),
}).openapi('LinkPollRequest');

export const LinkPollResponse = z.object({
  ok: z.literal(true),
  status: z.enum(['pending', 'denied', 'linked', 'expired']),
  token: z.string().optional().openapi({ description: 'With linked only, once: the next poll finds no link.' }),
  host: Host.optional(),
  scopes: z.array(z.string()).optional(),
}).openapi('LinkPollResponse');

export const LinkView = z.object({
  code: LinkCode,
  host: Host,
  label: z.string(),
  harness: z.string().nullable(),
  scopes: z.array(z.string()),
  status: z.enum(['pending', 'allowed', 'denied', 'expired']),
  createdAt: IsoTime,
  expiresAt: IsoTime,
  from: z.string().nullable().openapi({ description: "Network address that requested the link. Check it before approving a machine, especially if two devices use the same name. On the token listener this can be a private network address." }),
  existing: z.array(z.object({ label: z.string().nullable(), lastUsedAt: IsoTime.nullable() })).openapi({ description: 'The live tokens that already write as this host: Allowing adds another.' }),
}).openapi('LinkView');
export type LinkView = z.output<typeof LinkView>;

export const LinkPathParams = z.object({ code: z.string().max(16).openapi({ param: { name: 'code', in: 'path' } }) });
