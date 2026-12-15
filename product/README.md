# The humanctl app

Start in [the repository root](../CONTRIBUTING.md). `npm run app:install` installs these workspaces from their own lockfile. `npm run build:lib` builds the CLI, server and browser files for the npm package. The site under `../src` has its own build.

## Follow an exchange

- `apps/cli/src/commands/ask.ts` turns a decision into a post with a choices block. `commands/posts.ts` reads a complete thread. `origin.ts` derives the workspace from the folder. A full key identifies a stored post across folders on a machine.
- `packages/api` defines requests, responses, blocks and the version handshake. `apps/server` checks the browser or machine identity, validates writes and scopes reads. `packages/db` holds SQLite, the event log, projections and attachments. `apps/server/src/local.ts` handles first run, one-use links and pairing.
- `apps/web` renders the Feed and Taste. Screens compose [UI components](packages/ui/README.md). `packages/board` handles card order, votes, offline synchronization and results. Server events update other open views and waiting agents.

## Change a behavior

Read [the state machines](docs/state-machines.md) before editing asynchronous interactions. Reproduce the issue with synthetic data. Test the transition, saved result and failure path. For a schema edit regenerate `packages/api/openapi.json` with `npm run openapi -w @humanctl/api` from this folder. Review the diff and keep old data readable.

`npm run gates` runs type checks, lint and UI checks. `npm test -w @humanctl/web` builds the browser app before running browser tests. `npm test` runs the workspaces in sequence. See [the contributor guide](../CONTRIBUTING.md) for setup.
