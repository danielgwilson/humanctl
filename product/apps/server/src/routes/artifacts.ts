// Agents upload pictures and pages within their own host and workspace. Store the bytes before writing the event
// with their size and SHA-256 hash. Read image dimensions from the uploaded bytes.

import { ARTIFACT_HOST_CAP_BYTES, ARTIFACT_MAX_BYTES, entryFor, extOf, MEDIA_TYPES, routes, type ArtifactView } from '@humanctl/api';
import { Statements, type Row } from '@humanctl/db';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { imageSize } from '../files/image-size.ts';
import { write } from '../write.ts';

const seg = (s: string): string => encodeURIComponent(s);
const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);

export function artifactView(r: Row): ArtifactView {
  const host = String(r.host); const workspace = String(r.workspace); const id = String(r.artifact_id);
  return {
    key: String(r.item_key), host, workspace, id, title: String(r.title), type: String(r.render_type), entry: String(r.entry),
    w: num(r.w), h: num(r.h), bytes: num(r.body_bytes), sha256: typeof r.body_sha256 === 'string' ? r.body_sha256 : null,
    url: `/api/files/${seg(host)}/${seg(workspace)}/${seg(id)}`,
  };
}

export function artifactRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;

  app.openapi(routes.artifactPut, (c) => {
    const a = c.get('actor');
    const { host, workspace, artifactId } = c.req.valid('param');
    const d = can(a, 'post.put', host);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const body = c.req.valid('json');
    const buf = Buffer.from(body.content, 'base64');
    if (buf.length > ARTIFACT_MAX_BYTES) return c.json({ ok: false as const, error: `the file is ${buf.length} bytes; an upload is at most ${ARTIFACT_MAX_BYTES}` }, 413);
    if (!buf.length) return c.json({ ok: false as const, error: 'the file is empty' }, 400);
    // Refuse uploads beyond the host's 256 MB quota without removing stored files.
    const q = new Statements(db);
    const held = Number(q.get('SELECT COALESCE(SUM(body_bytes), 0) AS n FROM artifacts WHERE owner_id = ? AND host = ?', a.ownerId, host)?.n ?? 0);
    const replaced = Number(q.get('SELECT COALESCE(body_bytes, 0) AS n FROM artifacts WHERE owner_id = ? AND host = ? AND workspace = ? AND artifact_id = ?', a.ownerId, host, workspace, artifactId)?.n ?? 0);
    if (held - replaced + buf.length > ARTIFACT_HOST_CAP_BYTES) {
      return c.json({ ok: false as const, error: `host ${host} holds ${held} bytes of uploads and this file is ${buf.length}; the cap is ${ARTIFACT_HOST_CAP_BYTES} bytes (256 MB) per host, and nothing stored is removed to make room` }, 413);
    }
    const ext = extOf(body.name);
    const type = MEDIA_TYPES[ext]!;
    const size = type === 'image' ? imageSize(buf) : null;
    const blob = deps.folder.blobs.putBytes(buf);
    const key = c.req.valid('header')['idempotency-key'];
    const [ev] = write(deps, a, 'api', [{
      type: 'artifact.put',
      idempotencyKey: key ? `artifact:${host}/${workspace}/${artifactId}:${key}` : null,
      origin: { host, workspace },
      payload: {
        item: { type: 'artifact', host, workspace, id: artifactId }, title: body.title ?? body.name, kind: type === 'image' ? 'image' : 'preview',
        render: { type, entry: entryFor(type, ext), ...(size ? { w: size.w, h: size.h } : {}) }, body: { bytes: blob.bytes, sha256: blob.sha256 },
      },
    }]);
    const row = q.get('SELECT * FROM artifacts WHERE owner_id = ? AND item_key = ?', a.ownerId, `artifact:${host}/${workspace}/${artifactId}`)!;
    return c.json({ ok: true as const, ...artifactView(row), seq: ev!.seq, deduped: ev!.deduped }, 200);
  });
}
