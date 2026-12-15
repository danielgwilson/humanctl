// Shapes every route shares: ids, an item's address, errors.

import { z } from '@hono/zod-openapi';

/** Today's safe name for ids: a letter or digit first, then letters, digits, dot, dash, underscore. */
export const SafeName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/, 'must start with a letter or digit and hold only letters, digits, dot, dash or underscore (up to 128)');
export const Host = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/, 'must be a lowercase host name').openapi({ example: 'macbook' });
export const Workspace = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/, 'must be a lowercase workspace name').openapi({ example: 'sample-project' });
export const BoardId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/, 'must start with a letter or digit and hold only letters, digits, dot, dash or underscore (up to 100)').openapi({ example: 'rebuild-confirm' });
export const CardId = z.string().regex(/^[A-Za-z0-9_\-.~:@+]{1,200}$/, 'is not a card id').openapi({ example: 'c1' });
export const IsoTime = z.string().openapi({ example: '2026-12-02T09:00:00.000Z' });

/** The sender's context, as today's origin: everything optional, host and workspace come from the token and the path. */
export const OriginIn = z.strictObject({
  harness: z.string().max(128).optional(),
  session: z.string().max(128).optional(),
  harnessSession: z.string().max(128).optional().openapi({ description: "The agent harness's own session id (CLAUDE_CODE_SESSION_ID or CODEX_THREAD_ID). It only says which session posted; --status done does not settle by it, only by `session`." }),
  cwd: z.string().max(512).optional(),
  repo: z.string().max(128).optional(),
  agent: z.string().max(64).optional(),
  project: z.string().max(64).optional().openapi({ description: "The project the sender names (today's --project or HUMANCTL_PROJECT); the page shows it in place of the repository." }),
}).openapi('Origin');
export type OriginIn = z.output<typeof OriginIn>;

export const ErrorBody = z.object({
  ok: z.literal(false),
  error: z.string().openapi({ description: 'One line that says what went wrong and what to do.' }),
  errors: z.array(z.string()).optional().openapi({ description: 'Each problem with a request body, with where it is.' }),
  hidden: z.boolean().optional().openapi({ description: 'True when the item or board exists and the person has hidden it.' }),
  locked: z.boolean().optional().openapi({ description: 'True on a 401 from the Hidden lock: this browser holds no live unlock token.' }),
}).openapi('Error');
export type ErrorBody = z.output<typeof ErrorBody>;

/** Turns a Zod error into lines a person or an agent can act on. */
export function issueList(error: z.ZodError): string[] {
  return error.issues.map((i) => `${i.path.map(String).join('.') || 'body'}: ${i.message}`);
}
