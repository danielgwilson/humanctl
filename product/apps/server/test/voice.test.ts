// Measure a person's recording, transcribe it and append one reply with the clip and transcript. Serve the audio
// with byte ranges at /api/voice/<id>. Use stub tools except for the ffmpeg test, which runs the installed binary
// when available.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { commit } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.ts';
import { peaksFromPcm, voiceTools, type VoiceTools } from '../src/voice/tools.ts';
import { DOC, tempDir, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

/** Tools that hear `seconds` of sound (or silence) and say `words`. */
const stub = (o: { seconds?: number; silent?: boolean; decoded?: boolean; words?: string; ok?: boolean } = {}): VoiceTools & { files: string[] } => {
  const files: string[] = [];
  return {
    files,
    transcribes: true,
    measure: async (f) => { files.push(f); return { seconds: o.decoded === false ? 0 : o.seconds ?? 4.2, peaks: o.decoded === false ? '' : o.silent ? '0'.repeat(48) : '05af'.repeat(12), decoded: o.decoded !== false }; },
    transcript: async () => ({ text: o.words ?? 'Ship it now', ok: o.ok ?? true }),
    segments: async () => ({ segments: [], ok: true }),
  };
};

function voiceApp(tools: VoiceTools) {
  const t = testApp();
  t.deps.voice = tools;
  const app = createApp(t.deps);
  const send = (p: string, audio: Uint8Array | string, type = 'audio/webm', extra: Record<string, string> = {}) =>
    app.request(p, { method: 'POST', headers: { ...t.asUser(), 'content-type': type, ...extra }, body: audio });
  const get = (p: string, headers: Record<string, string> = {}) => app.request(p, { headers: { ...t.asUser(), ...headers } });
  return { ...t, app, send, get };
}

const AUDIO = new Uint8Array(Array.from({ length: 4096 }, (_, i) => i % 251));
const REVIEW = { title: 'Look at the deploy', blocks: [{ type: 'text', text: 'It waits for the health check now.' }, { type: 'review', text: 'Look before I merge' }] };

describe('voice replies', () => {
  it('keeps the clip, appends one reply with the transcript, settles the waiting post, and plays the clip by range', async () => {
    const tools = stub();
    const t = voiceApp(tools);
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: REVIEW });
    const r = await t.send('/api/posts/mac/w/p1/voice', AUDIO, 'audio/webm;codecs=opus', { 'x-voice-seconds': '9' });
    expect(r.status).toBe(200);
    const b = await body(r);
    const voice = b.voice as { id: string; seconds: number; peaks: string };
    expect(voice.id).toMatch(/^[a-f0-9]{24}$/);
    expect(b).toMatchObject({ ok: true, text: 'Ship it now', transcribed: true, voice: { seconds: 4.2, peaks: '05af'.repeat(12) } });
    expect(b.reply).toMatchObject({ from: 'human', text: 'Ship it now', voice });
    // The temp file the tools read was in the OS temp folder and is gone; the audio is in the blob store.
    expect(tools.files[0]!.startsWith(os.tmpdir())).toBe(true);
    expect(fs.existsSync(tools.files[0]!)).toBe(false);
    expect(t.folder.blobs.list()).toHaveLength(1);

    const post = await body(await t.get('/api/posts/mac/w/p1'));
    expect(post).toMatchObject({ needsYou: false, replies: [{ text: 'Ship it now', voice }] });
    // The reply is one event; the blob is named in it, not shown on the page.
    expect(JSON.stringify(post)).not.toContain('sha256');

    const whole = await t.get(`/api/voice/${voice.id}`);
    expect(whole.status).toBe(200);
    expect(whole.headers.get('content-type')).toBe('audio/webm');
    expect(new Uint8Array(await whole.arrayBuffer())).toEqual(AUDIO);
    const part = await t.get(`/api/voice/${voice.id}`, { range: 'bytes=10-19' });
    expect(part.status).toBe(206);
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(AUDIO.slice(10, 20));
    // The agent that posted hears it on its own host.
    expect((await t.app.request(`/api/voice/${voice.id}`, { headers: t.asToken(token) })).status).toBe(200);
    const other = await t.issue('studio');
    expect((await t.app.request(`/api/voice/${voice.id}`, { headers: t.asToken(other) })).status).toBe(403);
  });

  it('rejects silent or short clips with 422 and keeps nothing', async () => {
    for (const tools of [stub({ silent: true }), stub({ seconds: 0.2 }), stub({ decoded: false })]) {
      const t = voiceApp(tools);
      const token = await t.issue('mac');
      await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
      const r = await t.send('/api/posts/mac/w/p1/voice', AUDIO);
      expect(r.status).toBe(422);
      expect(t.folder.blobs.list()).toHaveLength(0);
      expect(t.folder.db.prepare('SELECT COUNT(*) n FROM replies').get()).toMatchObject({ n: 0 });
    }
  });

  it("uses the page's length when ffmpeg cannot read the clip, and sends audio alone when the transcriber fails", async () => {
    const t = voiceApp({ ...stub({ decoded: false, ok: false, words: '' }) });
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    const b = await body(await t.send('/api/posts/mac/w/p1/voice', AUDIO, 'audio/mp4', { 'x-voice-seconds': '400' }));
    expect(b).toMatchObject({ text: '', transcribed: false, voice: { seconds: 300, peaks: '' }, reply: { text: '' } });
    const id = (b.voice as { id: string }).id;
    expect((await t.get(`/api/voice/${id}`)).headers.get('content-type')).toBe('audio/mp4');
  });

  it('refuses no audio, a type the page does not record, a token, an unknown post and a body over 12 MB', async () => {
    const t = voiceApp(stub());
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    expect((await t.send('/api/posts/mac/w/p1/voice', new Uint8Array())).status).toBe(400);
    expect((await t.send('/api/posts/mac/w/p1/voice', AUDIO, 'video/mp4')).status).toBe(415);
    expect((await t.send('/api/posts/mac/w/nope/voice', AUDIO)).status).toBe(404);
    expect((await t.app.request('/api/posts/mac/w/p1/voice', { method: 'POST', headers: { ...t.asToken(token), 'content-type': 'audio/webm' }, body: AUDIO })).status).toBe(403);
    expect((await t.send('/api/posts/mac/w/p1/voice', new Uint8Array(12 * 1024 * 1024 + 1))).status).toBe(413);
    // 5 MB is over every JSON route's limit and under the clip's.
    expect((await t.send('/api/posts/mac/w/p1/voice', new Uint8Array(5 * 1024 * 1024).fill(7))).status).toBe(200);
  });

  it('leaves FYI posts unchanged and marks only pending posts as seen, just like a typed reply', async () => {
    const t = voiceApp(stub());
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/fyi', t.asToken(token), { document: { title: 'Deployed', blocks: [{ type: 'text', text: 'Live on the box.' }] } });
    expect((await t.send('/api/posts/mac/w/fyi/voice', AUDIO)).status).toBe(200);
    expect(await body(await t.get('/api/posts/mac/w/fyi'))).toMatchObject({ needsYou: false, seenAt: null, replies: [{ text: 'Ship it now' }] });
    // Both typed and voice replies on an FYI post produce a reply without a Seen event.
    expect((await t.req('POST', '/api/posts/mac/w/fyi/replies', t.asUser(), { text: 'typed too' })).status).toBe(200);
    expect(t.folder.db.prepare("SELECT COUNT(*) n FROM events WHERE type = 'post.seen'").get()).toMatchObject({ n: 0 });
    // A waiting post is settled by a voice reply, and one already seen gets no second Seen.
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: REVIEW });
    expect((await t.send('/api/posts/mac/w/p1/voice', AUDIO)).status).toBe(200);
    expect((await t.send('/api/posts/mac/w/p1/voice', AUDIO)).status).toBe(200);
    expect(await body(await t.get('/api/posts/mac/w/p1'))).toMatchObject({ needsYou: false, seenAt: expect.any(String) });
    expect(t.folder.db.prepare("SELECT COUNT(*) n FROM events WHERE type = 'post.seen'").get()).toMatchObject({ n: 1 });
  });

  it('keeps posts with choices or questions waiting for an explicit answer after a reply', async () => {
    const t = voiceApp(stub());
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    await t.req('PUT', '/api/posts/mac/w/p2', t.asToken(token), { document: { title: 'Which port?', blocks: [{ type: 'question', text: 'Which port should the preview use?' }] } });
    for (const id of ['p1', 'p2']) {
      expect((await t.send(`/api/posts/mac/w/${id}/voice`, AUDIO)).status).toBe(200);
      expect(await body(await t.get(`/api/posts/mac/w/${id}`))).toMatchObject({ needsYou: true, seenAt: null, replies: [{ text: 'Ship it now' }] });
    }
    expect(t.folder.db.prepare("SELECT COUNT(*) n FROM events WHERE type = 'post.seen'").get()).toMatchObject({ n: 0 });
  });

  it('requires ?hidden=1 to reply to a hidden post', async () => {
    const tools = stub();
    const t = voiceApp(tools);
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: REVIEW });
    t.folder.db.prepare("INSERT INTO hidden (owner_id, scope, key, match, hidden, set_at) VALUES (?, 'item', 'post:mac/w/p1', NULL, 1, ?)").run(t.owner.userId, new Date().toISOString());
    const refused = await t.send('/api/posts/mac/w/p1/voice', AUDIO);
    expect(refused.status).toBe(403);
    expect(await body(refused)).toMatchObject({ hidden: true });
    expect(tools.files).toHaveLength(0);
    expect((await t.send('/api/posts/mac/w/p1/voice?hidden=0', AUDIO)).status).toBe(403);
    const taken = await t.send('/api/posts/mac/w/p1/voice?hidden=1', AUDIO);
    expect(taken.status).toBe(200);
    expect(await body(taken)).toMatchObject({ ok: true, reply: { text: 'Ship it now' } });
    expect(t.folder.db.prepare('SELECT COUNT(*) n FROM replies').get()).toMatchObject({ n: 1 });
    // Its clip plays only for a person who asks with ?hidden=1, as the post does.
    const clip = String((t.folder.db.prepare("SELECT json_extract(voice, '$.id') AS id FROM replies").get() as { id: string }).id);
    expect((await t.app.request(`/api/voice/${clip}`, { headers: t.asUser() })).status).toBe(403);
    expect((await t.app.request(`/api/voice/${clip}?hidden=1`, { headers: t.asUser() })).status).toBe(200);
  });

  it('acknowledges an unseen note once, as a typed reply does', async () => {
    const t = voiceApp(stub());
    // Only imported items have the note kind (feed.ts note.put).
    commit(t.folder.db, [{ type: 'note.put', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'import:feed', payload: {
      item: { type: 'note', host: 'mac', workspace: 'w', id: 'n1' }, level: 'fyi', message: 'Deployed the fix', ts: '2026-11-30T10:00:00.000Z', artifactIds: [],
    } }]);
    expect((await t.send('/api/posts/mac/w/n1/voice?kind=note', AUDIO)).status).toBe(200);
    expect((await t.send('/api/posts/mac/w/n1/voice?kind=note', AUDIO)).status).toBe(200);
    const types = t.folder.db.prepare("SELECT type FROM events WHERE type IN ('reply.add', 'post.seen') ORDER BY seq").all().map((r) => r.type);
    expect(types).toEqual(['reply.add', 'post.seen', 'reply.add']);
  });

  it('writes only the reply on an FYI post, as a typed reply does (no Seen on a post that never waited)', async () => {
    const t = voiceApp(stub());
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: { title: 'FYI', blocks: [{ type: 'text', text: 'done' }] } });
    expect((await t.send('/api/posts/mac/w/p1/voice', AUDIO)).status).toBe(200);
    const types = t.folder.db.prepare("SELECT type FROM events WHERE type IN ('reply.add', 'post.seen') ORDER BY seq").all().map((r) => r.type);
    expect(types).toEqual(['reply.add']);
  });
});

