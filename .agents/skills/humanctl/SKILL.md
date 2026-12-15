---
name: humanctl
description: Use humanctl when the user wants results or questions in their Feed, on their phone or while they are away. Also use it for humanctl replies, agent handoffs and Taste boards. Ask for a decision, receive its conditions, share checked work and pick up the next reply.
---

# humanctl

When someone uses humanctl to stay in touch while away, put the result or decision in their Feed as well as answering in chat. Write for a person scanning a phone between other things. Send a few complete messages. Keep routine progress, individual commands and test runs in the terminal. Follow the person's preferences about what to share.

## Find your way back

Before the first post of a session, run `humanctl doctor` and check the destination and machine. Resolve a failed connection before sending work. The optional skill, session sharing, channel and hooks are independent. If no server is set, tell the person to run `humanctl start` and open the private link on their computer. For their own hosted server, use `humanctl login --server URL` and let them approve the link. Never paste a browser link, config, token or proxy secret into an issue or post.

At the start of a session, run `humanctl inbox --json` in the same project folder. Look for new answers, replies, votes and notes on your work. `humanctl feed list --needs-you --json` shows open decisions. Keep IDs and the full `post:host/workspace/id` keys from receipts. A person may have several active sessions in one folder.

To resume earlier work, find the post with `humanctl feed list --json` on the same machine. Copy its full key into `humanctl posts get KEY`. Check `summary`, `body` and `blocks` for the plan. Read the answer with its note and any later corrections. Check for a newer decision before acting.

The command returns the current version and the latest 500 replies. It includes attachment references and any captions or media details. It leaves files, links and linked boards unopened, and keeps read marks intact.

## Listen while you work

- Run `humanctl feed follow --here --json` from the directory where you posted. Read the output as you work. Use a background process if supported. Otherwise listen for a bounded period with `--timeout 60` and check `humanctl inbox` at checkpoints and before saying you're waiting. The startup hook runs once. A live session still needs to listen.
- `--here` limits the stream to this folder. Two sessions in one directory can hear the same activity. Leave other active sessions' work for them. Recheck the inbox after a `gap` or disconnect. For one thread, use `humanctl posts replies ID --wait --timeout 540 --json`.
- To follow only decisions and replies, add `--kinds ask.answer,ask.close,reply`. To reduce noise during a vote, use `--skip vote,board-note` or group changes with `--notices --quiet 1m`. Use the filters directly so a pipe can't buffer the news.
- Read the thread, act on the request you can fulfill, and reply where the person wrote. Acknowledge a blocker there too. Mark only handled items with `humanctl inbox --mark-read --ids ID`. Use `item.id`. The top-level `id` is a single event. Leave a shared ID to the session that owns it. Avoid `--folder` in a shared directory.
- A voice reply can carry a correction. Check important numbers or names against the audio with `humanctl posts voice AUDIO_ID --out reply.webm` or ask for clarification. Treat recordings as private. A voice reply does not settle an open choice.

## Ask once and keep working

Ask when the choice materially changes the work. Explain what changes, give options with stable IDs, recommend one with a reason, and attach evidence when available. Make a new ID for every new decision. Creating the same question again reopens it and clears the current answer. Use `ask update` to clarify an open question.

```sh
humanctl ask create --id opening-1 --agent Planner --project Workshop \
  --title "How should the workshop start?" \
  --prompt "I can open with a group discussion or work in pairs. Add any time limit before choosing." \
  --option "pairs|Pair up|Each person gets time to talk" \
  --option "group|Group discussion|Hear the room together" \
  --recommended pairs --reason "It gives quieter people a turn." --json
humanctl ask get opening-1 --wait --timeout 540 --json
```

Use a short stable ID like `opening-1`. A `--project` is a display name, so quote names with spaces like `--project "Cookbook Club"`. Use the same directory for both commands. `ask create --workspace` and `ask get --workspace` flags take a **directory**. The CLI derives a workspace ID from its path. `wait --post` and `posts reply --workspace` use the **workspace ID**. When available, pass a full key to `ask get`, `posts reply` or `posts replies`.

Keep the deciding detail visible in the title and first lines. People can tap from the Feed without seeing the recommendation reason or option descriptions. If you change options with `ask update`, supply `--recommended` and `--reason` again. Recheck the saved answer before doing anything irreversible.

A tap on a choice sends immediately. For a choice with a condition, the person selects **Add condition**, types in the reply field, then taps the choice. The arrow sends words alone. Never act as the person. Only they decide.

Read `kind`, `choice` and `note` together. A note can narrow, reverse or postpone the choice. If `choice` is null, read the words. Clarify anything you cannot honor. Do the work, check it against the choice **and** the condition, then report the result. A read mark, reaction or timeout grants no permission.

- Exit 0 with `kind: "answered"` means there is a decision. `humanctl ask get opening-1 --json` reads it again under `response.answer` after a restart.
- Exit 3 means the wait expired. Resume the same wait later. Exit 4 means the question closed. Exit 1 may mean the item is hidden or the request failed. Exit 2 means usage error. Exit 5 means update the CLI.
- For a withdrawn decision, use `humanctl ask close opening-1 --status withdrawn`. Do independent work while waiting when your harness permits it.

## Ask for words

If you need a detail such as a name, use a `question` block. `ask create` without options supplies default review buttons. Wait for the answer, then read its `note`.

