# Upgrade humanctl

## Check for an update

From 0.22.1, run `humanctl update --check` on the server computer. It shows the installed and latest stable versions and prints upgrade steps when a newer version exists. For scripts, add `--json`. An explicit check contacts npm even when automatic checks are off, unless npm is in offline mode. Older installations can use `npm view humanctl version`.

Interactive starts check npm in the background at most once a day. The cache at `~/.cache/humanctl/last-update-check` holds only a timestamp. To disable automatic checks, set `NO_UPDATE_NOTIFIER=1`. They also stay off in CI, without a terminal, during offline operation, when telemetry is disabled or when the install script did not create a marker. A failed lookup leaves the Feed running. Neither check installs software or restarts the server.

## From 0.21 or 0.22

The 0.22 package counts installs, start requests and completed demos by default. Run `export HUMANCTL_TELEMETRY_DISABLED=1` before upgrading to opt out. See [privacy](../README.md#privacy).

The server supplies the app to every browser, including paired phones. Finish sending replies and recordings before stopping it. On the computer that runs the Feed, update the same installation under the same account. Keep your data and settings.

For a global installation, stop the server and run

```sh
npm install -g humanctl@0.22.1
humanctl --version
humanctl start
```

For a folder installation, run `npm install humanctl@0.22.1` in that folder and use `npx --no-install humanctl` for both commands. For a managed server, have the operator update the package and restart the service with its existing configuration.

Reload open tabs on each device. On a Board, open a card and edit one of your comments. The editor should appear in the thread. Voice transcription still requires [server configuration](hosting.md). When enabled, the words appear as saved card comments.

## From a 0.20 file workspace

The first npm package in the 0.21 series is 0.21.1. The v0.21.0 Git tag exists, but its publish step failed before reaching npm.

The 0.21 CLI sends ordinary commands to the Feed, including from a folder containing `.humanctl/manifest.json`. It does not upload old work. **Update scripts before changing the global binary.** Prefix all previous commands with `humanctl files` or keep those scripts pinned to `humanctl@0.20.0`. The two modes can use the same ID for unrelated items.

| 0.20 command | Read or edit the same files in 0.21 |
| --- | --- |
| `humanctl status .` | `humanctl files status .` |
| `humanctl ask list --workspace . --json` | `humanctl files ask list --workspace . --json` |
| `humanctl ask get plan --json` | `humanctl files ask get plan --json` |
| `humanctl ask answer plan --choice go` | `humanctl files ask answer plan --choice go` |
| `humanctl artifact get plan` | `humanctl files artifact get plan` |
| `humanctl watch list` | `humanctl files watch list` |

### Try a copy first

From the old workspace, on macOS or Linux, make a private copy of the workspace data and install the new version into a separate folder. Copy other inputs too if your scripts refer to them. Keep your original private.

```sh
sample=$(mktemp -d)
cp -R .humanctl "$sample/.humanctl"
npm install --prefix "$sample/tools" humanctl@0.21.2
cd "$sample"
./tools/node_modules/.bin/humanctl files status .
./tools/node_modules/.bin/humanctl files ask list --workspace . --json
```

For a candidate, replace `humanctl@0.21.2` with the absolute path to its `.tgz`. Compare a decision and its note with the old CLI. Try changes only in the copy. Some older commands also read local session files or write a home-level event log. The [automated copy check](../scripts/upgrade-check.mjs) uses two temporary homes.

File commands still run with Node 22. For the new Feed use Node 24 or newer and [start a private Feed](../README.md#try-it-on-your-computer). Old folder-based waits continue to look for file answers. Finish or restart each outstanding wait with the matching mode. An agent should never convert a historical approval into a new instruction.

### Roll back to 0.20

If you changed the global installation, run `npm install -g humanctl@0.20.0` and restore the previous script commands. The same file workspaces still work. A local trial leaves the global install alone. Keep any new Feed data private in `~/.humanctl/public`. The old version cannot read it.