describe('the tools', () => {
  it('draws 48 bars from samples, flat under 64, and the loudest span 31', () => {
    const pcm = Buffer.alloc(8000 * 2);
    for (let i = 0; i < 8000; i += 1) pcm.writeInt16LE(Math.round(Math.sin(i / 5) * (i < 4000 ? 2000 : 20000)), i * 2);
    const peaks = peaksFromPcm(pcm);
    expect(peaks).toHaveLength(48);
    expect(peaks).toMatch(/^[0-9a-v]+$/);
    expect(peaks.at(-1)).toBe('v');
    // 400 samples in spans of 9 produce 45 bars.
    expect(peaksFromPcm(Buffer.alloc(800))).toBe('0'.repeat(45));
    expect(peaksFromPcm(Buffer.alloc(0))).toBe('');
  });

  it('runs the transcriber command with the path last, warns once when it fails, and reads segments', async () => {
    const dir = tempDir('voice');
    const say = path.join(dir, 'say.mjs');
    fs.writeFileSync(say, "const f = process.argv.at(-1); if (process.env.HUMANCTL_TRANSCRIBE_FORMAT === 'segments') console.log(JSON.stringify([{ start: 0, end: 1.5, text: ' Love  this ' }, { start: 2, end: 3, text: 'not this' }, { start: 'x', text: 'dropped' }])); else console.log('heard   ' + f.split('.').pop());\n");
    const tools = voiceTools({ ffmpeg: path.join(dir, 'no-ffmpeg'), transcribe: `${process.execPath} ${say}` });
    const clip = path.join(dir, 'a.webm');
    fs.writeFileSync(clip, AUDIO);
    expect(await tools.transcript(clip)).toEqual({ text: 'heard webm', ok: true });
    expect(await tools.segments(clip, 3)).toEqual({ ok: true, segments: [{ start: 0, end: 1.5, text: 'Love this' }, { start: 2, end: 3, text: 'not this' }] });
    expect(await tools.measure(clip)).toEqual({ seconds: 0, peaks: '', decoded: false });
    const warned: string[] = [];
    const bad = voiceTools({ transcribe: `${process.execPath} -e process.exit(3)`, warn: (l) => warned.push(l) });
    expect(await bad.transcript(clip)).toEqual({ text: '', ok: false });
    expect(await bad.transcript(clip)).toEqual({ text: '', ok: false });
    expect(warned).toHaveLength(1);
    expect(await voiceTools({ transcribe: '' }).transcript(clip)).toEqual({ text: '', ok: false });
  });

  const ffmpeg = process.env.HUMANCTL_FFMPEG || ['ffmpeg', path.join(process.env.HOME ?? '', '.local', 'bin', 'ffmpeg')].find((c) => spawnSync(c, ['-version']).status === 0);
  it.skipIf(!ffmpeg)('measures a real clip with ffmpeg: 2 s of tone after 1 s of silence', async () => {
    const dir = tempDir('voice-ff');
    const wav = path.join(dir, 'tone.wav');
    const r = spawnSync(ffmpeg!, ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono:d=1', '-f', 'lavfi', '-i', 'sine=f=440:r=16000:d=2', '-filter_complex', 'concat=n=2:v=0:a=1', wav]);
    expect(r.status, String(r.stderr)).toBe(0);
    const m = await voiceTools({ ffmpeg: ffmpeg! }).measure(wav);
    expect(m.decoded).toBe(true);
    expect(m.seconds).toBeCloseTo(3, 1);
    expect(m.peaks).toHaveLength(48);
    expect(m.peaks.slice(0, 14)).toMatch(/^0+$/);
    expect(m.peaks.slice(20)).toMatch(/^[t-v]+$/);
  });
});
