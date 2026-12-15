// One replaceable session summary per host, outside the event log.
// Machine names and colors have their own events.

import { createRoute, z } from '@hono/zod-openapi';

import { ErrorBody, Host, IsoTime } from './common.ts';

/** Today's seven machine colors (lib/hub-store.ts:401). */
export const MACHINE_COLORS = ['blue', 'indigo', 'purple', 'pink', 'orange', 'teal', 'brown'] as const;
/** A machine's name fits the post line in 24 characters (lib/hub-store.ts:402). */
export const MACHINE_NAME_MAX = 24;
/** Keep at most 200 sessions per digest. */
export const DIGEST_MAX_SESSIONS = 200;
/** Limit each digest body to 1 MB. */
export const DIGEST_MAX_BYTES = 1024 * 1024;
/** A digest older than three hours shows as stale. */
export const DIGEST_STALE_MS = 3 * 3600e3;

const cut = (n: number) => z.string().transform((s) => (s.length > n ? s.slice(0, n) : s));

/**
 * The machine can report only these session fields. The CLI omits folder names and only
 * attaches prompt excerpts with explicit consent. Trim long strings and ignore unknown fields.
 */
export const DigestSessionIn = z.object({
  harness: cut(32).optional(),
  id: cut(128).optional(),
  repo: cut(128).optional(),
  title: cut(120).optional(),
  state: cut(16).optional(),
  stateReason: cut(120).optional(),
  tier: cut(16).optional(),
  lastActiveMs: z.number().optional(),
  contextPct: z.number().nullable().optional(),
  costUSD: z.number().nullable().optional(),
  model: cut(64).optional(),
}).openapi('DigestSessionIn');

export const DigestPutRequest = z.strictObject({
  sessions: z.array(DigestSessionIn).openapi({ description: `The machine's recent sessions. The first ${DIGEST_MAX_SESSIONS} are kept.` }),
  needsYou: z.number().int().min(0).optional().openapi({ description: 'Sessions waiting on the person. Counted from the sessions when absent.' }),
  working: z.number().int().min(0).optional().openapi({ description: 'Sessions running. Counted from the sessions when absent.' }),
  titles: z.boolean().default(true).openapi({ description: 'False when the machine omitted prompt excerpts and state reasons.' }),
  generatedAt: IsoTime.optional(),
  origin: z.strictObject({
    harness: z.string().max(128).optional(),
    session: z.string().max(128).optional(),
    agent: z.string().max(64).optional(),
  }).optional().openapi({ description: 'Who pushed it. The host comes from the token; no folder or repo is sent.' }),
}).openapi('DigestPutRequest');
export type DigestPutRequest = z.output<typeof DigestPutRequest>;

export const DigestSession = z.object({
  harness: z.string(), id: z.string(), repo: z.string(), title: z.string(),
  state: z.string().openapi({ description: 'need, work, block, done or idle.' }),
  stateReason: z.string(),
  tier: z.string().openapi({ description: 'hot, drifting or archived.' }),
  lastActiveMs: z.number(),
  contextPct: z.number().nullable(),
  costUSD: z.number().nullable(),
  model: z.string().optional(),
  hidden: z.boolean().optional().openapi({ description: 'True for a session from a hidden source. An owner can include these sessions with ?hidden=1.' }),
}).openapi('DigestSession');
export type DigestSession = z.output<typeof DigestSession>;

export const MachineDigest = z.object({
  ts: IsoTime.openapi({ description: 'When the server took the digest.' }),
  needsYou: z.number().int(),
  working: z.number().int(),
  titles: z.boolean(),
  sessions: z.array(DigestSession),
}).openapi('MachineDigest');
export type MachineDigest = z.output<typeof MachineDigest>;

export const MachineView = z.object({
  host: Host,
  name: z.string().nullable().openapi({ description: 'The alias set with machines set; null shows the host name.' }),
  color: z.enum(MACHINE_COLORS).nullable(),
  digest: MachineDigest.nullable().openapi({ description: 'The newest session digest; null when the machine never pushed one.' }),
}).openapi('Machine');
export type MachineView = z.output<typeof MachineView>;

export const MachineList = z.object({
  machines: z.array(MachineView).openapi({ description: 'Every machine that posted, pushed a digest or has a name, by host; never hub or github.' }),
}).openapi('MachineList');

export const MachinePatchRequest = z.strictObject({
  name: z.string().transform((s) => s.replace(/\s+/g, ' ').trim()).refine((s) => s.length <= MACHINE_NAME_MAX, `is over ${MACHINE_NAME_MAX} characters`).optional()
    .openapi({ description: 'The alias every post from this machine shows. An empty string goes back to the host name.' }),
  color: z.union([z.enum(MACHINE_COLORS), z.literal('')]).optional().openapi({ description: `One of ${MACHINE_COLORS.join(', ')}; an empty string goes back to the hashed color.` }),
}).refine((b) => b.name !== undefined || b.color !== undefined, 'give a name, a color, or both').openapi('MachinePatchRequest');

