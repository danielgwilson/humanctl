// humanctl <command> --help: the usage lines for one command, taken from the HELP table in run.ts, so the command
// list is written once. An entry is a line that starts with the program name plus the indented lines after it.

import { CLI_NAME } from '@humanctl/api';

/** The usage entries of the table: each is one `humanctl ...` line with its continuation lines. */
function entries(help: string): string[] {
  const out: string[] = [];
  for (const line of help.split('\n')) {
    if (line === '' && out.length) break;
    if (line.startsWith(`  ${CLI_NAME} `)) out.push(line);
    else if (/^ {6}\S/.test(line) && out.length) out[out.length - 1] += `\n${line}`;
  }
  return out;
}

/** The command words an entry names: the first word of each ` | ` part before its first flag, and any later `humanctl X`. */
function wordsOf(entry: string): Set<string> {
  const first = entry.split('\n')[0]!.slice(`  ${CLI_NAME} `.length);
  const head = first.split(/[[<]|--/)[0]!;
  const words = new Set(head.split(' | ').map((p) => p.trim().split(/\s+/)[0]!).filter(Boolean));
  for (const m of entry.matchAll(new RegExp(`${CLI_NAME} ([a-z][a-z-]*)`, 'g'))) words.add(m[1]!);
  return words;
}

/** Usage text for one command, or null when the table has no line for it. */
export function commandHelp(help: string, cmd: string): string | null {
  const hit = entries(help).filter((e) => wordsOf(e).has(cmd));
  if (!hit.length) return null;
  return `usage:\n${hit.join('\n')}\n\n${CLI_NAME} help lists every command.`;
}