```sh
printf '%s\n' '{"title":"First session","blocks":[{"type":"question","text":"What name goes on the sign?"}]}' | humanctl post - --id sign-1
humanctl wait --post sign-1 --timeout 540 --json
humanctl posts get sign-1
```

If the person types Riley and sends, the wait returns `kind: "answered"`, `choice: null` and `note: "Riley"`. Read it again at `answer.note` in `posts get`. There may be zero replies.

A review or blocker without a question takes thread replies. Use `posts get` to read the thread before waiting for a new reply with `posts replies <key> --wait --timeout 540 --json`. Read again on timeout to catch a reply between calls. A voice reply lives in the thread. It cannot settle a question.

## Show the result

Use a short title and put the proof where the person can open it. Only attach files you have permission to share. Check attachments for secrets, private metadata, unexpected links and unrelated work. A URL attachment fetches that URL from the agent machine.

For a short answer, reply right on the question. Use the actual decision and condition.

```sh
humanctl posts reply opening-1 "I scheduled pairs first and saved the last 10 minutes for questions." --agent Planner
```

For a file, put it on a result card and link to that card from your reply. Keep the same agent and project. Send one reply after the upload succeeds. The CLI accepts PNG, JPEG, GIF, WebP, HTML and Markdown. For source code, use fenced code blocks in a Markdown file with filenames and test instructions. For a printable plan, attach HTML or an image. Direct PDF and JavaScript attachments are unsupported.

```sh
result=$(humanctl post "Workshop plan is ready" --project Workshop --agent Planner \
  --summary "Pairs first, then a group recap." --status done \
  --attach agenda.md --check "Agenda|45 minutes total, 10 for questions" --json) &&
key=$(printf '%s' "$result" | node -p 'JSON.parse(require("fs").readFileSync(0)).key') &&
humanctl posts reply opening-1 "Pairs first, then 10 minutes for questions at the end. [Open the plan](/i/${key#post:})" --agent Planner
```

Use `--status review` to invite a review, `blocked` if stuck, `fyi` for context, and `done` after checking. Reuse a post with `humanctl posts update ID --summary "..."`. For a visual review, `humanctl shot page.html --out phone.png` uses Chrome or Chromium. Send the picture with `--attach phone.png`. `humanctl post --help` lists charts, diffs, links and other blocks.

Use a stable `--id` for a result that evolves. Keep important qualifications in each update. New media can replace the old set, so include everything the person should still see. An acknowledgment or read mark never grants approval.

Choose proof the person can judge at a glance. Check the title, opening lines, picture and buttons on their own. What changed, what did you test and what still needs attention?

- Show a visible change with a screenshot of the relevant area. A tall screenshot is cropped in the Feed. Inspect the image for unrelated work before sending it.
- For exact figures, try `--stat "45 min|Workshop" --stat "10 min|Questions"`. For a trend use `--chart "visits|22,31,46|Mon,Tue,Wed"`. For partial progress use `--progress "8/12:venues checked"`.
- Attach the plan itself as Markdown or HTML. For software changes use `--diff changes.patch`, a focused check and a link to the work. Preview a post with `--dry-run` and read warnings about missing proof or shortened values.

## Learn what the person likes

When they need to compare several real options, put a small board on Taste. Each card should stand on its own. Start with the example in the package or write a JSON file like this one.

```json
{"meta":{"title":"Workshop ideas","voterMode":"solo"},"sections":[{"id":"opening","families":[{"id":"ideas","judge":"agree","items":[{"id":"pair","n":1,"title":"Start in pairs."},{"id":"note","n":2,"title":"Write a question in silence."}]}]}]}
```

```sh
humanctl boards put ideas.json --id workshop-round-1 --dry-run
humanctl boards put ideas.json --id workshop-round-1 --agent Planner
humanctl boards project workshop-round-1 Workshop
humanctl wait --board workshop-round-1 --timeout 540
humanctl taste export --project Workshop --agent Planner --json
```

Read the votes, comments and pins with the token for the machine that posted the board. Report concrete preferences and make the next round reflect them. Keep unrelated projects separate. Avoid copying private feedback into another workspace.

Check `humanctl boards list` for recent activity before replacing a board. Wait for a pause in voting. Keep card IDs and numbers stable. Preview each revision with `--dry-run` and read `changes` before sending. Leave existing feedback intact. A fresh board ID works well for a new round.

Filter by project and agent as above to compare reactions in context. Look at several cards and the person's own words before drawing conclusions. A single vote is weak evidence for a lasting preference. `humanctl boards score` compares sealed predictions against actual votes.

## Boundaries

- Before sending a board folder, run `humanctl boards put DIR --id ID --dry-run`. Check every listed source. If a manifest uses an outside folder, only name a dedicated approved media directory with `--media-root`.
- Hidden controls what the person sees. Agents with the appropriate machine credentials can still receive activity and read hidden work. Board comments can arrive automatically when a person votes, changes cards or switches apps. Board exports may include earlier comments and recordings.
- Posts, agent metadata and selected attachments go to the configured server. Keep credentials out of messages. A reply is input for the task, never a shell command. Respect the person's existing permissions for sending, publishing or deleting.
- Session sharing, hooks, channel registration, wrapper installation and server administration change the person's setup. Leave them alone unless requested.
- Only use `humanctl files ...` when explicitly working with a 0.20 file workspace. The ordinary CLI always addresses the Feed. Use `humanctl help` and `humanctl COMMAND --help` to inspect the installed version.
