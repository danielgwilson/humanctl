// Today's older names (lib/cli-names.ts RENAMED, RENAMED_FLAGS, RENAMED_ENV): each stops with one line
// naming the new form, exit 1, and runs nothing, as today's did. `post update|reply|replies|voice` is one of them, so
// today's old form never becomes a post titled "update …".

import { CLI_NAME } from '@humanctl/api';

const RENAMED: { was: string[]; now: string; verb?: true }[] = [
  { was: ['hub', 'serve'], now: 'serve' },
  { was: ['hub', 'config'], now: 'config --server <url>' },
  { was: ['hub', 'doctor'], now: 'doctor' },
  { was: ['hub', 'status'], now: 'feed' },
  { was: ['hub', 'follow'], now: 'feed follow' },
  { was: ['hub', 'push'], now: 'sessions push' },
  { was: ['hub', 'machine'], now: 'machines' },
  { was: ['hub', 'machines'], now: 'machines' },
  { was: ['hub', 'token'], now: 'tokens' },
  { was: ['hub', 'tokens'], now: 'tokens' },
  { was: ['hub'], now: 'serve, config, doctor, feed, machines, tokens or sessions push' },
  { was: ['note'], now: 'post "message" [--status review|blocked|done] [--attach file]' },
  { was: ['btw'], now: 'post "message"' },
  { was: ['token'], now: 'tokens' },
  { was: ['machine'], now: 'machines' },
  { was: ['session'], now: 'sessions push' },
  { was: ['post', 'update'], now: 'posts update' },
  { was: ['post', 'reply'], now: 'posts reply' },
  { was: ['post', 'replies'], now: 'posts replies' },
  { was: ['post', 'voice'], now: 'posts voice' },
  { was: ['deck'], now: 'boards', verb: true },
  { was: ['decks'], now: 'boards', verb: true },
  { was: ['board'], now: 'boards', verb: true },
];

/** `only`: the commands where the old flag meant this; elsewhere the word is free. */
const RENAMED_FLAGS: Record<string, { now: string; only?: string[] }> = {
  hub: { now: '--server' },
  'no-hub': { now: '--no-server' },
  'require-hub': { now: '--require-server' },
  deck: { now: '--board' },
  url: { now: '--server', only: ['config'] },
};

const RENAMED_ENV: Record<string, string> = { HUMANCTL_HUB_URL: 'HUMANCTL_SERVER', HUMANCTL_HUB_TOKEN: 'HUMANCTL_TOKEN' };

/** The line for a renamed command word, env name or flag, or null. Longest command match first, as today's. */
export function renamedLine(argv: string[], env: NodeJS.ProcessEnv): string | null {
  const old = Object.keys(RENAMED_ENV).find((k) => env[k] !== undefined && env[k] !== '');
  if (old) return `${old} is now ${RENAMED_ENV[old]}; rename it where it is set.`;
  const hit = [...RENAMED].sort((a, b) => b.was.length - a.was.length).find((r) => r.was.every((w, i) => argv[i] === w));
  if (hit) {
    const verb = hit.verb && argv[1] && !argv[1].startsWith('-') ? ` ${argv[1]}` : '';
    return `${CLI_NAME} ${hit.was.join(' ')}${verb} is now ${CLI_NAME} ${hit.now}${verb}.`;
  }
  const flag = argv.slice(1).map((a) => /^--([a-z-]+)(?:=.*)?$/.exec(a)?.[1]).find((f) => f !== undefined && RENAMED_FLAGS[f] && (!RENAMED_FLAGS[f]!.only || RENAMED_FLAGS[f]!.only!.includes(argv[0] ?? '')));
  return flag ? `--${flag} is now ${RENAMED_FLAGS[flag]!.now}.` : null;
}
