// Posts: an agent puts one, the person reads the feed and answers, the agent
// waits for the answer.

import { CLI_NAME, mediaPaths, routes, storedStatus, type Post, type PostPutDocument } from '@humanctl/api';
import { askCarry, parseJson, Statements, waitsOnHim } from '@humanctl/db';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { flagHidden, hiddenSummary, showsHidden } from '../reads/hidden-list.ts';
import { feedPage, getItemRow, heldAnswer, isHiddenRow, itemKey, itemView, postClose, postKey, postWaits, replySettles, replyView, takesAnswer } from '../reads/posts.ts';
import { askOpen } from '../reads/asks.ts';
import { boardOfPost, originOf } from '../reads/hidden.ts';
import { itemStates, withReplyReads } from '../reads/item-states.ts';
import { waitStream } from '../sse.ts';
import { write, type Write } from '../write.ts';
import { ownRuleNote, tokenShowRefusal } from './hidden.ts';

export function postRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;

  /**
   * A post's image, images and page blocks name uploaded artifacts of its own host and workspace by id
   * (routes/artifacts.ts); the CLI uploads each file and puts its id in the path. A diff block's file is read in by
   * the CLI, so a diff path never reaches here.
   */
  /** The board blocks a stored post holds, by board id: a board's feed card holds one. */
  const heldBoards = (ownerId: string, host: string, workspace: string, postId: string): Map<string, Record<string, unknown>> => {
    const row = getItemRow(db, ownerId, 'post', host, workspace, postId);
    const blocks = parseJson<Array<Record<string, unknown>>>(row?.blocks, []).filter((b) => b.type === 'board');
    return new Map(blocks.map((b) => [String(b.boardId), b]));
  };

  const unuploaded = (doc: PostPutDocument, ownerId: string, host: string, workspace: string, postId: string): string[] => {
    const q = new Statements(db);
    const out: string[] = [];
    // A board block is the one a board's feed card already holds (posts update puts the card again), and no other.
    const held = heldBoards(ownerId, host, workspace, postId);
    for (const b of doc.blocks) if (b.type === 'board' && !held.has(b.boardId)) out.push(`board ${b.boardId}: a board block comes only from that board's own feed card`);
    doc.blocks.forEach((b, i) => { if (b.type === 'diff' && b.path !== undefined) out.push(`blocks[${i}] (diff): send the diff as text; the CLI reads ${b.path} in`); });
    for (const m of mediaPaths(doc as Post)) {
      const r = q.get('SELECT render_type FROM artifacts WHERE owner_id = ? AND host = ? AND workspace = ? AND artifact_id = ?', ownerId, host, workspace, m.path);
      const fits = r && (m.kind === 'image' ? r.render_type === 'image' : r.render_type === 'html' || r.render_type === 'markdown');
      if (!fits) out.push(`${m.path}: no ${m.kind === 'image' ? 'picture' : 'page'} artifact by that id; upload it first with PUT /api/artifacts/${host}/${workspace}/<id>`);
    }
    return out;
  };

  app.openapi(routes.postPut, (c) => {
    const a = c.get('actor');
    const { host, workspace, postId } = c.req.valid('param');
    const d = can(a, 'post.put', host);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const { document, origin, status: asked, hidden, reopen, keepTitle } = c.req.valid('json');
    const missing = unuploaded(document, a.ownerId, host, workspace, postId);
    if (missing.length) return c.json({ ok: false as const, error: `a picture or page this post names is not uploaded; ${CLI_NAME} post uploads them`, errors: missing }, 400);
    const key = c.req.valid('header')['idempotency-key'];
    // A board block as the card holds it now: a put read before the board changed cannot set back its card count.
    const held = heldBoards(a.ownerId, host, workspace, postId);
    const withHeldBoards = (blocks: PostPutDocument['blocks']): unknown[] => blocks.map((b) => (b.type === 'board' ? held.get(b.boardId) ?? b : b));
    const blockStatus = storedStatus(document as Post);
    // An update with --status done settles earlier waiting posts from the same session.
    if (asked === 'done' && blockStatus !== 'fyi') return c.json({ ok: false as const, error: 'a done post carries no review, blocker, question or choices block; send those as their own post' }, 400);
    const status: 'blocked' | 'review' | 'fyi' | 'done' = asked === 'done' ? 'done' : blockStatus;
    // Apply the same check to --shown as to unhide (routes/hidden.ts). Save the edited content and explain when the
    // owner's choices keep the post hidden. Ignore a request that would change nothing.
    let show = hidden;
    let note: string | undefined;
    if (a.kind === 'token' && hidden === false) {
      const stored = getItemRow(db, a.ownerId, 'post', host, workspace, postId);
      const no = stored ? tokenShowRefusal(db, a.ownerId, { scope: 'item', key: postKey(host, workspace, postId), hidden: false }, `post ${postId}`, originOf(stored), boardOfPost(stored) ?? undefined) : { status: 404 as const, error: '' };
      if (no) { show = undefined; if (no.status === 403) note = `stays hidden: ${no.error}`; }
      // Its own rule still hides it once its mark comes off: say which, and how to lift it.
      else if (stored) note = ownRuleNote(db, a.ownerId, `post ${postId}`, originOf(stored)) ?? undefined;
    }
    // The first post replacing an imported ask inherits the owner's hide, save, pin and snooze marks as system
    // writes in this transaction. A request to show the post cannot override the owner's hide. A request to hide it
    // takes precedence over an inherited mark to show it.
    const carry: Write[] = getItemRow(db, a.ownerId, 'post', host, workspace, postId) ? [] : askCarry(db, a.ownerId, new Date().toISOString(), { host, workspace, id: postId })
      .filter((x) => !(x.type === 'hide.set' && x.payload.hidden === false && hidden === true))
      .map((x) => ({ type: x.type, payload: x.payload, as: 'system' as const, at: x.at }));
    // keepTitle: the title is the one the caller read (posts update with no --title); the stored one stands, as the
    // stored board block does (heldBoards), so a board put's rename of its card is not undone by a stale update.
    const kept = keepTitle ? getItemRow(db, a.ownerId, 'post', host, workspace, postId) : undefined;
    const title = kept && typeof kept.title === 'string' && kept.title ? kept.title : document.title;
    const [ev] = write(deps, a, 'api', [{
      type: 'post.put',
      idempotencyKey: key ? `post:${host}/${workspace}/${postId}:${key}` : null,
      origin: { ...origin, host, workspace, ...(origin?.project ?? document.project ? { project: origin?.project ?? document.project } : {}) },
      // Explicitly clear the imported summary and body when updating a legacy post. The text now lives in blocks and
      // the projection would retain omitted fields.
      payload: {
        item: { type: 'post', host, workspace, id: postId }, title, summary: '', body: '', blocks: withHeldBoards(document.blocks), status,
        ...(origin?.agent ? { agent: origin.agent } : {}), ...(show !== undefined ? { hidden: show } : {}), ...(reopen ? { reopen: true } : {}),
      },
    }, ...carry]);
    return c.json({ ok: true as const, key: postKey(host, workspace, postId), host, workspace, id: postId, status, needsYou: waitsOnHim(getItemRow(db, a.ownerId, 'post', host, workspace, postId) ?? {}), seq: ev!.seq, deduped: ev!.deduped, ...(note ? { note } : {}) }, 200);
  });

  app.openapi(routes.feed, (c) => {
    const a = c.get('actor');
    const d = can(a, 'feed.read');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const query = c.req.valid('query');
    const showHidden = showsHidden(a, query);
    const page = feedPage(db, a.ownerId, { limit: query.limit, before: query.before, host: a.kind === 'token' ? a.host : undefined, showHidden, person: a.kind === 'user', archived: query.archived === '1' });
    return c.json(a.kind === 'user' ? { ...page, hidden: hiddenSummary(db, a.ownerId, showHidden) } : page, 200);
  });

  app.openapi(routes.postFind, (c) => {
    const a = c.get('actor');
    const { host, postId } = c.req.valid('param');
    const d = can(a, 'post.read', host);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const q = new Statements(db);
    const posts = q.all('SELECT workspace, kind FROM posts WHERE owner_id = ? AND host = ? AND post_id = ?', a.ownerId, host, postId);
    const asks = q.all('SELECT workspace FROM asks WHERE owner_id = ? AND host = ? AND ask_id = ?', a.ownerId, host, postId);
    const matches = [...posts.map((r) => ({ workspace: String(r.workspace), kind: r.kind === 'note' ? 'note' as const : 'post' as const })), ...asks.map((r) => ({ workspace: String(r.workspace), kind: 'ask' as const }))]
      .sort((x, y) => x.workspace.localeCompare(y.workspace) || x.kind.localeCompare(y.kind));
    return c.json({ matches }, 200);
  });

  app.openapi(routes.postGet, (c) => {
    const a = c.get('actor');
    const { host, workspace, postId } = c.req.valid('param');
    const { kind } = c.req.valid('query');
    const d = can(a, 'post.read', host);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const row = getItemRow(db, a.ownerId, kind, host, workspace, postId);
    if (!row) return c.json({ ok: false as const, error: `no such ${kind}` }, 404);
    // Agents can still read their own hidden posts. A person must request ?hidden=1 and receives the post with its
    // hidden flag.
    const hidden = isHiddenRow(db, a.ownerId, row);
    if (a.kind === 'user' && hidden && !showsHidden(a, c.req.valid('query'))) return c.json({ ok: false as const, error: `this ${kind} is hidden`, hidden: true }, 403);
    // Only the person's response includes personal item state.
    const view = a.kind === 'user' ? { ...itemView(db, kind, row), ...itemStates(db, a.ownerId)(itemKey(kind, host, workspace, postId), String(row.created_at), kind === 'ask' ? askOpen(row) : postWaits(row)) } : withReplyReads(db, a.ownerId, String(row.item_key), itemView(db, kind, row));
    return c.json(flagHidden(view, hidden && a.kind === 'user'), 200);
  });

  app.openapi(routes.postAnswer, (c) => {
    const a = c.get('actor');
    const { host, workspace, postId } = c.req.valid('param');
    const { kind } = c.req.valid('query');
    const d = can(a, 'post.answer', host);
    if (!d.ok || a.kind !== 'user') return c.json({ ok: false as const, error: d.ok ? 'only a person answers' : d.error }, 403);
    if (!a.voterId) return c.json({ ok: false as const, error: 'this account has no voter id yet; run the install' }, 403);
    const row = getItemRow(db, a.ownerId, kind, host, workspace, postId);
    if (!row) return c.json({ ok: false as const, error: `no such ${kind}` }, 404);
    const itemK = itemKey(kind, host, workspace, postId);
    const header = c.req.valid('header')['idempotency-key'];
    // Kind is in the key: an ask and a post can share an id.
    const idem = header ? `answer:${kind}:${host}/${workspace}/${postId}:${header}` : null;
    // A retry of the send that holds the answer returns it, even when the item was hidden or closed since.
    const first = idem ? new Statements(db).get('SELECT id FROM events WHERE owner_id = ? AND idempotency_key = ?', a.ownerId, idem) : undefined;
    const heldFirst = first ? heldAnswer(db, a.ownerId, itemK) : null;
    if (first && heldFirst && heldFirst.answerId === String(first.id)) return c.json({ ok: true as const, answer: heldFirst }, 200);
    const hidden = isHiddenRow(db, a.ownerId, row);
    if (hidden && !showsHidden(a, c.req.valid('query'))) return c.json({ ok: false as const, error: `this ${kind} is hidden`, hidden: true }, 403);
    // Only asks and posts with questions or choices accept answers. A reply or Seen settles other review or blocker
    // posts.
    if (!takesAnswer(kind, row)) return c.json({ ok: false as const, error: `this ${kind} asks no question; reply in its thread or mark it seen` }, 400);
    const body = c.req.valid('json');
    const current = itemView(db, kind, row);
    const expected = c.req.valid('header')['x-humanctl-question'];
    // A post at the same address takes the place of an imported ask on the Feed.
    if (expected && !current.answer && !current.closed && (
      !current.needsYou || expected !== current.questionVersion ||
      (kind === 'ask' && getItemRow(db, a.ownerId, 'post', host, workspace, postId))
    )) {
      return c.json({ ok: false as const, error: 'Question changed. Review it and choose again.' }, 409);
    }
    const choices = current.blocks.find((b) => b.type === 'choices');
    if (body.choiceId !== undefined && !(choices && 'options' in choices && choices.options.some((o) => o.id === body.choiceId))) {
      return c.json({ ok: false as const, error: `"${body.choiceId}" is not an option of this ${kind}` }, 400);
    }
    const key = itemK;
    const held = heldAnswer(db, a.ownerId, key);
    // Reject an answer after the agent has closed the ask or post.
    if (!held && (kind === 'ask' ? row.closed_at : postClose(row))) return c.json({ ok: false as const, error: `already closed; the agent withdrew this ${kind}` }, 409);
    // A later answer is still recorded (as a conflict), then refused with the held one.
    const item = { type: kind, host, workspace, id: postId };
    write(deps, a, 'page', [{ type: kind === 'ask' ? 'ask.answer' : 'post.answer', idempotencyKey: idem, payload: { item, voterId: a.voterId, ...body } }]);
    if (held) return c.json({ ok: false as const, error: 'already answered; the first answer holds', answer: held }, 409);
    const now = heldAnswer(db, a.ownerId, key);
    // The key's send was recorded before and its answer is no longer held (cleared by a reopen): nothing new was written.
    if (!now) return c.json({ ok: false as const, error: `this send was recorded earlier and its answer no longer holds; send again with a new key` }, 409);
    return c.json({ ok: true as const, answer: now }, 200);
  });

  app.openapi(routes.postSeen, (c) => {
    const a = c.get('actor');
    const { host, workspace, postId } = c.req.valid('param');
    const { kind } = c.req.valid('query');
    const d = can(a, 'post.seen', host);
    if (!d.ok || a.kind !== 'user') return c.json({ ok: false as const, error: d.ok ? 'only a person marks a post seen' : d.error }, 403);
    if (kind === 'ask') return c.json({ ok: false as const, error: 'an ask is answered, not marked seen' }, 400);
    const row = getItemRow(db, a.ownerId, kind, host, workspace, postId);
    if (!row) return c.json({ ok: false as const, error: `no such ${kind}` }, 404);
    const hidden = isHiddenRow(db, a.ownerId, row);
    if (hidden && !showsHidden(a, c.req.valid('query'))) return c.json({ ok: false as const, error: `this ${kind} is hidden`, hidden: true }, 403);
    write(deps, a, 'page', [{ type: 'post.seen', payload: { item: { type: kind, host, workspace, id: postId }, on: c.req.valid('json').on } }]);
    return c.json(flagHidden(itemView(db, kind, getItemRow(db, a.ownerId, kind, host, workspace, postId)!), hidden), 200);
  });

  app.openapi(routes.postReply, (c) => {
    const a = c.get('actor');
    const { host, workspace, postId } = c.req.valid('param');
    const { kind } = c.req.valid('query');
    const d = can(a, 'post.reply', host);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const row = getItemRow(db, a.ownerId, kind, host, workspace, postId);
    if (!row) return c.json({ ok: false as const, error: `no such ${kind}` }, 404);
    // A person reads and writes a hidden item only while hidden things show (?hidden=1); an agent reaches its own.
    if (a.kind === 'user' && isHiddenRow(db, a.ownerId, row) && !showsHidden(a, c.req.valid('query'))) return c.json({ ok: false as const, error: `this ${kind} is hidden`, hidden: true }, 403);
    const body = c.req.valid('json');
    const item = { type: kind, host, workspace, id: postId };
    // A person's reply marks a note or a waiting post without a question as seen (reads/posts.ts replySettles).
    // Agent replies leave that state alone.
    const writes: Write[] = [{ type: 'reply.add', payload: a.kind === 'user'
      ? { item, text: body.text, from: 'human', authorUserId: a.userId }
      : { item, text: body.text, from: 'agent', ...(body.name ? { name: body.name } : {}) } }];
    if (a.kind === 'user' && replySettles(kind, row) && (kind === 'note' ? !row.acked_at : postWaits(row))) writes.push({ type: 'post.seen', payload: { item, on: true } });
    const [ev] = write(deps, a, a.kind === 'user' ? 'page' : 'api', writes);
    const stored = new Statements(db).get('SELECT * FROM replies WHERE owner_id = ? AND reply_id = ?', a.ownerId, ev!.id);
    return c.json({ ok: true as const, reply: replyView(stored!) }, 200);
  });

  app.openapi(routes.postClose, (c) => {
    const a = c.get('actor');
    const { host, workspace, postId } = c.req.valid('param');
    const { kind } = c.req.valid('query');
    const d = can(a, 'post.close', host);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    if (kind === 'note') return c.json({ ok: false as const, error: 'a note has no question to close' }, 400);
    const row = getItemRow(db, a.ownerId, kind, host, workspace, postId);
    if (!row) return c.json({ ok: false as const, error: `no such ${kind}` }, 404);
    const body = c.req.valid('json');
    const item = { type: kind, host, workspace, id: postId };
    const extra = { ...(body.proceededWith ? { proceededWith: body.proceededWith } : {}), ...(body.note ? { note: body.note } : {}) };
    write(deps, a, 'api', [kind === 'ask' ? { type: 'ask.close', payload: { item, status: body.status, ...extra } } : { type: 'post.close', payload: { item, status: body.status, ...extra } }]);
    return c.json(itemView(db, kind, getItemRow(db, a.ownerId, kind, host, workspace, postId)!), 200);
  });

  app.openapi(routes.postRepliesStream, (c) => {
    const a = c.get('actor');
    const { host, workspace, postId } = c.req.valid('param');
    const query = c.req.valid('query');
    const { kind, after: given } = query;
    const d = can(a, 'answers.read', host);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const item = getItemRow(db, a.ownerId, kind, host, workspace, postId);
    if (!item) return c.json({ ok: false as const, error: `no such ${kind}` }, 404);
    // A person needs ?hidden=1 for hidden threads. Tokens can read their own host's threads.
    if (a.kind === 'user' && isHiddenRow(db, a.ownerId, item) && !showsHidden(a, query)) return c.json({ ok: false as const, error: `this ${kind} is hidden`, hidden: true }, 403);
    const key = itemKey(kind, host, workspace, postId);
    const q = new Statements(db);
    // Without `after`, start at the newest reply when the wait opens.
    const after = given ?? String(q.get('SELECT reply_id FROM replies WHERE owner_id = ? AND item_key = ? ORDER BY seq DESC LIMIT 1', a.ownerId, key)?.reply_id ?? '');
    const afterSeq = after ? Number(q.get('SELECT seq FROM replies WHERE owner_id = ? AND reply_id = ?', a.ownerId, after)?.seq ?? 0) : 0;
    return waitStream(c, deps, () => {
      const fresh = q.all(`SELECT * FROM replies WHERE owner_id = ? AND item_key = ? AND seq > ? AND from_kind = 'human' ORDER BY seq`, a.ownerId, key, afterSeq).map(replyView);
      return { items: fresh.map((r) => ({ event: 'reply', id: r.replyId, data: r })), done: fresh.length > 0 };
    });
  });

  app.openapi(routes.postAnswerStream, (c) => {
    const a = c.get('actor');
    const { host, workspace, postId } = c.req.valid('param');
    const query = c.req.valid('query');
    const { kind } = query;
    const d = can(a, 'answers.read', host);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const item = getItemRow(db, a.ownerId, kind, host, workspace, postId);
    if (!item) return c.json({ ok: false as const, error: `no such ${kind}` }, 404);
    if (a.kind === 'user' && isHiddenRow(db, a.ownerId, item) && !showsHidden(a, query)) return c.json({ ok: false as const, error: `this ${kind} is hidden`, hidden: true }, 403);
    const key = itemKey(kind, host, workspace, postId);
    return waitStream(c, deps, () => {
      const held = heldAnswer(db, a.ownerId, key);
      if (held) return { items: [{ event: 'answer', id: held.answerId, data: held }], done: true };
      // A withdrawn question ends the wait (`ask get --wait` exits with code 4).
      const row = getItemRow(db, a.ownerId, kind, host, workspace, postId);
      const closed = row ? itemView(db, kind, row).closed : null;
      return { items: closed ? [{ event: 'closed', id: `closed:${key}`, data: closed }] : [], done: !!closed };
    });
  });
}
