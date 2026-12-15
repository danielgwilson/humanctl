# How state changes in humanctl

Start with a question that an agent posted. A person opens it on a phone, adds a condition and taps an answer. Halfway through, the phone loses its connection. What should the person see on a laptop? What should the agent do if it was waiting?

## Follow the answer

1. [The CLI](../apps/cli/src/commands/ask.ts) builds a post with choices. Creating the same question again can reopen it. Editing the post preserves the existing answer by default. [Exercise both paths](../apps/cli/test/ask.e2e.test.ts).
2. [The page](../apps/web/src/screens/use-answer.ts) tracks the write while the phone waits for confirmation. If the server saved the answer but the phone missed the reply, a retry still belongs to the first submission. [See the browser test](../apps/web/test/answer-retry.e2e.test.ts) and [the matching server test](../apps/server/test/answer-idempotency.test.ts).
3. [The event handlers](../packages/db/src/project.ts) update the stored view of the item. [The wait rules](../packages/db/src/waits.ts) decide whether it still needs a response. [Feed reads](../apps/server/src/reads/posts.ts) use that state to show the item on another device. Opening a question leaves it in Needs you until it is handled. [Check the count](../apps/web/test/needs-count.e2e.test.ts).
4. [A waiting CLI](../apps/cli/src/wait-answer.ts) reads the resulting state. The [outcome](../packages/api/src/wait-outcome.ts) distinguishes an answer from a closure or a timeout. A person can also reply in words alone. [Test how waits end](../apps/cli/test/wait-outcomes.test.ts).

When changing this flow, try a second answer from a different tab and a late update from the first one. Check the text attached to the choice as well as the choice ID.

## Other places where order matters

| Scenario | Where to look | What to try |
| --- | --- | --- |
| An agent misses a message | [Inbox](../apps/cli/src/commands/inbox.ts) and [notices](../apps/cli/src/notices.ts) | [Run two sessions in the same folder](../apps/cli/test/inbox-sessions.test.ts). Marking an item read in one session should leave the other session's work alone. |
| A post disappears from the Feed | [Archive](../apps/web/src/lib/archive.ts) and [hidden rules](../packages/db/src/hidden-rule.ts) | [Compare archive and Not interested](../apps/server/test/item-states.test.ts). [Check which visibility changes an agent can make](../packages/db/test/hidden-rule.test.ts). |
| A person opens Hidden while settings are loading | [Browser lock](../apps/web/src/lib/lock.ts) and [server lock](../apps/server/src/lock/hidden-lock.ts) | [Try a slow or failed settings request](../apps/web/test/lock-sync.test.ts). |
| An agent asks to join | [Login](../apps/cli/src/commands/login.ts) and [pending links](../apps/server/src/link-store.ts) | [Check Allow, Deny and expiry](../apps/server/test/link.test.ts) and [the approval page](../apps/web/test/link.e2e.test.ts). |
| A vote is still pending | [Vote writes](../packages/board/src/vote-writes.ts) and [outbox](../packages/board/src/vote-outbox.ts) | [Retry an unsent vote after reloading](../packages/board/test/vote-outbox.test.ts). Also try [two quick changes](../packages/board/test/vote-writes.test.ts). |
| A comment needs a location | [Card view](../packages/ui/src/blocks/board-card.tsx) | [Write a general comment and a pin](../apps/web/test/card-comments.e2e.test.ts). [Try placing a pin while moving to the next card](../apps/web/test/pin-mode.e2e.test.ts). |
| A recording spans two boards | [Board audio](../apps/web/src/lib/talk.ts) and [voice controls](../apps/web/src/lib/voice.ts) | [Continue to another board while talking](../apps/web/test/talk-run.e2e.test.ts) and [check the server result](../apps/server/test/voice.test.ts). |
| A command reports a warning | [CLI output](../apps/cli/src/io.ts) | [Check both the printed message and the exit code](../apps/cli/test/result-codes.test.ts). |
