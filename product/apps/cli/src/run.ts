// The command table. Each command parses its own flags strictly.

import { CLI_NAME, CLI_VERSION, WIRE } from '@humanctl/api';
import { checkoutCommit } from '@humanctl/api/checkout-commit';

import { UsageError } from './args.ts';
import { cleanFetched } from './attach.ts';
import { asPersonCommand } from './commands/as-person.ts';
import { boardsCommand } from './commands/boards.ts';
import { channelCommand } from './channel/register.ts';
import { tasteCommand } from './commands/taste.ts';
import { configCommand } from './commands/config.ts';
import { installWrapperCommand } from './commands/install-wrapper.ts';
import { loginCommand, logoutCommand } from './commands/login.ts';
import { artifactCommand, askCommand } from './commands/retired.ts';
import { checkoutRoot, doctorCommand, hooksCommand, skillCommand } from './commands/setup.ts';
import { feedCommand } from './commands/feed.ts';
import { hideCommand } from './commands/hide.ts';
import { inboxCommand } from './commands/inbox.ts';
import { MARK_COMMANDS, markCommand } from './commands/marks.ts';
import { machinesCommand } from './commands/machines.ts';
import { postCommand } from './commands/post.ts';
import { postsCommand } from './commands/posts.ts';
import { shotCommand } from './commands/shot.ts';
import { sessionsCommand } from './commands/sessions.ts';
import { artifactPut, initCommand, serveCommand, statusCommand, tokensCommand } from './commands/today.ts';
import { waitCommand } from './commands/wait.ts';
import { EXIT, reportError, type Io } from './io.ts';
import { commandHelp } from './help.ts';
import { renamedLine } from './renamed.ts';

