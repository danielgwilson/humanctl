// What every handler gets: the data folder, the settings, the live-update bus
// and, after sign-in, the actor.

import { EventEmitter } from 'node:events';

import type { DataFolder } from '@humanctl/db';

import type { ServerConfig } from './config.ts';
import type { LinkStore } from './link-store.ts';
import type { Log } from './log.ts';
import type { VoiceTools } from './voice/tools.ts';

export type Actor =
  | { kind: 'user'; userId: string; ownerId: string; email: string; name: string | null; voterId: string | null; auth: 'proxy' }
  | { kind: 'token'; tokenId: string; ownerId: string; host: string; scopes: string[]; auth: 'token' };

/** What a commit touched: an item (post, note, ask, artifact) by its key and host, or a board. */
export interface Touched { key?: string; host?: string; boardId?: string }

/** Says "something was committed" to every open wait and live stream. Waits re-read the database; only the seq, the owner and what it touched ride on the event. */
export class Bus extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(0);
  }
  committed(seq: number, ownerId?: string, touched: Touched[] = []): void { this.emit('committed', seq, ownerId, touched); }
  onCommitted(fn: (seq: number, ownerId?: string, touched?: Touched[]) => void): () => void {
    this.on('committed', fn);
    return () => { this.off('committed', fn); };
  }

}

/** Open live streams on this listener. Requests beyond the configured limit get 503. */
export class StreamCount {
  open = 0;
  readonly max: number;
  constructor(max: number) { this.max = max; }
}

/** `log` is the request log and server faults (log.ts); without it requests are not logged and a fault prints one line. */
/** voice: ffmpeg and the transcriber (voice/tools.ts); from the environment when absent. */
/** links: the waiting `humanctl login` links (link-store.ts); a test passes its own, with its own clock. */
export interface Deps { folder: DataFolder; cfg: ServerConfig; bus: Bus; log?: Log; voice?: VoiceTools; links?: LinkStore }

/** `waits` counts this listener's held waits (sse.ts); each app sets its own. */
export interface AppEnv { Variables: { actor: Actor; waits?: StreamCount } }
