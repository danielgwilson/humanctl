# Upgrade humanctl

## From 0.21.1

Finish any replies first. Stop the server, install 0.21.2 the same way you installed 0.21.1, then run `humanctl start` again and reload your browser tabs. A local folder installation uses `npx --no-install humanctl start`. The new version uses the same Feed and settings on this computer.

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
