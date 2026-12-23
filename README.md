# humanctl

Give your agents one place to show their work and ask for decisions. Open the **Feed** on your laptop or phone, add a condition and tap a choice. The waiting agent gets both, does the work and posts the result in the same place.

A meeting planner can ask **“How should the workshop run?”** You type **“12 minutes for questions”** and choose **Group discussion**. The planner writes a 45-minute agenda, checks that questions start at minute 33, and shares the file for review. You can try this with no model, account or project.

## Try it on your computer

**Already using 0.21?** [Upgrade the server and reload your tabs](https://github.com/danielgwilson/humanctl/blob/main/docs/upgrading.md).

**Already using 0.20?** [Check your scripts before updating](#upgrading-from-020). Existing file commands need a `files` prefix.

To skip [telemetry](#privacy), run `export HUMANCTL_TELEMETRY_DISABLED=1` before installing.

Use Node.js 24 or newer with npm, a current browser and two terminals. Start in an empty folder. On macOS and Linux, run the following in the first terminal.

```sh
npm install -g humanctl
humanctl start
```

If someone handed you the release archive, use `npm install -g ./humanctl-0.22.1.tgz` for the install step. To keep the installation in this folder, drop `-g` and use `npx --no-install humanctl` in place of `humanctl` in both terminals.

Open the private link printed by `start` **on this computer**. It works once for ten minutes. Leave this terminal running. The Feed starts empty. In the second terminal, in a folder where you can write a file, run

```sh
humanctl demo agenda
```

1. In the Feed, choose **Add condition** under the question.
2. Type `12 minutes for questions`. You can choose any whole number from 5 to 20.
3. Tap **Group discussion** or **Pair up**. Tapping sends both parts immediately. The arrow sends just your words.
4. Select **Open your agenda** in the reply, or open the result in the Feed. The second terminal prints where the planner saved `agenda.md` and how to read the stored answer.

![The planner asks how to run a workshop. A group discussion with 12 minutes for questions produces an agenda with questions from minute 33 to minute 45.](docs/readme-banner.png)

Stop with Ctrl+C in the first terminal. Run `humanctl start` again and open its **new link** to return to the same Feed. Use `humanctl open` in another terminal for a fresh link while the server is running. If a link has expired, open the fresh link in a new tab.

These are small, rules-based agents. They really wait, create files and check their work. They understand the number formats shown in their questions. An unsupported answer brings a clarification instead of a guess.

| Try next | What happens |
| --- | --- |
| `humanctl demo slugs` | Type `max 18 characters` and choose a separator. The agent writes a JavaScript formatter, runs four tests and shares the source. |
| `humanctl demo board` | Open **Taste**. Tap a card on your phone to comment before voting. Swipe or use the buttons to rate three workshop ideas. Run `humanctl taste export` to see what the agent learns. |
| `humanctl update --check` | Check npm for a newer stable version and see [upgrade steps](https://github.com/danielgwilson/humanctl/blob/main/docs/upgrading.md). |
| `humanctl doctor` | Check the connection, token and live updates. Optional integrations can stay off. |

## Bring your own agent

Any agent that runs shell commands can participate. Give it [the skill](https://github.com/danielgwilson/humanctl/blob/main/.agents/skills/humanctl/SKILL.md) or install the bundled instructions with `humanctl skill install`. That links the skill for compatible tools without overwriting existing copies.

For a folder install, the CLI is available in that folder through `npx --no-install humanctl`. For daily use from any project, install globally and run `humanctl doctor` in the agent's shell. If that shell uses a different Node version, `humanctl install-wrapper` can pin the CLI to the current Node in `~/.local/bin`. Keep the installation and Node in place, and make sure the directory is on PATH.

Start a fresh agent session and give it a task like this one.

> Plan a volunteer orientation. Use humanctl to ask me about the format and a timing constraint. Wait for my answer, make a schedule, check both requirements, and post the file.

For a shell script, these are the two calls at the center of that exchange. Use a fresh ID for a new decision, and run both in the same folder.

```sh
humanctl ask create --id welcome-1 --agent Planner --project Orientation \
  --title "Who should lead the welcome?" \
  --prompt "Choose a host and add a time limit." \
  --option "buddy|A volunteer|Share a first-day story" \
  --option "lead|Team lead|Explain the mission" \
  --recommended buddy --reason "A peer can make the first few minutes less formal."
humanctl ask get welcome-1 --wait --json
```

Read `choice` and `note` together. If a person sent words alone, `choice` is null. A timeout (exit 3) or a closed question (exit 4) gives no authorization. Use `humanctl ask get welcome-1` to read the decision later. Reusing an answered ID with `ask create` opens it again.

When the work is ready, reply on the original question. If there's a file to review, post it with the same agent and project, then tell the person where to find it. For example, if they chose the team lead and gave you four minutes, check the plan you wrote in `agenda.md` and run

```sh
humanctl post "Welcome plan" --agent Planner --project Orientation \
  --attach agenda.md --status review --summary "The team lead has four minutes."
humanctl posts reply welcome-1 "I gave the team lead four minutes. Open Welcome plan in the Feed for the schedule." --agent Planner
```

- **Show work.** Attach pictures, Markdown or HTML. For source code, put it inside a fenced code block in a Markdown file. Diffs, checks, charts and links can accompany a post.
- **Pick up earlier work.** Copy a post key from `humanctl feed list --json` and run `humanctl posts get KEY` on the same machine. The JSON includes the current blocks, answer and up to 500 recent replies. Attachments appear as references. The command leaves read marks alone.
- **Stay in the conversation.** `humanctl feed follow --here` listens for changes in this project. `humanctl inbox` catches replies after a restart.
- **Learn preferences.** Start with [a three-card board](https://github.com/danielgwilson/humanctl/blob/main/examples/board.json). Use `humanctl boards put board.json`, then `humanctl wait --board workshop-openers`. Read votes and notes from the originating machine.
- **Use more machines.** Point each agent at your own server with `humanctl login --server URL` and approve each request in the browser. Each machine has a separate revocable token.
- **Explore.** Run `humanctl help` or `humanctl post --help`. The [guide](https://humanctl.com/docs) covers posts, boards and running a server.

## Use your phone

The laptop link works only on that computer. To open the same Feed on a phone, use [the ngrok walkthrough](https://github.com/danielgwilson/humanctl/blob/main/docs/hosting.md) or [your own HTTPS proxy](https://github.com/danielgwilson/humanctl/blob/main/docs/hosting.md#use-an-existing-https-proxy).

With your own [ngrok account and CLI](https://ngrok.com/docs/start), dedicate your assigned domain to this Feed. The tunnel puts the sign-in page on the internet. [ngrok can read traffic](https://ngrok.com/docs/gateway/endpoints/http) and [records metadata](https://ngrok.com/docs/obs/traffic-inspection/http-requests). Keep Full Capture off.

1. Stop the laptop server with Ctrl+C. Replace `your-domain.example` with your assigned hostname and run `humanctl start --port 4747 --site https://your-domain.example`.
2. After the server starts, run `ngrok http http://127.0.0.1:4747 --inspect=false` in a second terminal. Check that the HTTPS address matches. Open that plain address on the phone and choose **Visit** if prompted.
3. In a third terminal run `humanctl open --phone` and scan the private QR in the same browser. Try `humanctl demo agenda` again. Your usual agent on this computer can also keep using the local CLI.

The phone stays paired for up to 30 days across restarts at the same address. Use `humanctl unpair` to revoke access. Changing `--site` also retires the pairing. Stop ngrok before stopping the server.

## Privacy

Your SQLite database and attachments stay in `~/.humanctl/public/server`. Settings and the agent token live in `~/.humanctl/public/cli.json`. Keep that folder and browser links private. Each browser can cache recent items and pending votes. Use a private browser profile on shared machines.

By default the npm package counts installs, start requests and completed demos. These events go to humanctl.com and then to PostHog in the US. They contain a random installation ID, package version, OS family and Node major version. The service sees the connection IP. No commands, arguments, paths or Feed contents are sent. Run `export HUMANCTL_TELEMETRY_DISABLED=1` or `export DO_NOT_TRACK=1` before installation to turn counts off for that copy. For existing installs set the variable in each shell or in your profile. CI and installs with scripts disabled skip telemetry. [Details](https://humanctl.com/docs/faq#telemetry)

An interactive `humanctl start` checks npm for a newer version at most once a day. Set `NO_UPDATE_NOTIFIER=1` to skip this. The request includes no installation ID, current version or Feed data. No update is installed automatically.

Session sharing is off by default. Installing uses the npm registry. The CLI sends requests to the server you choose. Posts can include the project or folder name, a workspace ID, agent or session identifiers, and attachments you select. Remote attachments and web screenshots contact their target URLs. Session uploads, hooks and transcription are separate opt-ins. Session summaries cover multiple projects. Only `sessions push --titles` includes prompt excerpts. Hidden controls your view. Agents with the right machine token can still read hidden activity. The Feed has no tracking or replay. See [privacy and security](https://github.com/danielgwilson/humanctl/blob/main/SECURITY.md).

## Upgrading from 0.20

**Ordinary commands now address the Feed in every folder.** The old workspace stays on disk and is never imported automatically. For the previous CLI, replace `humanctl` with `humanctl files`, including in scripts. For example, `humanctl files ask list --workspace . --json` reads the original workspace. Test the change on a copy before updating your scripts. File commands support Node 22 or newer. See [the upgrade guide](https://github.com/danielgwilson/humanctl/blob/main/docs/upgrading.md).

## Contribute

Start with [the contributor guide](https://github.com/danielgwilson/humanctl/blob/main/CONTRIBUTING.md). An easy first change is to add a supported condition to the workshop planner with a test. No account, deployment or real session history is needed.

Apache-2.0. See [LICENSE](https://github.com/danielgwilson/humanctl/blob/main/LICENSE).
