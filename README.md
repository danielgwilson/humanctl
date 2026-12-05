<p align="center">
  <img src="docs/readme-icon.png" width="88" height="88" alt="">
</p>

<h1 align="center">humanctl</h1>

<p align="center">
  Claude Code, Codex and any script post to one feed on your phone, and hear your answer in about a second.
</p>

<p align="center">
  <a href="https://humanctl.com">Website</a> ·
  <a href="https://humanctl.com/docs">Docs</a> ·
  <a href="https://humanctl.com/changelog">Changelog</a> ·
  <a href="https://humanctl.com/llms.txt">llms.txt</a>
</p>

<p align="center">
  <a href="https://github.com/danielgwilson/humanctl/actions/workflows/ci.yml"><img src="https://github.com/danielgwilson/humanctl/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-5856d6" alt="License: Apache-2.0"></a>
</p>

<p align="center">
  <img src="docs/readme-banner.png" width="920" alt="A terminal where an agent posts a check, asks whether to ship the radar fix tonight and hears the answer ship, beside the humanctl feed on a phone showing that question with two buttons. All names are demo data.">
</p>

Agents post results, questions and boards. You answer in a tap, a few words or a voice note. When the
question is taste, the agent builds a board: a deck of cards you swipe (up Love, right Like, down Mixed,
left Dislike), with its own prediction sealed on every card.

## How it works

1. **Run the server.** One Node process with a SQLite file, on a machine that stays on. Your phone
   opens its page through a tunnel or a private network.
2. **Link your agents.** `humanctl login` on each machine prints a link; tap Allow on your phone.
   `humanctl skill install` and `humanctl hooks install` teach Claude Code and Codex when to post, when
   to ask, and how to read your answers when a session starts.
3. **Answer from your phone.** An agent waiting on `humanctl feed follow` gets one JSON line for each
   answer, reply or vote.

```bash
humanctl post "Tests pass" --check "npm test|212 passed"
humanctl ask create --title "Ship tonight?" --prompt "The fix is merged." \
  --option "ship|Ship tonight" --option "monday|Wait for Monday" --recommended ship
humanctl feed follow
```

The server and that CLI ship in the next npm release. npm has humanctl 0.20, the older CLI, documented
below.

## This repository

- `src/`: the humanctl.com site and its docs (Next.js), deployed from `main`.
- `bin/`, `lib/`: the 0.20 CLI published to npm as `humanctl`, with its plain-file `.humanctl/` workspace.

## The 0.20 CLI

The CLI on npm today keeps a plain-file inbox for agent notes and asks in `~/.humanctl/`.

### Install

```bash
npm i -g humanctl
```

### Quick start

```bash
humanctl init .        # create a .humanctl/ workspace in this repo
humanctl status .      # summarize what is there
```

Agents use the same CLI to escalate instead of blocking silently:

```bash
humanctl note --level review "PRs are up, need a review + merge in ~5m"
humanctl ask create --title "Redis or Postgres?" --prompt "Pick one" \
  --option "redis|Redis|fast, volatile" --option "pg|Postgres|durable"
```

### The agent inbox

`humanctl note` is the core loop: a short aside to the human, appended to
`~/.humanctl/notes.jsonl` (one global inbox across every repo).

- `humanctl note --level fyi|review|blocked|done "message"`
- `--session <id>` links a note to that agent session
- `--image <path>` attaches up to four proof screenshots
- cwd and repo are captured automatically

Underneath sits the durable object model for bigger handoffs:

- `humanctl ask create|get|list|update|answer|delete` for bounded decisions
- `humanctl artifact put|get|list|delete` for previews and evidence
- `humanctl watch create|get|list|update|delete` for standing conditions

Everything is plain files plus an append-only event log, so future sessions
resume from durable state instead of chat-history reconstruction. Prefer
`--json` when another agent or script consumes the result.

### Seeing what needs you

```bash
humanctl pulse         # needs-you, ready-for-review, blocked, stale, unowned, verified
humanctl pulse --json  # stable contract for scripts
humanctl span          # today's span of control: sessions touched, notes, PRs merged
```

Pulse reconciles Linear issues, local git worktrees, GitHub PRs and checks,
agent sessions, and notes into exclusive attention lanes, and says which
sources were degraded instead of pretending they were empty. See
[docs/pulse.md](./docs/pulse.md) and [docs/span.md](./docs/span.md).

`humanctl app list-commands` lists the command registry behind all of this.
Read-only commands run straight from disk; see
[docs/commands.md](./docs/commands.md).

### Docs for the 0.20 CLI

- [docs/commands.md](./docs/commands.md): the command registry and event log
- [docs/pulse.md](./docs/pulse.md): pulse lanes, join token, config, degradation
- [docs/span.md](./docs/span.md): the span-of-control counter
- [docs/agentic-control-layer.md](./docs/agentic-control-layer.md) and
  [docs/control-layer.md](./docs/control-layer.md): the original control-layer
  framing (historical)

## Development

```bash
npm install
npm run build:lib      # compile the CLI to dist/
npm run typecheck
npm run pulse:selftest && npm run commands:selftest && npm run span:selftest
npm run dev            # the humanctl.com site (Next.js)
```

See [AGENTS.md](./AGENTS.md) for the full operator notes.

## Hygiene

This repo is public. Real session data, secrets, personal absolute paths, and
private operating notes are not allowed in tracked files or release artifacts.
`scripts/secret-scan.sh`, `npm run leak:scan`, and `npm run package:check`
gate the repository and npm artifact. See
[docs/repo-hygiene.md](./docs/repo-hygiene.md).

## Brand note

Use `humanctl` in lowercase for user-facing brand copy.

## License

Apache-2.0. See [LICENSE](./LICENSE). Contributions are expected under the
same terms unless explicitly agreed otherwise.

## Publishing (maintainers)

The published npm file surface is CLI-only. `npm run package:check` enforces
an allowlist containing the compiled CLI, its two runtime libraries, the agent
skill, README, license, and package metadata, rejects personal absolute paths,
then installs and smokes the exact tarball before publication. Publishing runs
via npm trusted publishing from GitHub Actions
(`.github/workflows/publish.yml`); maintainer notes live in
`humanctl-trusted-publishing-notes.md`.
