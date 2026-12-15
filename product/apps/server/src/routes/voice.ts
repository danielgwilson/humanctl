// Measure the uploaded recording in a temporary file. Reject silent or short clips with 422. Attempt transcription,
// save the audio blob and append one reply with the clip and any transcript. GET /api/voice/<id> serves the audio
// (routes/files.ts).
// Use the same acknowledgment rule as typed replies. Mark an unseen note or a pending post without a question as
// seen. Leave FYI posts unchanged and keep questions and choices waiting for an explicit answer.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { VOICE_MAX_SECONDS, voiceExt, voiceRoutes } from '@humanctl/api';
import { Statements } from '@humanctl/db';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import { postWaits, replySettles } from '../reads/posts.ts';
import type { AppEnv, Deps } from '../context.ts';
import { showsHidden } from '../reads/hidden-list.ts';
import { getItemRow, isHiddenRow, replyView } from '../reads/posts.ts';
import { voiceTools, type VoiceTools } from '../voice/tools.ts';
import { write } from '../write.ts';

const REPLY_MAX_CHARS = 4000;
/** Minimum duration for a recorded reply. */
export const MIN_SECONDS = 0.3;

/** A temp file for the outside programs, which read a path; in the OS temp folder, so a crash leaves nothing a
 * data-folder backup copies. Removed by the caller. */
export function tempAudio(audio: Uint8Array, ext: string): string {
  const file = path.join(os.tmpdir(), `humanctl-voice-${crypto.randomBytes(8).toString('hex')}.${ext}`);
  fs.writeFileSync(file, audio, { mode: 0o600, flag: 'wx' });
  return file;
}

/** Share the acknowledgment rule with typed replies (reads/posts.ts). */
export { replySettles };

export function voiceRoutesOn(app: OpenAPIHono<AppEnv>, deps: Deps, tools: VoiceTools = voiceTools()): void {
  const db = deps.folder.db;

  app.openapi(voiceRoutes.voiceReply, async (c) => {
    const a = c.get('actor');
    const { host, workspace, postId } = c.req.valid('param');
    const query = c.req.valid('query');
    const { kind } = query;
    const d = can(a, 'post.reply', host);
    if (!d.ok || a.kind !== 'user') return c.json({ ok: false as const, error: d.ok ? 'only a person sends a voice reply' : d.error }, 403);
    const row = getItemRow(db, a.ownerId, kind, host, workspace, postId);
    if (!row) return c.json({ ok: false as const, error: `no such ${kind}` }, 404);
    if (isHiddenRow(db, a.ownerId, row) && !showsHidden(a, query)) return c.json({ ok: false as const, error: `this ${kind} is hidden`, hidden: true }, 403);
    const ext = voiceExt(c.req.header('content-type'));
    if (!ext) return c.json({ ok: false as const, error: 'a voice note is audio/webm, audio/mp4, audio/ogg or audio/wav' }, 415);
    const audio = new Uint8Array(await c.req.arrayBuffer());
    if (!audio.length) return c.json({ ok: false as const, error: 'a voice note needs audio' }, 400);

    const file = tempAudio(audio, ext);
    try {
      const m = await tools.measure(file);
      const pageSeconds = Number(c.req.valid('header')['x-voice-seconds']) || 0;
      const seconds = m.decoded ? m.seconds : Math.max(0, Math.min(VOICE_MAX_SECONDS, pageSeconds));
      if (seconds < MIN_SECONDS || (m.decoded && /^0*$/.test(m.peaks))) return c.json({ ok: false as const, error: 'nothing was recorded' }, 422);
      const t = await tools.transcript(file);
      const blob = deps.folder.blobs.putFile(file);
      const voice = { id: crypto.randomBytes(12).toString('hex'), seconds: Math.min(VOICE_MAX_SECONDS + 5, Math.round(seconds * 10) / 10), peaks: m.peaks };
      const item = { type: kind, host, workspace, id: postId };
      const [ev] = write(deps, a, 'page', [
        { type: 'reply.add', payload: { item, text: t.text.slice(0, REPLY_MAX_CHARS), voice: { ...voice, sha256: blob.sha256, bytes: blob.bytes, ext }, from: 'human', authorUserId: a.userId } },
        ...(replySettles(kind, row) && (kind === 'note' ? !row.acked_at : postWaits(row)) ? [{ type: 'post.seen' as const, payload: { item, on: true } }] : []),
      ]);
      const stored = new Statements(db).get('SELECT * FROM replies WHERE owner_id = ? AND reply_id = ?', a.ownerId, ev!.id);
      return c.json({ ok: true as const, reply: replyView(stored!), voice, text: t.text, transcribed: t.ok }, 200);
    } finally {
      fs.rmSync(file, { force: true });
    }
  });
}