export const DigestPutResponse = z.object({
  ok: z.literal(true), host: Host, ts: IsoTime, sessions: z.number().int(), titles: z.boolean(),
}).openapi('DigestPutResponse');

export const MachinePathParams = z.object({ host: Host.openapi({ param: { name: 'host', in: 'path' } }) });

/** Only the owner can request hidden sessions and machines. Ignore this option for tokens. */
export const MachinesQuery = z.object({
  hidden: z.enum(['0', '1']).optional().openapi({ param: { name: 'hidden', in: 'query' }, description: 'With 1, a person also gets sessions and machines from sources they hid, marked hidden.' }),
});

/** Today's fold of a digest (lib/hub-store.ts:926-950): cut, defaulted, at most 200, counts from the sessions when absent. */
export function foldDigest(req: DigestPutRequest, ts: string): MachineDigest {
  const sessions: DigestSession[] = req.sessions.slice(0, DIGEST_MAX_SESSIONS).map((r) => ({
    harness: r.harness || 'unknown', id: r.id ?? '', repo: r.repo ?? '', title: req.titles ? r.title ?? '' : '',
    state: r.state || 'idle', stateReason: req.titles ? r.stateReason ?? '' : '', tier: r.tier || 'hot',
    // A finite, in-range epoch only: an absurd value would throw inside date formatting on the page.
    lastActiveMs: typeof r.lastActiveMs === 'number' && Number.isFinite(r.lastActiveMs) && Math.abs(r.lastActiveMs) <= 8.64e15 ? r.lastActiveMs : 0,
    contextPct: typeof r.contextPct === 'number' ? r.contextPct : null,
    costUSD: typeof r.costUSD === 'number' ? r.costUSD : null,
    ...(r.model !== undefined ? { model: r.model } : {}),
  }));
  const live = (s: DigestSession): boolean => s.tier !== 'archived';
  return {
    ts,
    needsYou: req.needsYou ?? sessions.filter((s) => s.state === 'need' && live(s)).length,
    working: req.working ?? sessions.filter((s) => s.state === 'work' && live(s)).length,
    titles: req.titles,
    sessions,
  };
}

const json = <T extends z.ZodType>(schema: T, description: string) => ({ content: { 'application/json': { schema } }, description });
const body = <T extends z.ZodType>(schema: T) => ({ body: { content: { 'application/json': { schema } }, required: true } });
const errors = {
  400: json(ErrorBody, 'The request does not fit the schema; errors lists each problem.'),
  401: json(ErrorBody, 'Not signed in: no agent token, and no proxy sign-in.'),
  403: json(ErrorBody, 'Signed in, but this caller may not do this.'),
  426: json(ErrorBody, 'The CLI is too old for this server; the error says what to update.'),
} as const;
// Spreading an object with numeric keys turns them into strings in the type; an intersection keeps them numbers (as routes.ts).
const withErrors = <T extends object>(ok: T): T & typeof errors => Object.assign({}, errors, ok);
type Security = Record<string, string[]>[];
const AGENT: Security = [{ agentToken: [] }];
const EITHER: Security = [{ agentToken: [] }, { proxySignIn: [] }];

export const machineRoutes = {
  machineList: createRoute({
    method: 'get', path: '/api/machines', tags: ['machines'], security: EITHER, summary: 'Machines, their names and their sessions',
    description: "Lists hosts with their aliases, colors and latest session digests. A token needs feed.read and sees its own host. Hidden host rules remove machines. Source rules on a host, repo or harness remove matching sessions from results and counts. The owner can request ?hidden=1 to include these entries with a hidden flag.",
    request: { query: MachinesQuery },
    responses: withErrors({ 200: json(MachineList, 'The machines.') }),
  }),
  machineSet: createRoute({
    method: 'patch', path: '/api/machines/{host}', tags: ['machines'], security: EITHER, summary: "Set a machine's name or color",
    description: 'Set a name or color by supplying that field. An empty value clears the field. The owner can update any machine. A token can update only its own host.',
    request: { params: MachinePathParams, ...body(MachinePatchRequest) },
    responses: withErrors({ 200: json(MachineView, 'The machine as it now stands.') }),
  }),
  digestClear: createRoute({
    method: 'delete', path: '/api/machines/{host}/digest', tags: ['machines'], security: AGENT, summary: "Clear this machine's session digest",
    description: "Deletes the cached summary for the token's host. Stop periodic uploads first to keep it clear.",
    request: { params: MachinePathParams },
    responses: withErrors({ 200: json(z.object({ ok: z.literal(true), host: Host }), 'Cleared.') }),
  }),
  digestPut: createRoute({
    method: 'put', path: '/api/machines/{host}/digest', tags: ['machines'], security: AGENT, summary: "Put this machine's session digest",
    description: "Replaces the cached session digest for the token's host. The digest stays out of the event log. The limit is 1 MB.",
    request: { params: MachinePathParams, ...body(DigestPutRequest) },
    responses: withErrors({ 200: json(DigestPutResponse, 'Stored.'), 413: json(ErrorBody, 'The body is over 1 MB.') }),
  }),
} as const;
