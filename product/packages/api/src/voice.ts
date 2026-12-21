// The page sends audio for a voice reply or for comments recorded during a board.
// The server stores the recording, measures it, transcribes it locally and adds the
// text where a typed reply or comment would go. GET /api/voice/{id} serves audio.

import { createRoute, z } from '@hono/zod-openapi';

import { BoardId, ErrorBody, Host, Workspace, SafeName } from './common.ts';
import { ReplyVoice, ReplyView } from './posts.ts';

/** A clip or a talk piece is at most 12 MB. */
export const VOICE_MAX_BYTES = 12 * 1024 * 1024;
/** A voice reply is at most 300 s by the page's count; the stored length is clamped to 305. */
export const VOICE_MAX_SECONDS = 300;
/** A talk piece's page length is clamped to 600 s. */
export const TALK_MAX_SECONDS = 600;
/** Bars in a clip's waveform. */
export const VOICE_PEAKS = 48;
/** A talk-track note holds at most 4,000 characters; marks on one piece at most 400. */
export const TALK_NOTE_MAX = 4000;
export const TALK_MARKS_MAX = 400;
/** A voice id: 24 lower-case hex. */
export const VOICE_ID_RE = /^[a-f0-9]{24}$/;

/** What a browser's MediaRecorder writes, and the extension the audio is kept under. */
export const VOICE_EXT: Record<string, string> = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mpeg': 'mp3' };
export const voiceExt = (contentType: string | undefined): string | undefined => VOICE_EXT[(contentType ?? '').split(';')[0]!.trim().toLowerCase()];

export const VoiceView = ReplyVoice;
export type VoiceView = z.output<typeof VoiceView>;

export const VoiceReplyResponse = z.object({
  ok: z.literal(true),
  reply: ReplyView,
  voice: VoiceView,
  text: z.string().openapi({ description: 'The transcript; empty when there is none.' }),
  transcribed: z.boolean().openapi({ description: 'False when the server has no transcriber or it failed: the reply is the audio alone.' }),
}).openapi('VoiceReplyResponse');

export const TalkResponse = z.object({ ok: z.literal(true), id: z.string() }).openapi('TalkResponse');

export const TalkPieceState = z.enum(['processing', 'words', 'audio', 'silent', 'failed']).openapi({
  description: 'Processing means the server accepted the piece. Words means at least one card received text. Audio means the recording was kept without adding text to a card. Silent means the piece was too short, had no sound, or yielded no words. Failed means processing or transcription failed.',
});
export const TalkPieceResult = z.object({
  id: z.string(),
  state: TalkPieceState,
  start: z.string().openapi({ description: 'ISO time the piece began.' }),
  seconds: z.number().openapi({ description: 'Duration in seconds. Zero until measured.' }),
  kept: z.boolean().openapi({ description: 'True if the server saved the audio.' }),
  take: z.string().optional().openapi({ description: 'Recording identifier supplied by the page in x-talk-take.' }),
  cards: z.array(z.string()).openapi({ description: 'IDs of cards that received text from this piece.' }),
}).openapi('TalkPieceResult');
export type TalkPieceResult = z.output<typeof TalkPieceResult>;
export const TalkStatusResponse = z.object({
  ok: z.literal(true),
  transcribes: z.boolean().openapi({ description: 'True if the server has a transcriber configured.' }),
  pieces: z.array(TalkPieceResult).openapi({ description: "The latest 30 pieces for this voter and board, oldest first. Restarting the server clears this status list." }),
}).openapi('TalkStatusResponse');

const audioBody = (description: string) => ({
  body: {
    content: Object.fromEntries(Object.keys(VOICE_EXT).map((t) => [t, { schema: z.string().openapi({ format: 'binary' }) }])),
    required: true,
    description,
  },
});
const json = <T extends z.ZodType>(schema: T, description: string) => ({ content: { 'application/json': { schema } }, description });
const errors = {
  400: json(ErrorBody, 'No audio.'),
  401: json(ErrorBody, 'Not signed in.'),
  403: json(ErrorBody, 'Only the person sends voice.'),
  404: json(ErrorBody, 'No such item or board.'),
  413: json(ErrorBody, 'Over 12 MB.'),
  415: json(ErrorBody, 'Not audio the page records: webm, ogg, mp4, aac, wav or mpeg.'),
} as const;
const withErrors = <T extends object>(ok: T): T & typeof errors => Object.assign({}, errors, ok);
const PERSON = [{ proxySignIn: [] as string[] }];

