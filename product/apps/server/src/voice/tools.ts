// Voice support uses two optional programs. HUMANCTL_FFMPEG selects ffmpeg for duration and waveform analysis and
// defaults to ffmpeg on PATH. Without it, use the page's duration and omit the waveform.
// HUMANCTL_TRANSCRIBE names a command that receives the audio file path as its last argument and writes the
// transcript to stdout. Split the command on whitespace and run it without a shell. Without a transcriber, leave the
// clip untranscribed. Warn once on failure.
// For a talk track, set HUMANCTL_TRANSCRIBE_FORMAT=segments and read a JSON list of { start, end, text } with times
// in seconds. Treat plain text as one segment covering the whole clip.

import { spawn } from 'node:child_process';

import { CLI_NAME, VOICE_MAX_SECONDS, VOICE_PEAKS } from '@humanctl/api';

export const TRANSCRIBE_TIMEOUT_MS = 120_000;
const FFMPEG_TIMEOUT_MS = 30_000;
const PEAK_CHARS = '0123456789abcdefghijklmnopqrstuv'; // one character per bar, 0 to 31

export interface Segment { start: number; end: number; text: string }
export interface Measured { seconds: number; peaks: string; decoded: boolean }

export interface VoiceTools {
  /** Length and bars from the decoded samples (a MediaRecorder WebM carries no duration). */
  measure: (file: string) => Promise<Measured>;
  /** The words, spaces collapsed. ok is false with no transcriber or a failed run. */
  transcript: (file: string) => Promise<{ text: string; ok: boolean }>;
  /** The words with their times, for the talk track. */
  segments: (file: string, seconds: number) => Promise<{ segments: Segment[]; ok: boolean }>;
  transcribes: boolean;
}

interface Ran { code: number | null; out: Buffer; err: string }

function run(cmd: string, args: string[], timeoutMs: number, maxOut: number, env?: Record<string, string>): Promise<Ran> {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], env: env ? { ...process.env, ...env } : process.env });
    } catch (e) {
      resolve({ code: null, out: Buffer.alloc(0), err: (e as Error).message });
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let err = '';
    const timer = setTimeout(() => { err += ' timed out'; child.kill('SIGKILL'); }, timeoutMs);
    child.stdout.on('data', (c: Buffer) => { size += c.length; if (size <= maxOut) chunks.push(c); else child.kill('SIGKILL'); });
    child.stderr.on('data', (c: Buffer) => { if (err.length < 2000) err += c.toString('utf8'); });
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: null, out: Buffer.alloc(0), err: e.message }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out: Buffer.concat(chunks), err }); });
  });
}

/** Bars from 8 kHz mono 16-bit samples: the loudest sample per span, the loudest span 31, a square root lifting quiet speech. */
export function peaksFromPcm(pcm: Buffer, bars = VOICE_PEAKS): string {
  const n = Math.floor(pcm.length / 2);
  if (!n) return '';
  const span = Math.max(1, Math.ceil(n / bars));
  const tops: number[] = [];
  for (let b = 0; b * span < n; b += 1) {
    let top = 0;
    for (let i = b * span, end = Math.min(n, i + span); i < end; i += 1) { const v = Math.abs(pcm.readInt16LE(i * 2)); if (v > top) top = v; }
    tops.push(top);
  }
  const max = Math.max(...tops);
  if (max < 64) return PEAK_CHARS[0]!.repeat(tops.length);
  return tops.map((t) => PEAK_CHARS[Math.min(31, Math.round(Math.sqrt(t / max) * 31))]).join('');
}

const flat = (t: unknown): string => String(t ?? '').replace(/\s+/g, ' ').trim();

export function voiceTools(opts: { ffmpeg?: string; transcribe?: string; warn?: (line: string) => void } = {}): VoiceTools {
  const ffmpeg = opts.ffmpeg ?? process.env.HUMANCTL_FFMPEG ?? 'ffmpeg';
  const cmd = (opts.transcribe ?? process.env.HUMANCTL_TRANSCRIBE ?? '').trim().split(/\s+/).filter(Boolean);
  const warn = opts.warn ?? ((l: string) => console.error(l));
  let warned = false;
  const failed = (r: Ran): void => {
    if (warned) return;
    warned = true;
    warn(`${CLI_NAME} server: the transcriber failed (${cmd[0] ?? ''}): ${r.err.trim().split('\n').pop() || `exit ${String(r.code)}`}`);
  };

  return {
    transcribes: cmd.length > 0,
    async measure(file) {
      const pcm = await run(ffmpeg, ['-nostdin', '-v', 'error', '-i', file, '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], FFMPEG_TIMEOUT_MS, 8000 * 2 * (VOICE_MAX_SECONDS + 30));
      const decoded = pcm.code === 0 && pcm.out.length > 0;
      return { seconds: decoded ? pcm.out.length / 2 / 8000 : 0, peaks: decoded ? peaksFromPcm(pcm.out) : '', decoded };
    },
    async transcript(file) {
      if (!cmd.length) return { text: '', ok: false };
      const r = await run(cmd[0]!, [...cmd.slice(1), file], TRANSCRIBE_TIMEOUT_MS, 256 * 1024);
      if (r.code !== 0) { failed(r); return { text: '', ok: false }; }
      return { text: flat(r.out.toString('utf8')), ok: true };
    },
    async segments(file, seconds) {
      if (!cmd.length) return { segments: [], ok: false };
      const r = await run(cmd[0]!, [...cmd.slice(1), file], TRANSCRIBE_TIMEOUT_MS, 1024 * 1024, { HUMANCTL_TRANSCRIBE_FORMAT: 'segments' });
      if (r.code !== 0) { failed(r); return { segments: [], ok: false }; }
      const raw = r.out.toString('utf8').trim();
      if (raw.startsWith('[')) {
        try {
          const list = JSON.parse(raw) as unknown;
          if (Array.isArray(list)) {
            const out: Segment[] = [];
            for (const x of list.slice(0, 2000)) {
              const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
              const start = Number(o.start);
              const end = Number(o.end);
              const text = flat(o.text);
              if (text && Number.isFinite(start) && Number.isFinite(end)) out.push({ start: Math.max(0, start), end: Math.max(start, end), text });
            }
            return { segments: out, ok: true };
          }
        } catch { /* not JSON after all: read it as plain text */ }
      }
      const text = flat(raw);
      return { segments: text ? [{ start: 0, end: seconds, text }] : [], ok: true };
    },
  };
}
