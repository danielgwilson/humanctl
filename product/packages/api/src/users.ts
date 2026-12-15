// Who a request is: a signed-in person (proxy sign-in in the first release) or an agent token.

import { z } from '@hono/zod-openapi';

import { Host } from './common.ts';

export const MeUser = z.object({
  kind: z.literal('user'),
  userId: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  voterId: z.string().nullable().openapi({ description: 'The slug the person answers boards and posts as.' }),
  auth: z.enum(['proxy', 'better-auth']),
}).openapi('MeUser');

export const MeToken = z.object({
  kind: z.literal('token'),
  tokenId: z.string(),
  host: Host,
  scopes: z.array(z.string()),
  auth: z.literal('token'),
}).openapi('MeToken');

export const Me = z.discriminatedUnion('kind', [MeUser, MeToken]).openapi('Me');
export type Me = z.output<typeof Me>;
