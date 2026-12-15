// GET /api/boards/{boardId}/score backs `boards score <id>`. Use the board's visibility rules. A token can read its
// host's hidden boards. A person must request ?hidden=1. Score only the viewer's answers against the predictions
// intended for that voter.

import { routes, scoreBoard } from '@humanctl/api';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { hiddenBoardRefusal } from '../reads/board-access.ts';
import { getBoardRow, ownerVoter } from '../reads/boards.ts';
import { scoreInputOf } from '../reads/taste.ts';

export function boardScoreRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;
  const viewer = (a: { kind: string; ownerId: string; voterId?: string | null }): string | null => (a.kind === 'user' ? a.voterId ?? null : ownerVoter(db, a.ownerId));

  app.openapi(routes.boardScore, (c) => {
    const a = c.get('actor');
    const { boardId } = c.req.valid('param');
    const query = c.req.valid('query');
    const row = getBoardRow(db, a.ownerId, boardId);
    const d = can(a, 'board.read', row ? (typeof row.host === 'string' ? row.host : null) : undefined);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
    // Apply the same visibility rules as a direct board read (reads/board-access.ts).
    const no = hiddenBoardRefusal(db, a, row, query);
    if (no) return c.json(no, 403);
    const { score } = scoreBoard(scoreInputOf(db, a.ownerId, row, viewer(a)), undefined, query.cards === '1');
    return c.json({ ok: true as const, score }, 200);
  });
}
