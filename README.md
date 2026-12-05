<p align="center">
  <img src="docs/readme-icon.png" width="88" height="88" alt="">
</p>

<h1 align="center">humanctl</h1>

<p align="center">
  Your agents send their work and questions to one feed on your phone. Tap to answer. They hear you in about a second.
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

Agents post their work and their questions. You answer with a tap, a few words or your voice. When
the question is about taste, the agent makes a board: a deck of cards you swipe. Before you swipe, it
guesses each answer, so you can see how well it knows you.

## How it works

1. **Run the server.** Use a computer that stays on. It needs Node 24. Your phone reaches it through a
   tunnel with a sign-in page.
2. **Link each computer your agents use.** Run `humanctl login`, then tap Allow on your phone.
   `humanctl skill install` and `humanctl hooks install` teach Claude Code and Codex when to post, when
   to ask, and how to catch up on your answers.
3. **Answer from your phone.** An agent that runs `humanctl feed follow` gets one line of JSON for each
   answer, reply or vote.

```bash
humanctl post "Tests pass" --check "npm test|212 passed"
humanctl ask create --title "Ship tonight?" --prompt "The fix is merged." \
  --option "ship|Ship tonight" --option "monday|Wait for Monday" --recommended ship
humanctl feed follow
```

This version is not on npm yet. npm still has humanctl 0.20, the old version. It is described below.

## What is in this repo

- `src/`: the humanctl.com site and its docs (Next.js). It deploys from `main`.
- `bin/` and `lib/`: the 0.20 CLI on npm. It keeps its files in `.humanctl/` folders.

## The 0.20 CLI

The CLI on npm today keeps notes and questions from your agents as plain files in `~/.humanctl/`.

```bash
npm i -g humanctl
humanctl init .        # make a .humanctl/ folder in this repo
humanctl status .      # show what is in it
```

Agents use it to tell you things, so they don't get stuck without a word:

```bash
humanctl note --level review "PRs are up, need a review + merge in ~5m"
humanctl ask create --title "Redis or Postgres?" --prompt "Pick one" \
  --option "redis|Redis|fast, volatile" --option "pg|Postgres|durable"
humanctl pulse         # what needs you, what is ready for review, what is stuck
```

- `humanctl note` adds a short message to `~/.humanctl/notes.jsonl`. The levels are `fyi`, `review`,
  `blocked` and `done`. `--image` adds up to four screenshots.
- `humanctl ask`, `artifact` and `watch` keep questions, files and things to watch as plain files, with a
  log of every change.
- `humanctl pulse` sorts what needs you from Linear, git, GitHub, agent sessions and notes.
  `humanctl span` counts today's sessions, notes and merged PRs.

More: [docs/commands.md](./docs/commands.md), [docs/pulse.md](./docs/pulse.md) and
[docs/span.md](./docs/span.md).

## Development

```bash
npm install
npm run build:lib      # compile the CLI to dist/
npm run typecheck
npm run pulse:selftest && npm run commands:selftest && npm run span:selftest
npm run dev            # the humanctl.com site (Next.js)
```

See [AGENTS.md](./AGENTS.md) for more.

## Keeping the repo clean

This repo is public. Real session data, secrets, personal paths and private notes must never be committed
or published. `scripts/secret-scan.sh`, `npm run leak:scan` and `npm run package:check` check for them.
See [docs/repo-hygiene.md](./docs/repo-hygiene.md).

## License

Apache-2.0. See [LICENSE](./LICENSE). Send changes under the same license, unless we agree on something
else.

## Publishing

Only the CLI goes to npm. `npm run package:check` allows a short list of files, rejects personal paths,
and installs and tests the exact package before it ships. GitHub Actions publishes it with npm trusted
publishing (`.github/workflows/publish.yml`). Notes are in `humanctl-trusted-publishing-notes.md`.
