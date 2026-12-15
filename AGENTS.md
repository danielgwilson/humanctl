# Work in humanctl

Read [README.md](README.md) as a new user, then [CONTRIBUTING.md](CONTRIBUTING.md). Work on the component that owns the behavior and add a regression test.

- The Feed is the default in every working directory. The CLI and server entry points in `bin/*.mjs` load the built app. See [product/README.md](product/README.md) for the workspaces and [the UI registry](product/packages/ui/AGENTS.md) before changing UI.
- The npm skill in `.agents/skills/humanctl` teaches agents how to ask, keep working, read both parts of the answer and post evidence. The hosting source is `docs/hosting.md`. Run `npm run guides:write` after editing either.
- `src/app` and `content/docs` are the public site. Keep it independent of the user’s Feed, old workspaces and agent accounts. All public examples and captures must use invented work.
- `humanctl files` is the previous file workspace CLI. Keep durable mutations, process launches and cross-session observations for this mode registered in `lib/commands.ts`. Read [docs/commands.md](docs/commands.md). The TypeScript source is `bin/humanctl.ts`. Files mode writes a local event log in `~/.humanctl/events.jsonl`. Never run history readers against a personal home during a test.
- `npm ci` installs the repository hook. `npm run app:install` installs the second lockfile. `npm run check` runs the static checks and example tests. Use the focused checks in the contributor guide, including `npm run kit:test` on the archive for end-to-end changes.

## Public repository rules

Real session data, secrets, access links, personal absolute paths, private operating notes, logs, cookies, recordings and local settings do not belong in tracked files or release artifacts. Do not use em dashes in any file. See [docs/repo-hygiene.md](docs/repo-hygiene.md). Use temporary homes, loopback ports and synthetic inputs. Never ask for or publish someone’s database to explain a bug.

`scripts/git-hooks/pre-commit` runs `node scripts/leak-scan.mjs --staged`. Keep denylist patterns in `scripts/leak-patterns.js`, using split literals so the guard cannot flag its own source. Update `npm run leak:selftest` with each pattern. Fix findings at the source. Never bypass the hook. Inspect pictures and archives separately. Keep the source and the exact reviewed archive together for a release.
