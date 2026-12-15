// The TypeScript client for the API, used by the CLI. Each call takes its
// path, method and response schema from the route definitions (routes.ts), so
// the client and the server read one contract, and every response is checked
// against its schema before the caller sees it. Every request carries the
// version header (version.ts).

import type { z } from '@hono/zod-openapi';

import { type ArtifactPutRequest } from './artifacts.ts';
import { boardFileRoutes, type BoardFilePutRequest } from './board-files.ts';
import { type BoardMetaIn, type BoardSpec } from './boards.ts';
import { type OriginIn } from './common.ts';
import { type HideRequest } from './hidden.ts';
import { ErrorBody } from './common.ts';
import { type PostPutRequest } from './posts.ts';
import { machineRoutes, type DigestPutRequest } from './machines.ts';
import { routes } from './routes.ts';
import { readSse, type SseMessage } from './sse.ts';
import { CLIENT_HEADER, clientHeader } from './version.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly errors: string[];
  readonly body: unknown;
  constructor(status: number, message: string, errors: string[] = [], body: unknown = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
    this.body = body;
  }
}

export interface ClientOptions { server: string; token?: string | undefined; fetch?: typeof fetch; clientHeader?: string }

type Route = { method: string; path: string };
type Params = Record<string, string>;
const fill = (p: string, params: Params): string => p.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(params[k] ?? ''));
const schemaOf = <S extends z.ZodType>(r: { responses: Record<number, unknown> }, status: number): S =>
  ((r.responses[status] as { content: { 'application/json': { schema: S } } }).content['application/json'].schema);

type ItemKind = 'post' | 'note' | 'ask';
const kindQuery = (kind: ItemKind): { query?: Params } => (kind === 'post' ? {} : { query: { kind } });