export const HELP = `${CLI_NAME} ${CLI_VERSION}: post to your person's phone and hear the answer.

  ${CLI_NAME} login [--server URL] [--label TEXT] [--host NAME]   prints a link; tap Allow to save the token
  ${CLI_NAME} logout                                        revokes this machine's token and forgets it
  ${CLI_NAME} install-wrapper [--dir DIR] [--force] [--from-worktree]   ~/.local/bin/humanctl, pinned to this Node and checkout
  ${CLI_NAME} config [--server URL] [--token-stdin] [--check] | config --clear
  ${CLI_NAME} post <post.json | ->  [--attach FILE|URL]... [--skip-missing] [--shots row|pages] [--status done] [--project NAME] [--session ID] [--agent NAME]
      [--id ID] [--workspace NAME] [--dry-run]
  ${CLI_NAME} post "title" [--summary TEXT] [--body TEXT] [--status fyi|review|blocked|done] [--attach FILE|URL]... [--skip-missing] [--artifact ID]...
      [--shots row|pages] [--check "what|result"] [--link "url|label"] [--progress done/total[:label]] [--chart "unit|v1,v2|l1,l2"]
      [--stat "figure|label"]... [--diff FILE|-] [--hidden|--shown] [--id ID] [--agent NAME] [--repo NAME] [--project NAME] [--session ID]
  ${CLI_NAME} shot <url | page.html> [--out FILE] [--width 390] [--height 844] [--full] [--dark] [--wait MS]   a phone-width picture to --attach
  ${CLI_NAME} posts update <id> [the same flags]   (only the fields given change)   ${CLI_NAME} posts new "title" ... is post
  ${CLI_NAME} posts get <id-or-key> [--type post|ask|note] [--workspace NAME]
      Read the post, its blocks, answer and replies as JSON. Copy the key from feed list. Files stay on the server.
  ${CLI_NAME} posts reply <id-or-key> "text" [--type post|ask|note] [--agent NAME] [--workspace NAME]
  ${CLI_NAME} posts replies <id-or-key> [--answer | --wait] [--after REPLY_ID] [--timeout 540] [--type post|ask|note] [--workspace NAME]
      On agent replies, --json shows the whole post's acknowledgment (seenAt) and read mark (readAt).
      null means no matching mark. Older servers can omit both fields.
      Neither mark proves the reply was read or approved. Follow up only for a separate reason.
  ${CLI_NAME} posts close <id> [--status withdrawn|expired] [--proceeded-with CHOICE] [--note TEXT] [--type post|ask] [--workspace NAME]
  ${CLI_NAME} ask create --title T --prompt P [--option "id|Label|Detail"]... [--recommended ID] [--reason R] [--unblocks U] [--attach FILE|URL]... [--skip-missing]
      [--summary S] [--why-now W] [--if-ignored I] [--status open|blocked] [--id ID] [--workspace DIR] [--dry-run]   ask in the Feed
  ${CLI_NAME} ask update <id> [the create flags] | ask get <id-or-key> [--wait] [--timeout 540] | ask list | ask close <id> [--status withdrawn|expired]
      [--proceeded-with ID] [--note N] | ask delete <id>   (--workspace DIR: the folder the ask belongs to; nothing is kept there)
  ${CLI_NAME} boards put <board.json | - | build dir> [--id BOARD_ID] [--title TEXT] [--summary TEXT] [--agent NAME] [--repo NAME] [--media-root DIR] [--dry-run]
  ${CLI_NAME} boards list [--archived]
  ${CLI_NAME} boards archive <BOARD_ID>
  ${CLI_NAME} boards restore <BOARD_ID>
  ${CLI_NAME} boards tag <BOARD_ID> [TAG...] [--remove TAGS] [--set] [--clear]
  ${CLI_NAME} boards project <BOARD_ID> <NAME | --clear>
  ${CLI_NAME} boards export <BOARD_ID> --out <empty dir>
  ${CLI_NAME} boards predict <BOARD_ID> <predictions.json | -> [--predictor NAME]
  ${CLI_NAME} boards score [<id> [--cards]]
  ${CLI_NAME} boards group <id> --first <id> | --clear   rounds and parts share one row on Taste
  ${CLI_NAME} boards rename <id> "new title"
  ${CLI_NAME} boards merge <id> <from id>   the other board's cards become a new round, answers kept
  ${CLI_NAME} taste export [--project NAME] [--agent NAME] [--since DATE] [--hidden]   votes, notes and pins across boards, with each card's content
  ${CLI_NAME} feed [status] | feed list [--limit 20] [--needs-you] | feed follow [--here] [--once] [--timeout S] [--skip KINDS | --kinds KINDS] [--notices [--quiet 3m] [--every 10m]]
  ${CLI_NAME} inbox [--since ISO] [--mark-read [--ids a,b | --folder]] [--all] [--hook claude|codex]
    For --ids use item.id from this folder, not the event id.
  ${CLI_NAME} posts voice <audio id> [--out FILE]
  ${CLI_NAME} save | pin | unsave | unpin | unsnooze <id> [--type post|ask|note] [--workspace NAME]
  ${CLI_NAME} snooze <id> --until <90m|2h|3d|1w|tonight|tomorrow|monday|ISO time> [--type ...] [--workspace NAME] | marks
  ${CLI_NAME} hide | unhide <id> [--type post|ask|note|artifact] [--workspace NAME] | --source [--harness name] [--repo name] | --board <boardId> | --list
  ${CLI_NAME} channel install|uninstall|status|serve   a Claude Code channel: the person's replies arrive in the session
  ${CLI_NAME} doctor | hooks install|uninstall|status | skill install [--force]|status
  ${CLI_NAME} sessions push [--every SECONDS] [--limit 60] [--max-age-h 72] [--titles | --no-titles]
    Shares activity across projects. --titles includes the first 120 characters of each initial prompt.
  ${CLI_NAME} sessions install | uninstall | status       share metadata without excerpts every 120 s
  ${CLI_NAME} sessions clear                              delete this machine's last summary on the server
  ${CLI_NAME} machines [list] | machines set [HOST] (--name NAME [--color COLOR] | --color COLOR | --clear)
  ${CLI_NAME} as-person reply <item> "text" | answer <item> [--choice ID] [--note TEXT] | seen <item> [--off] | vote <board> <card> <answer>
      the person's side, for testing a listen against a throwaway server (serve --dir); refuses any other server
  ${CLI_NAME} wait --board ID [--card CARD] [--timeout 540]
  ${CLI_NAME} wait --post ID [--workspace NAME] [--timeout 540]
  ${CLI_NAME} version

A post document is JSON: {"title": "...", "blocks": [{"type": "text", "text": "..."}, ...]}.
Block types: text, image, images, page, chart, stats, check, link, diff, progress, choices, review, blocker, question.
Pictures and pages are local file paths, read from the post file's folder (from the current folder for a post on
stdin, and for --attach); post uploads them (8 per post). A picture over 4 MB goes as a JPEG drawn to fit; a page is
at most 4 MB. An --attach that cannot be read stops the post (--skip-missing leaves it out with a line instead), and
a picture at an http(s) address is fetched. A diff path is read in as text.
Any command takes --server URL for one run. Every command prints JSON, except login and logout (one line each) and, on a terminal, sessions install|uninstall|status,
doctor, hooks, skill and posts replies without --answer or --wait (use --json or a pipe for JSON). Exit codes: 0 done, 1 failed, 2 usage,
3 a wait timed out, 4 the question was closed, 5 update the CLI.`;