export const voiceRoutes = {
  voiceReply: createRoute({
    method: 'post', path: '/api/posts/{host}/{workspace}/{postId}/voice', tags: ['posts'], security: PERSON, summary: 'Reply to a post with a voice note',
    description: "The body is the recording. The server keeps it, measures it with ffmpeg (length and bars), and transcribes it with the local transcriber; then it appends one reply whose text is the transcript (cut to 4,000) with the clip attached, and settles a post that waits on the person as a typed reply does. A clip under 0.3 s or with no sound is refused with 422 and not kept. x-voice-seconds is the page's own count, used when ffmpeg cannot read the clip.",
    request: {
      params: z.object({
        host: Host.openapi({ param: { name: 'host', in: 'path' } }),
        workspace: Workspace.openapi({ param: { name: 'workspace', in: 'path' } }),
        postId: SafeName.openapi({ param: { name: 'postId', in: 'path' } }),
      }),
      query: z.object({
        kind: z.enum(['post', 'note', 'ask']).default('post').openapi({ param: { name: 'kind', in: 'query' } }),
        hidden: z.enum(['0', '1']).optional().openapi({ param: { name: 'hidden', in: 'query' }, description: 'Set to 1 when replying to a hidden post that is visible to the owner. Otherwise a hidden post returns 403.' }),
      }),
      headers: z.object({ 'x-voice-seconds': z.string().optional().openapi({ param: { name: 'x-voice-seconds', in: 'header' } }) }),
      ...audioBody('The recording.'),
    },
    responses: withErrors({ 200: json(VoiceReplyResponse, 'The reply as stored.'), 422: json(ErrorBody, 'Nothing was recorded: under 0.3 s, or silent.') }),
  }),
  talkStatus: createRoute({
    method: 'get', path: '/api/boards/{boardId}/talk', tags: ['boards'], security: PERSON, summary: 'Check board recording status',
    description: "Lists recent pieces for the signed-in voter. Each piece starts as processing after a 202 response. An agent token receives 404. A hidden board requires ?hidden=1 or the request returns 403.",
    request: {
      params: z.object({ boardId: BoardId.openapi({ param: { name: 'boardId', in: 'path' } }) }),
      query: z.object({ hidden: z.enum(['0', '1']).optional().openapi({ param: { name: 'hidden', in: 'query' } }) }),
    },
    responses: withErrors({ 200: json(TalkStatusResponse, 'Recording status and transcriber availability.') }),
  }),
  talkPiece: createRoute({
    method: 'post', path: '/api/boards/{boardId}/talk', tags: ['boards'], security: PERSON, summary: "A piece of a board's talk track",
    description: "Submit one audio chunk from a board session. The server returns 202 and transcribes chunks in order. Each sentence goes to the card visible when the sentence began, with a 0.25 second grace period. The server appends it to the recorded comments, preserves typed text and writes a board log entry. It drops silence and clips under 0.3 seconds. An agent token receives 404. A hidden board requires ?hidden=1 or the request returns 403.",
    request: {
      params: z.object({ boardId: BoardId.openapi({ param: { name: 'boardId', in: 'path' } }) }),
      query: z.object({
        hidden: z.enum(['0', '1']).optional().openapi({ param: { name: 'hidden', in: 'query' }, description: 'Set to 1 for audio recorded while a hidden board was visible. Otherwise a hidden board returns 403.' }),
      }),
      headers: z.object({
        'x-talk-start': z.string().optional().openapi({ param: { name: 'x-talk-start', in: 'header' }, description: "ISO time the piece began; more than a day from the server's clock uses the server's." }),
        'x-talk-take': z.string().optional().openapi({ param: { name: 'x-talk-take', in: 'header' }, description: 'Send the same identifier for each piece of a recording. The server accepts 1 to 40 letters, digits, hyphens or underscores and ignores other values.' }),
        'x-talk-seconds': z.string().optional().openapi({ param: { name: 'x-talk-seconds', in: 'header' }, description: `The page's length, clamped to ${TALK_MAX_SECONDS}.` }),
        'x-talk-marks': z.string().optional().openapi({ param: { name: 'x-talk-marks', in: 'header' }, description: `URL-encoded JSON [[card, ms]]: which card reached the top when. ${TALK_MARKS_MAX} kept; unknown cards dropped.` }),
      }),
      ...audioBody('One piece of the recording.'),
    },
    responses: withErrors({ 202: json(TalkResponse, 'Taken; transcribed in the background.') }),
  }),
} as const;
