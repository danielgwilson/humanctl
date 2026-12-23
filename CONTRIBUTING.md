# Contribute to humanctl

You can make a first change with Git, Node 24 and a text editor. Use a local clone on macOS or Linux. No account, API key or running agent is needed for tests. To try the product first, follow the [quickstart](README.md#try-it-on-your-computer).

## Report a problem

Open an issue here with what you tried, what happened and what you expected. Include the output of `humanctl --version` without local paths, the server version if known, and your operating system and browser. A small example with invented data helps us reproduce it. For security concerns, follow [the private reporting instructions](SECURITY.md).

Keep discussion and review on the original issue or pull request. If you send a fix, link the issue and include a regression test. Changes to the installed app reach users when a new package is published and their server is upgraded. Check the [release notes](https://github.com/danielgwilson/humanctl/releases) for the version that includes a fix.

## Make a small change

The meeting planner is a working example of a shell agent. Try adding a phrase such as `Set aside 12 minutes for questions`.

1. Run `node --test scripts/examples.test.mjs`. These tests use Node alone and work before installing packages.
2. In `scripts/examples.test.mjs` add an assertion in the agenda test. Use `assert.equal(limitFor('agenda', 'pairs', 'Set aside 12 minutes for questions'), 12)`. Run the test again and observe it fail.
3. Edit `limitFor` in `examples/work.mjs`. Keep the numeric bounds and reject extra instructions that the example cannot honor. Add a rejection case. Run `node --test scripts/examples.test.mjs` again.

The tests generate both agenda formats for every supported duration and run the generated JavaScript formatter with both separators at every allowed limit. For other areas see [how the app fits together](product/README.md).

## Set up a checkout

Use the Node version in `.nvmrc` to reproduce a release. The site and the product have separate lockfiles. `npm ci` also sets this checkout’s Git hooks directory to `scripts/git-hooks` for the pre-commit privacy scan.

```sh
npm ci
npm run app:install
npm run build:lib
node dist/bin/humanctl.mjs --help
```

`npm run dev` starts the public site. `npm run build` builds that site. The installed product has its own browser app and server. To try those from a checkout without reading your usual settings, use two terminals in the repo root. Keep the temporary path private and replace `/tmp/your-test-home` in the second terminal with the path printed by the first.

```sh
unset HUMANCTL_SERVER HUMANCTL_TOKEN HUMANCTL_CONFIG HUMANCTL_DATA_DIR
test_home=$(mktemp -d)
echo "$test_home"
HOME="$test_home" node dist/bin/humanctl.mjs start --port 0
```

```sh
unset HUMANCTL_SERVER HUMANCTL_TOKEN HUMANCTL_CONFIG HUMANCTL_DATA_DIR
HOME=/tmp/your-test-home node dist/bin/humanctl.mjs demo agenda
```

Use fresh terminals for these steps. The commands clear connection overrides in those shells. Use synthetic work only. Stop the server with Ctrl+C.

## Test the package

For browser tests install Chrome or set `HUMANCTL_CHROME` to a Chromium executable. The following commands use disposable data and local servers. Package installation needs npm registry access. `publish:check` packs into `output/`, installs and inspects that archive, and runs npm's offline dry run. It cannot publish. Use an explicit filename if there are multiple archives.

```sh
npm run check
npm run legacy:test
npm run build:lib
npm run publish:check
npm run kit:test -- output/humanctl-*.tgz
npm run privacy:check -- output/humanctl-*.tgz
npm run upgrade:check -- output/humanctl-*.tgz
npm run build
npm run site:check
```

- `kit:test` uses the real package, server and workers. It simulates the person in a browser. It checks both generated files, a changing question, restart, votes, comments and two different accounts using the same port and browser. It also exercises the skill links, pinned CLI and session-start commands in a temporary home, then checks that removing the hooks preserves unrelated settings. Set `HUMANCTL_EVIDENCE` to an empty private directory for captures. Set `HUMANCTL_WEBKIT` to a Playwright WebKit executable for a second engine.
- `privacy:check` tests isolated settings, an interactive attachment, session sharing and destination changes. It inspects synthetic requests and writes temporary service files with the service manager disabled. Set `HUMANCTL_PREVIEW_TOUCH=1` to test touch input inside the attachment instead of a pointer click. `upgrade:check` makes and copies a workspace with the published 0.20.0 CLI. An optional second argument supplies a local copy of that registry tarball. Set `HUMANCTL_NODE22` to a Node 22 executable to check file reads there too.
- On Linux with `strace`, run `npm run runtime:check -- output/humanctl-*.tgz`. This traces server and CLI network and file access during a local exchange in a temporary home. It excludes npm installation and the browser. Only the counts and pass conditions survive cleanup.
- On Linux, with nginx, OpenSSL and util-linux `script` available, run `npm run phone:check -- output/humanctl-*.tgz`. It uses the [documented proxy](docs/hosting.md), a temporary certificate and a phone-sized browser. It decodes a terminal QR and tests pairing, answering, restarting, changing the address and revoking. The warning screen is simulated. A physical camera, mobile OS, ngrok account and private network still need separate testing.
- `npm run app:test` runs every product workspace including browser suites. For UI catalog tests set `HUMANCTL_CHROME` or install the pinned shell with `npm --prefix product run browser:install -w @humanctl/ui`. Run just one workspace with `npm --prefix product test -w @humanctl/cli`, replacing `cli` with `web`, `server`, `api`, `db`, `board` or `ui`.

## Send a change

Keep the change focused, include a test, describe what you saw and list the checks you ran. For UI changes include a small screenshot with invented data. Never include real work, browser links, agent logs, home paths or credentials. Check the staged diff, including generated files. See [repository hygiene](docs/repo-hygiene.md) and [security](SECURITY.md) before sharing anything.

Edit agent instructions in `.agents/skills/humanctl/SKILL.md` and hosting instructions in `docs/hosting.md`. Run `npm run guides:write` to update their website copies. For release verification see [the release checklist](docs/releasing.md).

## Check telemetry

See [the event list and verification steps](docs/telemetry.md). Contributor installs and the package test fixtures skip telemetry. The public site tests intercept requests to check the payloads without sending them.
