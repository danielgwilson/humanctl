// HTTP routes and authentication for the main and optional token-only listeners.
import { BOARD_FILE_BODY_MAX, DIGEST_MAX_BYTES, issueList, openApiDocument, VOICE_MAX_BYTES } from '@humanctl/api';
import { OpenAPIHono } from '@hono/zod-openapi';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';

import { localRoutes } from './local.ts';
import { MAX_WAITS } from './config.ts';
import { StreamCount, type AppEnv, type Deps } from './context.ts';
import { hostGuard, requestLog, sameSite, signIn, tokenOnly, versionHandshake } from './middleware.ts';
import { analyticsRoutes } from './routes/analytics.ts';
import { artifactRoutes } from './routes/artifacts.ts';
import { boardExportRoutes } from './routes/board-export.ts';
import { boardScoreRoutes } from './routes/board-score.ts';
import { tasteExportRoutes } from './routes/taste-export.ts';
import { cardHtmlRoutes } from './routes/card-html.ts';
import { boardFileRoutesOn } from './routes/board-files.ts';
import { boardRoutes } from './routes/boards.ts';
import { groupRoutes } from './routes/board-group.ts';
import { machineRoutesOn } from './routes/machines.ts';
import { fileRoutes } from './routes/files.ts';
import { hiddenLockGate } from './lock/gate.ts';
import { hiddenRoutes } from './routes/hidden.ts';
import { hiddenLockRoutes } from './routes/hidden-lock.ts';
import { inboxRoutes } from './routes/inbox.ts';
import { markRoutes } from './routes/marks.ts';
import { postRoutes } from './routes/posts.ts';
import { predictionRoutes } from './routes/predictions.ts';
import { reactionRoutes } from './routes/reactions.ts';
import { itemStateRoutes } from './routes/item-states.ts';
import { linkOpenRoutes, linkRoutes } from './routes/link.ts';
import { sessionRoutes } from './routes/session.ts';
import { streamRoutes } from './routes/stream.ts';
import { logPath } from './log.ts';
import { serverBuild } from './build.ts';
import { talkRoutesOn } from './routes/talk.ts';
import { voiceRoutesOn } from './routes/voice.ts';
import { webRoutes } from './routes/web.ts';

const BOARD_BODY_MAX = 4 * 1024 * 1024;
const BODY_MAX = 512 * 1024;
const ARTIFACT_BODY_MAX = 6 * 1024 * 1024; // a 4 MB file encoded in base64 plus its name

/** Which listener the app serves: `main` (the page, the API) or `token` (the API for agent tokens only). */
export type Listener = 'main' | 'token';

export function createApp(deps: Deps, opts: { listener?: Listener } = {}): OpenAPIHono<AppEnv> {
  const token = opts.listener === 'token';
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (!result.success) return c.json({ ok: false as const, error: 'the request does not fit the schema', errors: issueList(result.error) }, 400);
      return undefined;
    },
  });
  const tooLarge = (max: number) => bodyLimit({ maxSize: max, onError: (c) => c.json({ ok: false as const, error: `the body is over ${max} bytes` }, 413) });

  if (deps.log) app.use('*', requestLog(deps.log));
  if (!token) app.use('*', hostGuard(deps));
  app.use('*', versionHandshake());
  app.get('/healthz', (c) => c.json({ ok: true, build: serverBuild() }));
  // humanctl login's start and poll: a machine with no token yet, on either listener. Mounted ahead of the token
  // check and sign-in, so they answer before those run; nothing is issued until the person allows it.
  if (!token && deps.cfg.localSession) localRoutes(app, deps.cfg.localSession);
  linkOpenRoutes(app, deps);
  // The token listener serves the API to agents. Proxy sign-in headers grant no access here.
  if (token) app.use('*', tokenOnly());
  app.use('*', signIn(deps));
  // This listener's count of held waits (sse.ts), shared by every wait route on it.
  const waits = new StreamCount(deps.cfg.maxWaits ?? MAX_WAITS);
  app.use('*', async (c, next) => { c.set('waits', waits); await next(); });
  app.use('*', sameSite());
  // Session digests can be up to 1 MB. Voice replies and talk track segments carry up to 12 MB of audio.
  const digest = (p: string): boolean => p.startsWith('/api/machines/') && p.endsWith('/digest');
  const audio = (p: string): boolean => /^\/api\/(posts\/[^/]+\/[^/]+\/[^/]+\/voice|boards\/[^/]+\/talk)$/.test(p);
  app.use('/api/machines/*', async (c, next) => (digest(c.req.path) ? tooLarge(DIGEST_MAX_BYTES)(c, next) : next()));
  app.use('/api/*', async (c, next) => (audio(c.req.path) ? tooLarge(VOICE_MAX_BYTES)(c, next) : next()));
  // A board file holds a picture or clip of up to 16 MB before base64 encoding.
  const boardFile = (p: string): boolean => /^\/api\/boards\/[^/]+\/files$/.test(p);
  app.use('/api/boards/*', async (c, next) => (audio(c.req.path) ? next() : tooLarge(boardFile(c.req.path) ? BOARD_FILE_BODY_MAX : BOARD_BODY_MAX)(c, next)));
  app.use('/api/artifacts/*', tooLarge(ARTIFACT_BODY_MAX));
  app.use('/api/*', async (c, next) => (c.req.path.startsWith('/api/boards/') || c.req.path.startsWith('/api/artifacts/') || digest(c.req.path) || audio(c.req.path) ? next() : tooLarge(BODY_MAX)(c, next)));
  app.use('/api/*', hiddenLockGate(deps));

  sessionRoutes(app, deps);
  linkRoutes(app, deps);
  postRoutes(app, deps);
  artifactRoutes(app, deps);
  voiceRoutesOn(app, deps, deps.voice);
  talkRoutesOn(app, deps, deps.voice);
  boardExportRoutes(app, deps);
  boardScoreRoutes(app, deps);
  tasteExportRoutes(app, deps);
  cardHtmlRoutes(app, deps);
  predictionRoutes(app, deps);
  reactionRoutes(app, deps);
  markRoutes(app, deps);
  itemStateRoutes(app, deps);
  boardRoutes(app, deps);
  groupRoutes(app, deps);
  boardFileRoutesOn(app, deps);
  machineRoutesOn(app, deps);
  hiddenRoutes(app, deps);
  hiddenLockRoutes(app, deps);
  streamRoutes(app, deps);
  inboxRoutes(app, deps);
  fileRoutes(app, deps);
  analyticsRoutes(app);
  if (!token) app.get('/openapi.json', (c) => c.json(openApiDocument()));
  app.all('/api/*', (c) => c.json({ ok: false as const, error: `no route ${c.req.method} ${c.req.path}` }, 404));
  if (!token) webRoutes(app, deps);
  app.onError((err, c) => {
    // Hono's own refusals (a body that is not JSON gets 415) keep their status.
    if (err instanceof HTTPException) return c.json({ ok: false as const, error: err.message || 'the request was refused' }, err.status);
    // Keep exception details in the server console.
    if (deps.log) deps.log.exception(err, { method: c.req.method, path: logPath(c.req.path) });
    else console.error(JSON.stringify({ level: 'error', path: logPath(c.req.path), error: err.message }));
    return c.json({ ok: false as const, error: 'the server failed on this request; the log has the cause' }, 500);
  });
  return app;
}
