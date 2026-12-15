// Hide a source by harness, repository or host, or hide an individual item or board.
// The page requests ?hidden=1 only when the owner chooses to view hidden content.

import { z } from '@hono/zod-openapi';

const Field = z.string().trim().min(1).max(128);
export const HideMatch = z.object({
  harness: Field.optional(), repo: Field.optional(), host: Field.optional(),
}).openapi('HideMatch', { description: 'A source: every field given must match. repo also matches the project the page shows.' });
export type HideMatch = z.output<typeof HideMatch>;

const hidden = z.boolean().default(true).openapi({ description: 'false shows it again (removes the rule, or marks the item or board shown).' });

export const HideRequest = z.discriminatedUnion('scope', [
  z.strictObject({ scope: z.literal('source'), match: HideMatch, hidden }),
  z.strictObject({ scope: z.literal('item'), type: z.enum(['post', 'note', 'ask', 'artifact']), host: z.string().min(1).max(64), workspace: z.string().min(1).max(128), id: z.string().min(1).max(128), hidden }),
  z.strictObject({ scope: z.literal('board'), boardId: z.string().min(1).max(100), hidden }),
]).openapi('HideRequest');
export type HideRequest = z.output<typeof HideRequest>;

export const HiddenSummary = z.object({
  showing: z.boolean().openapi({ description: 'The answer was asked with ?hidden=1, so it carries hidden things, each flagged hidden.' }),
  count: z.number().int().openapi({ description: 'Hidden items in the feed.' }),
  needsYou: z.number().int().openapi({ description: 'Hidden items that wait on the person, snoozed ones included.' }),
  boards: z.number().int().openapi({ description: 'Hidden boards.' }),
  rules: z.array(HideMatch).openapi({ description: 'The rules on sources; empty unless showing.' }),
}).openapi('HiddenSummary');
export type HiddenSummary = z.output<typeof HiddenSummary>;

export const HiddenList = z.object({
  sources: z.array(z.object({ key: z.string(), match: HideMatch, at: z.string(), posts: z.number().int(), boards: z.number().int() })),
  items: z.array(z.object({ type: z.enum(['post', 'note', 'ask']), host: z.string(), workspace: z.string(), id: z.string(), title: z.string(), project: z.string().nullable(), at: z.string() })),
  boards: z.array(z.object({ boardId: z.string(), title: z.string() })),
}).openapi('HiddenList', { description: 'Each rule with what it hides now; then items and boards hidden one by one (by their own mark, no rule on their source).' });
export type HiddenList = z.output<typeof HiddenList>;

export const HiddenResponse = z.object({ ok: z.literal(true), hidden: HiddenSummary, list: HiddenList }).openapi('Hidden');
export const HideResponse = z.object({
  ok: z.literal(true), hidden: HiddenSummary,
  note: z.string().optional().openapi({ description: "A token's show that a rule it set still blocks: which rule, and how to lift it." }),
}).openapi('HideResponse');

/** ?hidden=1: the person asks for hidden things too. A token's ?hidden=1 is ignored. */
export const HiddenQuery = z.object({
  hidden: z.enum(['0', '1']).optional().openapi({ param: { name: 'hidden', in: 'query' }, description: '1 includes hidden things, flagged hidden (a person only).' }),
});

// ---- the lock (LOCK rows; today lib/hub-lock-routes.ts) ----

export const LockInfo = z.object({
  on: z.boolean().openapi({ description: 'At least one passkey guards showing hidden things.' }),
  here: z.number().int().openapi({ description: 'Passkeys made for the host this request came to.' }),
  total: z.number().int(),
  can: z.boolean().openapi({ description: 'This address can ask for a passkey: a host name, not an IP address.' }),
  rpId: z.string(),
  allow: z.array(z.string()).openapi({ description: 'Credential ids made for this host.' }),
  devices: z.array(z.string()).openapi({ description: 'The label of every passkey, such as "iPhone · Safari".' }),
  challenge: z.string().openapi({ description: 'A challenge to sign to unlock; empty while the lock is off or on an address.' }),
  setup: z.string().openapi({ description: 'A challenge for a new passkey: while the lock is off, or with a live unlock token.' }),
}).openapi('HiddenLock');
export type LockInfo = z.output<typeof LockInfo>;

const B64u = z.string().max(8192);
/** A navigator.credentials.create() answer, base64url fields, and the device's label. */
export const LockCreateAnswer = z.looseObject({ id: B64u, clientDataJSON: B64u, attestationObject: B64u, label: z.string().max(80).optional() }).openapi('LockCreateAnswer');
/** A navigator.credentials.get() answer, base64url fields. */
export const LockGetAnswer = z.looseObject({ id: B64u, clientDataJSON: B64u, authenticatorData: B64u, signature: B64u }).openapi('LockGetAnswer');

export const LockInfoResponse = z.object({ ok: z.literal(true), lock: LockInfo }).openapi('HiddenLockInfo');
export const LockSetupResponse = z.object({ ok: z.literal(true), pass: z.string().openapi({ description: 'An unlock token for x-humanctl-unlock.' }), label: z.string(), lock: LockInfo }).openapi('HiddenLockSetup');
export const LockUnlockResponse = z.object({ ok: z.literal(true), pass: z.string().openapi({ description: 'An unlock token for x-humanctl-unlock: 5 min idle, 8 h at most.' }) }).openapi('HiddenLockUnlock');