export function createClient(opts: ClientOptions) {
  const base = opts.server.replace(/\/+$/, '');
  const f = opts.fetch ?? fetch;
  const headers = (extra: Record<string, string> = {}): Record<string, string> => ({
    [CLIENT_HEADER]: opts.clientHeader ?? clientHeader(),
    ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    ...extra,
  });

  async function send(route: Route, params: Params, init: { query?: Params; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal } = {}): Promise<Response> {
    const qs = init.query && Object.keys(init.query).length ? `?${new URLSearchParams(init.query).toString()}` : '';
    const res = await f(`${base}${fill(route.path, params)}${qs}`, {
      redirect: 'error',
      method: route.method.toUpperCase(),
      headers: headers({ ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}), ...init.headers }),
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      ...(init.signal ? { signal: init.signal } : {}),
    });
    if (res.ok) return res;
    const text = await res.text();
    let parsed: unknown = null;
    try { parsed = JSON.parse(text); } catch { /* not JSON */ }
    const e = ErrorBody.safeParse(parsed);
    throw new ApiError(res.status, e.success ? e.data.error : `HTTP ${res.status} from ${base}`, e.success ? (e.data.errors ?? []) : [], parsed);
  }

  async function call<S extends z.ZodType>(route: Route & { responses: Record<number, unknown> }, params: Params, init: Parameters<typeof send>[2] = {}): Promise<z.output<S>> {
    const res = await send(route, params, init);
    if (!route.responses[res.status]) throw new ApiError(res.status, `HTTP ${res.status} is not a response this route declares`);
    return schemaOf<S>(route, res.status).parse(await res.json());
  }

  async function* events(route: Route, params: Params, query: Params, signal?: AbortSignal, onBytes?: () => void): AsyncGenerator<SseMessage> {
    const res = await send(route, params, { query, headers: { accept: 'text/event-stream' }, ...(signal ? { signal } : {}) });
    if (!res.body) return;
    yield* readSse(res.body, onBytes);
  }

  return {
    linkStart: (body: { host: string; label?: string; harness?: string }) =>
      call<typeof routes.linkStart.responses[200]['content']['application/json']['schema']>(routes.linkStart, {}, { body }),
    linkPoll: (poll: string, ack = false) =>
      call<typeof routes.linkPoll.responses[200]['content']['application/json']['schema']>(routes.linkPoll, {}, { body: { poll, ...(ack ? { ack } : {}) } }),
    meTokenRevoke: () => call<typeof routes.meTokenRevoke.responses[200]['content']['application/json']['schema']>(routes.meTokenRevoke, {}),
    me: () => call<typeof routes.me.responses[200]['content']['application/json']['schema']>(routes.me, {}),
    putPost: (host: string, workspace: string, postId: string, req: PostPutRequest, idempotencyKey?: string) =>
      call<typeof routes.postPut.responses[200]['content']['application/json']['schema']>(routes.postPut, { host, workspace, postId }, { body: req, headers: idempotencyKey ? { 'idempotency-key': idempotencyKey } : {} }),
    putArtifact: (host: string, workspace: string, artifactId: string, req: ArtifactPutRequest, idempotencyKey?: string) =>
      call<typeof routes.artifactPut.responses[200]['content']['application/json']['schema']>(routes.artifactPut, { host, workspace, artifactId }, { body: req, headers: idempotencyKey ? { 'idempotency-key': idempotencyKey } : {} }),
    findPost: (host: string, postId: string) =>
      call<typeof routes.postFind.responses[200]['content']['application/json']['schema']>(routes.postFind, { host, postId }),
    getPost: (host: string, workspace: string, postId: string, kind: ItemKind = 'post') =>
      call<typeof routes.postGet.responses[200]['content']['application/json']['schema']>(routes.postGet, { host, workspace, postId }, kindQuery(kind)),
    putBoard: (boardId: string, spec: BoardSpec, idempotencyKey?: string, from: { origin?: OriginIn; workspace?: string; files?: Record<string, string> } = {}) =>
      call<typeof routes.boardPut.responses[200]['content']['application/json']['schema']>(routes.boardPut, { boardId }, { body: { spec, ...(from.origin ? { origin: from.origin } : {}), ...(from.workspace ? { workspace: from.workspace } : {}), ...(from.files ? { files: from.files } : {}) }, headers: idempotencyKey ? { 'idempotency-key': idempotencyKey } : {} }),
    boardMeta: (boardId: string, req: BoardMetaIn, idempotencyKey?: string) =>
      call<typeof routes.boardMeta.responses[200]['content']['application/json']['schema']>(routes.boardMeta, { boardId }, { body: req, headers: idempotencyKey ? { 'idempotency-key': idempotencyKey } : {} }),
    tasteProfile: () => call<typeof routes.tasteProfile.responses[200]['content']['application/json']['schema']>(routes.tasteProfile, {}),
    tasteExport: (opts: { project?: string; agent?: string; since?: string; hidden?: boolean } = {}) =>
      call<typeof routes.tasteExport.responses[200]['content']['application/json']['schema']>(routes.tasteExport, {}, { query: { ...(opts.project ? { project: opts.project } : {}), ...(opts.agent ? { agent: opts.agent } : {}), ...(opts.since ? { since: opts.since } : {}), ...(opts.hidden ? { hidden: '1' } : {}) } }),
    tasteQueue: (opts: { limit?: number; hidden?: boolean } = {}) =>
      call<typeof routes.tasteQueue.responses[200]['content']['application/json']['schema']>(routes.tasteQueue, {}, { query: { ...(opts.limit !== undefined ? { limit: String(opts.limit) } : {}), ...(opts.hidden ? { hidden: '1' } : {}) } }),
    boardScore: (boardId: string, opts: { cards?: boolean; hidden?: boolean } = {}) =>
      call<typeof routes.boardScore.responses[200]['content']['application/json']['schema']>(routes.boardScore, { boardId }, { query: { ...(opts.cards ? { cards: '1' } : {}), ...(opts.hidden ? { hidden: '1' } : {}) } }),
    putBoardFile: (boardId: string, req: BoardFilePutRequest, idempotencyKey?: string) =>
      call<typeof boardFileRoutes.boardFilePut.responses[200]['content']['application/json']['schema']>(boardFileRoutes.boardFilePut, { boardId }, { body: req, headers: idempotencyKey ? { 'idempotency-key': idempotencyKey } : {} }),
    getBoard: (boardId: string) => call<typeof routes.boardGet.responses[200]['content']['application/json']['schema']>(routes.boardGet, { boardId }),
    votes: (boardId: string) => call<typeof routes.votes.responses[200]['content']['application/json']['schema']>(routes.votes, { boardId }),
    voteStream: (boardId: string, card?: string, signal?: AbortSignal) => events(routes.voteStream, { boardId }, card ? { card } : {}, signal),
    answerStream: (host: string, workspace: string, postId: string, signal?: AbortSignal, kind: ItemKind = 'post') => events(routes.postAnswerStream, { host, workspace, postId }, kind === 'post' ? {} : { kind }, signal),
    machines: () => call<typeof machineRoutes.machineList.responses[200]['content']['application/json']['schema']>(machineRoutes.machineList, {}),
    hidden: () => call<typeof routes.hiddenGet.responses[200]['content']['application/json']['schema']>(routes.hiddenGet, {}),
    hide: (req: HideRequest) => call<typeof routes.hiddenSet.responses[200]['content']['application/json']['schema']>(routes.hiddenSet, {}, { body: req }),
    setMachine: (host: string, req: { name?: string; color?: string }) => call<typeof machineRoutes.machineSet.responses[200]['content']['application/json']['schema']>(machineRoutes.machineSet, { host }, { body: req }),
    clearDigest: (host: string) => call<typeof machineRoutes.digestClear.responses[200]['content']['application/json']['schema']>(machineRoutes.digestClear, { host }),
    putDigest: (host: string, req: DigestPutRequest) => call<typeof machineRoutes.digestPut.responses[200]['content']['application/json']['schema']>(machineRoutes.digestPut, { host }, { body: req }),
    reply: (host: string, workspace: string, postId: string, text: string, name?: string, kind: ItemKind = 'post') =>
      call<typeof routes.postReply.responses[200]['content']['application/json']['schema']>(routes.postReply, { host, workspace, postId }, { body: { text, ...(name ? { name } : {}) }, ...kindQuery(kind) }),
    repliesStream: (host: string, workspace: string, postId: string, after?: string, signal?: AbortSignal, kind: ItemKind = 'post') =>
      events(routes.postRepliesStream, { host, workspace, postId }, { ...(after ? { after } : {}), ...(kind !== 'post' ? { kind } : {}) }, signal),
    close: (host: string, workspace: string, postId: string, req: { status?: 'withdrawn' | 'expired' | 'deleted'; proceededWith?: string; note?: string }, kind: ItemKind = 'post') =>
      call<typeof routes.postClose.responses[200]['content']['application/json']['schema']>(routes.postClose, { host, workspace, postId }, { body: req, ...kindQuery(kind) }),
    mark: (host: string, workspace: string, postId: string, req: { mark: 'saved' | 'pinned' | 'snoozed'; on?: boolean; until?: string }, kind: ItemKind = 'post') =>
      call<typeof routes.markSet.responses[200]['content']['application/json']['schema']>(routes.markSet, { host, workspace, postId }, { body: req, ...kindQuery(kind) }),
    feed: (query: { limit?: number; before?: string } = {}) =>
      call<typeof routes.feed.responses[200]['content']['application/json']['schema']>(routes.feed, {}, { query: Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])) }),
    inbox: (query: { since?: string; host?: string } = {}) =>
      call<typeof routes.inbox.responses[200]['content']['application/json']['schema']>(routes.inbox, {}, { query: Object.fromEntries(Object.entries(query).filter((e): e is [string, string] => e[1] !== undefined)) }),
    boards: () => call<typeof routes.boardList.responses[200]['content']['application/json']['schema']>(routes.boardList, {}),
    searchBoards: (q: string, hidden = false) => call<typeof routes.boardSearch.responses[200]['content']['application/json']['schema']>(routes.boardSearch, {}, { query: { q, ...(hidden ? { hidden: '1' } : {}) } }),
    boardGroup: (boardId: string, first: string | null) =>
      call<typeof routes.boardGroup.responses[200]['content']['application/json']['schema']>(routes.boardGroup, { boardId }, { body: { first } }),
    boardMerge: (boardId: string, from: string) =>
      call<typeof routes.boardMerge.responses[200]['content']['application/json']['schema']>(routes.boardMerge, { boardId }, { body: { from } }),
    putPredictions: (boardId: string, req: { predictor?: string; predictions: { cardId: string; odds: Record<string, number>; pick?: string; why?: string; contextRef?: unknown }[] }) =>
      call<typeof routes.predictionsPut.responses[200]['content']['application/json']['schema']>(routes.predictionsPut, { boardId }, { body: req }),
    boardExport: (boardId: string) => call<typeof routes.boardExport.responses[200]['content']['application/json']['schema']>(routes.boardExport, { boardId }),
    /** The live stream. `since` is the last seq heard; the server replays what came after it. */
    /** `onBytes` runs on anything the server sends, its 15 s pings included (sse.ts readSse). */
    stream: (since?: number, signal?: AbortSignal, onBytes?: () => void) => events(routes.stream, {}, since !== undefined ? { since: String(since) } : {}, signal, onBytes),
  };
}

export type Client = ReturnType<typeof createClient>;