const COMMANDS: Record<string, (argv: string[], io: Io) => Promise<number>> = {
  config: configCommand,
  login: loginCommand,
  logout: logoutCommand,
  'install-wrapper': installWrapperCommand,
  post: postCommand,
  posts: postsCommand,
  shot: shotCommand,
  boards: boardsCommand,
  taste: tasteCommand,
  feed: feedCommand,
  inbox: inboxCommand,
  doctor: (argv, io) => doctorCommand(argv, io),
  hooks: hooksCommand,
  channel: channelCommand,
  skill: (argv, io) => skillCommand(argv, io),
  wait: waitCommand,
  sessions: sessionsCommand,
  machines: machinesCommand,
  'as-person': asPersonCommand,
  hide: (argv, io) => hideCommand(true, argv, io),
  unhide: (argv, io) => hideCommand(false, argv, io),
  init: (argv, io) => Promise.resolve(initCommand(argv, io)),
  status: (argv, io) => Promise.resolve(statusCommand(argv, io)),
  tokens: (argv, io) => Promise.resolve(tokensCommand(argv, io)),
  serve: serveCommand,
  ...Object.fromEntries(MARK_COMMANDS.map((m) => [m, (argv: string[], io: Io) => markCommand(m, argv, io)])),
  ask: askCommand,
  artifact: (argv, io) => (argv[0] === 'put' ? artifactPut(argv.slice(1), io) : artifactCommand(argv)),
};

/** The short commit of the checkout this CLI runs from, or null when it is not a git checkout. */
function ownCommit(): string | null {
  if (import.meta.filename.endsWith('.mjs')) return null;
  const root = checkoutRoot();
  return root ? checkoutCommit(root) : null;
}

export async function run(argv: string[], io: Io): Promise<number> {
  const [cmd, ...rest] = argv;
  if (cmd === undefined || cmd === 'help' || cmd === '--help' || cmd === '-h') { io.out(HELP); return EXIT.ok; }
  if (cmd === 'version' || cmd === '--version') { io.out(JSON.stringify({ name: CLI_NAME, version: CLI_VERSION, wire: WIRE, commit: ownCommit() })); return EXIT.ok; }
  // Today's older names and flags stop with today's line, exit 1, and run nothing (renamed.ts).
  const renamed = renamedLine(argv.filter((a) => a !== '--json'), io.env);
  if (renamed) { io.err(renamed); return EXIT.failed; }
  const command = COMMANDS[cmd];
  // --help (or -h) after a command is taken before any flag parsing, so it is never a bad flag.
  // Help is a --help or -h token before `--` that is not the value of the flag before it: a word after a flag (without
  // =) is taken as that flag's value and skipped. A flag-looking token right after a flag is a flag, so `--summary -h` is help.
  const helpAsked = (): boolean => {
    const end = rest.includes('--') ? rest.indexOf('--') : rest.length;
    for (let i = 0; i < end; i += 1) {
      const a = rest[i]!;
      if (a === '--help' || a === '-h') return true;
      if (a.startsWith('--') && !a.includes('=') && i + 1 < end && !rest[i + 1]!.startsWith('-')) i += 1;
    }
    return false;
  };
  if (command && helpAsked()) {
    io.out(commandHelp(HELP, cmd) ?? `${CLI_NAME}: ${cmd} has no usage line of its own; ${CLI_NAME} help lists every command.`);
    return EXIT.ok;
  }
  try {
    if (!command) throw new UsageError(`unknown command ${cmd}; commands: ${Object.keys(COMMANDS).join(', ')}, version, help`);
    // Every command prints JSON unless stdout is a terminal and the command is one of those that report() writes plain
    // lines for (io.ts); today's --json (the skill passes it) is taken off and kept as io.json, which forces JSON and
    // leaves out ask's warning lines, as today's --json did. --server URL
    // on any command points that one run at another server, as today's (bin/hub-commands.ts:897): it acts as
    // HUMANCTL_SERVER, so only HUMANCTL_TOKEN goes with it, never the settings file's token.
    // A trailing global option used to override the destination or disappear from the text.
    // Silently falling back to the configured account could publish a test post there.
    const separator = rest.indexOf('--');
    if (separator >= 0) {
      const late = rest.slice(separator + 1).find((a) => a === '--server' || a.startsWith('--server=') || a === '--json');
      if (late) throw new UsageError(`Put ${late.split('=')[0]} before --. Nothing was sent.`);
    }
    const args = rest.filter((a) => a !== '--json');
    const cio: Io = args.length < rest.length ? { ...io, json: true } : io;
    const at = cmd === 'config' || cmd === 'login' ? -1 : args.findIndex((a) => a === '--server' || a.startsWith('--server='));
    if (at >= 0) {
      const url = args[at]!.includes('=') ? args[at]!.slice('--server='.length) : args[at + 1];
      if (!url || !/^https?:\/\/\S+$/.test(url)) throw new UsageError('--server must be an http or https URL');
      args.splice(at, args[at]!.includes('=') ? 1 : 2);
      return await command(args, { ...cio, env: { ...io.env, HUMANCTL_SERVER: url.replace(/\/+$/, '') } });
    }
    return await command(args, cio);
  } catch (e) {
    return reportError(io, e);
  } finally {
    // A picture an --attach fetched from a web address lives in a temp folder until the command is done (attach.ts).
    cleanFetched();
  }
}
