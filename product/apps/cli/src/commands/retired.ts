// Today's artifact commands, and ask answer. A file is an upload on the post that shows it, so each artifact
// subcommand stops with one line naming the new command, as today's renamed commands do (lib/cli-names.ts RENAMED).
// Today's ask create, update, get, list, close and delete are back as translations onto posts (ask.ts); ask answer
// stays a refusal, since the answer route is the person's (an agent token gets 403).

import { CLI_NAME } from '@humanctl/api';

import { UsageError } from '../args.ts';
import type { Io } from '../io.ts';
import { askVerb } from './ask.ts';

const ASK: Record<string, string> = {
  create: `a question is a post with a choices or question block: ${CLI_NAME} post <post.json>`,
  get: `wait for the answer with ${CLI_NAME} wait --post <id>, or read the post with ${CLI_NAME} posts get <id>`,
  list: `${CLI_NAME} feed list --needs-you`,
  update: `send the post again with the same id: ${CLI_NAME} post <post.json> --id <id>`,
  answer: `the person answers on the page; if you went ahead, close it: ${CLI_NAME} posts close <id> --proceeded-with <choice>`,
  delete: `${CLI_NAME} posts close <id>`,
};

const ARTIFACT = `a picture or page is uploaded with the post that shows it: an image or page block in ${CLI_NAME} post <post.json>, or --attach FILE`;

export async function askCommand(argv: string[], io: Io): Promise<number> {
  const [sub, ...rest] = argv;
  const done = sub ? await askVerb(sub, rest, io) : null;
  if (done !== null) return done;
  const now = (sub && ASK[sub]) ?? `a question is a post (${CLI_NAME} post), closed with ${CLI_NAME} posts close`;
  throw new UsageError(`${sub ? `ask ${sub}` : 'ask'} is gone: ${now}`);
}

export async function artifactCommand(argv: string[]): Promise<number> {
  throw new UsageError(`${argv[0] ? `artifact ${argv[0]}` : 'artifact'} is gone: ${ARTIFACT}`);
}
