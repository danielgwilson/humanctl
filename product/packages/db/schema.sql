-- humanctl database schema
--
-- The schema uses SQLite 3.50 with the SQLite module in Node 24.12.
-- Triggers keep the event log append-only. The projector rebuilds
-- queryable tables from those events. The import_records and import_files
-- tables track the original records and files from each import.
--
-- PRAGMA user_version tracks schema upgrades. The server manages agent
-- token scopes independently of the sign-in method. Each user’s data is
-- associated with an owner ID.
--
-- The database uses three kinds of tables.
--   * The API appends domain changes to `events`. Existing rows stay
--     unchanged throughout the life of the log.
--   * Only the projector in src/project.ts writes projection tables.
--     Replaying all events in `seq` order from the first event must
--     recreate the same rows.
--   * Directly managed tables include `settings` and `users` for installation
--     and sign-in, `machine_digests` for a cache replaced on each push,
--     and `imports` for the times and results of each import run.
--     Rebuilding projections leaves these records intact.
--
-- The `settings` table records the sign-in mode for an installation.
--   proxy        A proxy such as ngrok, Cloudflare Access, Tailscale Serve
--                or oauth2-proxy signs the user in and forwards an email
--                header such as x-humanctl-email. The app trusts the header
--                only on a request that also carries the shared proxy secret.
--                The email maps to a `users` row. This mode does not require
--                Better Auth tables.
--   better-auth  passkeys, Google with the owner's own client, device login.
--                Better Auth creates its own tables with its CLI at the pinned
--                version: user, session, account, verification, passkey,
--                deviceCode. This file does not define them. A Better Auth
--                user maps to a `users` row through users.auth_user_id.
-- In both modes `users.user_id` is the id every other table uses: `owner_id`,
-- every `*_user_id` column and `voters.user_id`. Agents use their own tokens
-- (`agent_tokens`) in both modes, so Better Auth's API key plugin is not used.
-- Sign-ins and sessions are not events; each event records how its actor
-- signed in (`events.auth`).
--
-- Conventions:
--   * Times are ISO-8601 UTC strings with milliseconds ("2026-12-02T04:59:17.123Z").
--   * JSON columns are TEXT with CHECK (json_valid(...)).
--   * Booleans are INTEGER 0 or 1.
--   * Threads, marks and visibility rules share an `item_key` made from
--     type, host, workspace and ID. Supported types include post, note,
--     ask and artifact. Agents address items within their own namespace.
--   * STRICT tables, so a wrong type fails at write time.

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- The install and the people who sign in
-- ---------------------------------------------------------------------------

-- One row per setting, written at install and by the owner. Instance-wide, so no owner_id.
-- Keys:
--   sign_in_mode          'proxy' | 'better-auth'
--   proxy_email_header    default 'x-humanctl-email'
--   proxy_name_header     default 'x-humanctl-name'
--   proxy_secret_header   the header that carries the proxy's shared secret
--   proxy_new_users       'refuse' (default) | 'member': what an allowed email with no users row gets
-- The shared secret itself is not stored here. It lives in the server's env
-- file (HUMANCTL_PROXY_SECRET) next to the other secrets.
CREATE TABLE settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  TEXT NOT NULL
) STRICT;

-- Everyone who can sign in, in either mode. Instance-wide, so no owner_id: a
-- user owns rows elsewhere through owner_id. A proxy-mode user is an email and
-- nothing else; a Better Auth user also has auth_user_id. Switching modes keeps
-- user_id, matched by email.
CREATE TABLE users (
  user_id       TEXT PRIMARY KEY,                  -- "u_" + 20 hex; the id owner_id and *_user_id hold
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,   -- the proxy header's email, or the Better Auth user's
  name          TEXT,                              -- from the proxy's name header or Better Auth
  auth_user_id  TEXT UNIQUE,                       -- Better Auth user.id; NULL in proxy mode
  added_via     TEXT NOT NULL CHECK (added_via IN ('install', 'proxy', 'better-auth', 'import')),
  created_at    TEXT NOT NULL,
  disabled_at   TEXT                               -- signed-in requests from a disabled user are refused
) STRICT;

-- ---------------------------------------------------------------------------
-- The log
-- ---------------------------------------------------------------------------

CREATE TABLE events (
  seq             INTEGER PRIMARY KEY,             -- log order; the projector applies in this order
  id              TEXT NOT NULL UNIQUE,            -- "ev_" + 20 hex; derived from the idempotency key on import
  type            TEXT NOT NULL,                   -- event name such as post.put
  version         INTEGER NOT NULL DEFAULT 1,      -- payload shape version for this type
  owner_id        TEXT NOT NULL,                   -- users.user_id of the data owner
  actor           TEXT NOT NULL,                   -- user:<user_id> | token:<token_id> | machine:<host> (import only) | system
  auth            TEXT NOT NULL CHECK (auth IN ('proxy', 'better-auth', 'token', 'legacy', 'system')),
                                                   -- how the actor signed in, with legacy identifying imported writes accepted on trust
  source          TEXT NOT NULL,                   -- page | api | cli | import:hub-log | import:hub-tokens | import:board-db | import:board-manifest
  idempotency_key TEXT,                            -- NULL when the sender gave none; a repeat with the same key appends nothing
  origin          TEXT CHECK (origin IS NULL OR json_valid(origin)),  -- {host, workspace, harness?, session?, cwd?, repo?, project?, agent?}
  created_at      TEXT NOT NULL,                   -- server time of the write; the source time for imported records
  payload         TEXT NOT NULL CHECK (json_valid(payload)),
  CHECK (
    (actor LIKE 'user:%' AND auth IN ('proxy', 'better-auth', 'legacy')) OR
    (actor LIKE 'token:%' AND auth = 'token') OR
    (actor LIKE 'machine:%' AND auth = 'legacy') OR
    (actor = 'system' AND auth = 'system')
  )
) STRICT;

CREATE UNIQUE INDEX events_idem ON events (owner_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX events_type ON events (owner_id, type, seq);

-- Which event the projections have applied up to. One row per projector.
CREATE TABLE projection_state (
  name      TEXT PRIMARY KEY,
  last_seq  INTEGER NOT NULL
) STRICT;

-- ---------------------------------------------------------------------------
-- Feed: posts (and legacy notes), asks, answers, artifacts, threads
-- ---------------------------------------------------------------------------

-- A post has a title, a summary and an ordered list of typed blocks.
-- Posting with the same host, workspace and post_id updates the existing
-- row. Imported feed notes use kind 'note' and store the message in
-- the `body` column.
CREATE TABLE posts (
  owner_id       TEXT NOT NULL,
  item_key       TEXT NOT NULL,                    -- post:<host>/<ws>/<id> or note:<host>/<ws>/<id>
  kind           TEXT NOT NULL CHECK (kind IN ('post', 'note')),
  host           TEXT NOT NULL,
  workspace      TEXT NOT NULL,
  post_id        TEXT NOT NULL,
  title          TEXT,                             -- NULL on a note
  summary        TEXT,
  body           TEXT,
  agent          TEXT,
  blocks         TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(blocks)),   -- [{type: text|media|check|link|diff|chart|stats|progress|board, ...}]
  status         TEXT CHECK (status IS NULL OR status IN ('fyi', 'review', 'blocked', 'done')),
  session        TEXT,                             -- the sender's session; a done post settles the same session's queued posts
  acked_at       TEXT,                             -- Seen
  superseded_at  TEXT,
  superseded_by  TEXT,
  meta           TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(meta)),     -- kind-specific leftovers (a note's repo and cwd)
  origin         TEXT NOT NULL CHECK (json_valid(origin)),                -- the latest sender's origin
  created_at     TEXT NOT NULL,                    -- the first put's; a note's own ts
  updated_at     TEXT NOT NULL,                    -- the latest put's server time
  last_seq       INTEGER NOT NULL,                 -- the event that last changed the row
  PRIMARY KEY (owner_id, item_key)
) STRICT;
CREATE INDEX posts_feed ON posts (owner_id, created_at DESC);
CREATE INDEX posts_session ON posts (owner_id, host, session);

CREATE TABLE asks (
  owner_id              TEXT NOT NULL,
  item_key              TEXT NOT NULL,             -- ask:<host>/<ws>/<id>
  host                  TEXT NOT NULL,
  workspace             TEXT NOT NULL,
  ask_id                TEXT NOT NULL,
  title                 TEXT NOT NULL,
  prompt                TEXT,
  summary               TEXT,
  status                TEXT NOT NULL CHECK (status IN ('open', 'answered', 'blocked', 'withdrawn', 'expired', 'closed', 'deleted')),   -- open and blocked asks need attention (src/waits.ts)
  escalation            TEXT NOT NULL DEFAULT 'ask',
  reason                TEXT,
  unblocks              TEXT,
  why_now               TEXT,
  if_ignored            TEXT,
  options               TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(options)),  -- [{id, label, description?, recommended}]
  recommended_id        TEXT,
  recommended_explicit  INTEGER NOT NULL DEFAULT 0 CHECK (recommended_explicit IN (0, 1)),
  artifact_ids          TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(artifact_ids)),
  answer_id             TEXT,                      -- the held answer; NULL when none or after a reopen
  close_status          TEXT,                      -- withdrawn | deleted | expired | closed; first close wins
  close_proceeded_with  TEXT,
  close_note            TEXT,
  closed_at             TEXT,
  origin                TEXT NOT NULL CHECK (json_valid(origin)),
  created_at            TEXT NOT NULL,             -- sender timestamp from the latest put
  updated_at            TEXT NOT NULL,
  received_at           TEXT NOT NULL,
  last_seq              INTEGER NOT NULL,
  PRIMARY KEY (owner_id, item_key),
  -- A close and a close status go together, and the status is the close status; an open ask has neither.
  CHECK (close_status IS NULL OR close_status IN ('withdrawn', 'expired', 'closed', 'deleted')),
  CHECK ((closed_at IS NULL) = (close_status IS NULL)),
  CHECK ((closed_at IS NULL) = (status IN ('open', 'answered', 'blocked'))),
  CHECK (closed_at IS NULL OR status = close_status)
) STRICT;

-- Every answer anyone gave, held or not. First answer wins: a later one is
-- kept with outcome 'conflict' and never replaces the held one.
CREATE TABLE answers (
  owner_id     TEXT NOT NULL,
  answer_id    TEXT NOT NULL,                      -- the event id that carried it
  ask_key      TEXT NOT NULL,
  voter_id     TEXT NOT NULL,                      -- voters.voter_id; every answer names its voter
  actor        TEXT NOT NULL,                      -- who sent it (user:<id>, token:<id>, machine:<host>)
  via          TEXT NOT NULL CHECK (via IN ('page', 'agent')),   -- corresponds to the legacy hub and origin values
  choice_id    TEXT,
  note         TEXT,
  answered_at  TEXT NOT NULL,
  outcome      TEXT NOT NULL CHECK (outcome IN ('held', 'conflict', 'cleared')),  -- cleared: dropped by a reopen
  seq          INTEGER NOT NULL,
  PRIMARY KEY (owner_id, answer_id)
) STRICT;
CREATE INDEX answers_ask ON answers (owner_id, ask_key, seq);

-- Files an agent attached. The bytes stay on disk under artifacts/<host>/<ws>/<id>/<entry>;
-- the row records where and what. An artifact no post, note or ask names gets its own feed row.
CREATE TABLE artifacts (
  owner_id      TEXT NOT NULL,
  item_key      TEXT NOT NULL,                     -- artifact:<host>/<ws>/<id>
  host          TEXT NOT NULL,
  workspace     TEXT NOT NULL,
  artifact_id   TEXT NOT NULL,
  title         TEXT NOT NULL,
  kind          TEXT NOT NULL DEFAULT 'preview',
  summary       TEXT,
  render_type   TEXT NOT NULL DEFAULT 'file',
  entry         TEXT NOT NULL,
  w             INTEGER,
  h             INTEGER,
  body_bytes    INTEGER,                           -- NULL when the body is missing (removed by the per-host quota)
  body_sha256   TEXT,
  origin        TEXT NOT NULL CHECK (json_valid(origin)),
  updated_at    TEXT NOT NULL,
  last_seq      INTEGER NOT NULL,
  PRIMARY KEY (owner_id, item_key)
) STRICT;

-- Replies on any feed item. The API reads the newest 500 per item; nothing is dropped from the table.
CREATE TABLE replies (
  owner_id        TEXT NOT NULL,
  reply_id        TEXT NOT NULL,                   -- the event id
  item_key        TEXT NOT NULL,
  from_kind       TEXT NOT NULL CHECK (from_kind IN ('human', 'agent')),
  author_user_id  TEXT,                            -- set when a person wrote it
  name            TEXT,                            -- the agent's name when an agent wrote it
  text            TEXT NOT NULL,
  voice           TEXT CHECK (voice IS NULL OR json_valid(voice)),  -- {id, seconds, peaks}; the audio is a file
  at              TEXT NOT NULL,
  seq             INTEGER NOT NULL,
  PRIMARY KEY (owner_id, reply_id)
) STRICT;
CREATE INDEX replies_item ON replies (owner_id, item_key, seq);

-- One row per (item, emoji, who). `by` is a voter id for a person, the agent's name otherwise.
CREATE TABLE reactions (
  owner_id  TEXT NOT NULL,
  item_key  TEXT NOT NULL,
  emoji     TEXT NOT NULL,
  by        TEXT NOT NULL,
  set_at    TEXT NOT NULL,
  PRIMARY KEY (owner_id, item_key, emoji, by)
) STRICT;

-- Saved, pinned, snoozed. A row with all three NULL is deleted.
CREATE TABLE marks (
  owner_id       TEXT NOT NULL,
  item_key       TEXT NOT NULL,
  saved_at       TEXT,                             -- a second save keeps the first time
  pinned_at      TEXT,
  snoozed_until  TEXT,
  PRIMARY KEY (owner_id, item_key)
) STRICT;

-- Hidden: a rule on a source, a mark on one item, or a mark on one board.
-- A source rule exists only while it hides; item and board marks keep 0 or 1
-- because "shown" overrides a source rule.
CREATE TABLE hidden (
  owner_id  TEXT NOT NULL,
  scope     TEXT NOT NULL CHECK (scope IN ('source', 'item', 'board')),
  key       TEXT NOT NULL,                         -- source: harness=..|repo=..|host=..; item: item_key; board: board_id
  match     TEXT CHECK (match IS NULL OR json_valid(match)),   -- source only: {harness?, repo?, host?}
  hidden    INTEGER NOT NULL CHECK (hidden IN (0, 1)),
  set_at    TEXT NOT NULL,
  PRIMARY KEY (owner_id, scope, key)
) STRICT;

-- A name and color for a machine. A machine with neither has no row.
CREATE TABLE machines (
  owner_id    TEXT NOT NULL,
  host        TEXT NOT NULL,
  name        TEXT,
  color       TEXT CHECK (color IS NULL OR color IN ('blue', 'indigo', 'purple', 'pink', 'orange', 'teal', 'brown')),
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (owner_id, host)
) STRICT;

-- Cache, outside the log: the newest session digest per machine, replaced whole.
CREATE TABLE machine_digests (
  owner_id    TEXT NOT NULL,
  host        TEXT NOT NULL,
  ts          TEXT NOT NULL,
  needs_you   INTEGER NOT NULL,
  working     INTEGER NOT NULL,
  titles      INTEGER NOT NULL CHECK (titles IN (0, 1)),
  sessions    TEXT NOT NULL CHECK (json_valid(sessions)),
  origin      TEXT NOT NULL CHECK (json_valid(origin)),
  PRIMARY KEY (owner_id, host)
) STRICT;

-- ---------------------------------------------------------------------------
-- Voters, boards and what was said on them
-- ---------------------------------------------------------------------------

-- Everyone who answers: the owner, and board voters such as a named guest.
-- `voter_id` is the slug boards already use. `user_id` links a voter to a
-- users.user_id; NULL for a guest who never signed in.
CREATE TABLE voters (
  owner_id    TEXT NOT NULL,
  voter_id    TEXT NOT NULL,
  name        TEXT,
  user_id     TEXT,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (owner_id, voter_id)
) STRICT;

CREATE TABLE boards (
  owner_id      TEXT NOT NULL,
  board_id      TEXT NOT NULL,                     -- board identifier
  board_key     TEXT,                              -- meta.boardId from the board JSON
  title         TEXT NOT NULL,
  summary       TEXT,
  agent         TEXT,
  host          TEXT,                              -- origin host; a token sees only its own host's boards
  origin        TEXT CHECK (origin IS NULL OR json_valid(origin)),
  cards         INTEGER NOT NULL,                  -- votable cards (placeholders out)
  voters        TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(voters)),   -- meta.voters [{slug, name}]
  solo          INTEGER NOT NULL CHECK (solo IN (0, 1)),
  sitting       INTEGER NOT NULL DEFAULT 1,        -- meta.sitting of the current build
  open_sitting  INTEGER,                           -- a later round opened from the end screen
  opened_at     TEXT,
  change        TEXT CHECK (change IS NULL OR json_valid(change)),     -- {at, added, changed, removed, sections}
  spec          TEXT NOT NULL CHECK (json_valid(spec)),                -- the full board JSON used for rendering
  entry         TEXT NOT NULL,                     -- the built page served by the board engine
  files         INTEGER NOT NULL,
  bytes         INTEGER NOT NULL,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  last_seq      INTEGER NOT NULL,
  PRIMARY KEY (owner_id, board_id)
) STRICT;

-- One row per votable card of the current build; replaced on each board.put.
CREATE TABLE board_cards (
  owner_id    TEXT NOT NULL,
  board_id    TEXT NOT NULL,
  card_id     TEXT NOT NULL,
  n           INTEGER,                             -- the locked card number
  sitting     INTEGER NOT NULL,
  position    INTEGER NOT NULL,                    -- board order
  kind        TEXT,
  judge       TEXT,
  section_id  TEXT,
  family_id   TEXT,
  -- Store card text for queries across boards and predictions. The `rev`
  -- column holds the SHA-256 of the wording (cardRev in project-boards.ts).
  -- Each prediction records the revision it used.
  title       TEXT,
  prompt      TEXT,
  description TEXT,
  why         TEXT,
  pair_a      TEXT,
  pair_b      TEXT,
  image       TEXT,
  rev         TEXT NOT NULL,
  PRIMARY KEY (owner_id, board_id, card_id)
) STRICT;

-- A board's uploaded files, the newest per path (board.file.put; schema version 2, src/migrate.ts). An imported
-- board's files are in import_files at decks/<board>/files/<path>; an upload at the same path wins.
CREATE TABLE board_files (
  owner_id    TEXT NOT NULL,
  board_id    TEXT NOT NULL,
  host        TEXT NOT NULL,                       -- the uploading token's host; the page serves the board host's files only
  path        TEXT NOT NULL,                       -- as the board JSON names it: img/a1.jpg
  sha256      TEXT NOT NULL,                       -- the blob
  bytes       INTEGER NOT NULL,
  updated_at  TEXT NOT NULL,
  last_seq    INTEGER NOT NULL,
  PRIMARY KEY (owner_id, board_id, host, path)
) STRICT;

-- Store each kind of board document in its own table. The `data` column
-- preserves the original document for read_votes.py, build.py --carry
-- and exports. Other columns expose individual fields for queries.
-- The `doc_v` column holds the sequence number of the latest write,
-- which /api/db?since= uses to retrieve updates.
CREATE TABLE board_voters (
  owner_id    TEXT NOT NULL,
  board_id    TEXT NOT NULL,
  voter_id    TEXT NOT NULL,                       -- voters/<slug>
  name        TEXT,
  data        TEXT NOT NULL CHECK (json_valid(data)),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  doc_v       INTEGER NOT NULL,
  PRIMARY KEY (owner_id, board_id, voter_id)
) STRICT;

CREATE TABLE votes (
  owner_id    TEXT NOT NULL,
  board_id    TEXT NOT NULL,
  voter_id    TEXT NOT NULL,                       -- snap/<voter>/votes/<card>
  card_id     TEXT NOT NULL,
  v           TEXT NOT NULL,                       -- '' after an undo back to nothing
  prev        TEXT,
  t           TEXT,                                -- the client's time
  n           INTEGER,
  sitting     INTEGER,
  src         TEXT,                                -- 'carried' from claude.ai
  data        TEXT NOT NULL CHECK (json_valid(data)),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  doc_v       INTEGER NOT NULL,
  PRIMARY KEY (owner_id, board_id, voter_id, card_id)
) STRICT;

CREATE TABLE board_notes (
  owner_id    TEXT NOT NULL,
  board_id    TEXT NOT NULL,
  voter_id    TEXT NOT NULL,                       -- snap/<voter>/notes/<card>
  card_id     TEXT NOT NULL,
  text        TEXT NOT NULL,                       -- '' after clearing
  t           TEXT,
  src         TEXT,                                -- 'talk-track' for words from the recording
  data        TEXT NOT NULL CHECK (json_valid(data)),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  doc_v       INTEGER NOT NULL,
  PRIMARY KEY (owner_id, board_id, voter_id, card_id)
) STRICT;

CREATE TABLE pins (
  owner_id    TEXT NOT NULL,
  board_id    TEXT NOT NULL,
  voter_id    TEXT NOT NULL,                       -- snap/<voter>/pins/<card>
  card_id     TEXT NOT NULL,
  pins        TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(pins)),   -- [{n, x, y, text, t}], x and y 0..1 from the upper left
  file        TEXT,
  t           TEXT,
  data        TEXT NOT NULL CHECK (json_valid(data)),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  doc_v       INTEGER NOT NULL,
  PRIMARY KEY (owner_id, board_id, voter_id, card_id)
) STRICT;

-- The board's own action history (log/<id>): vote, undo, note, pin. The inbox
-- and the readouts read it.
CREATE TABLE board_log (
  owner_id    TEXT NOT NULL,
  board_id    TEXT NOT NULL,
  log_id      TEXT NOT NULL,
  voter_id    TEXT NOT NULL,
  card_id     TEXT,
  n           INTEGER,
  action      TEXT NOT NULL,
  v           TEXT,
  prev        TEXT,
  text        TEXT,
  t           TEXT,
  data        TEXT NOT NULL CHECK (json_valid(data)),
  created_at  TEXT NOT NULL,
  doc_v       INTEGER NOT NULL,
  PRIMARY KEY (owner_id, board_id, log_id)
) STRICT;
CREATE INDEX board_log_time ON board_log (owner_id, created_at);

-- Each sealed prediction records the board, card, predictor, voter and
-- time of sealing. The board JSON keeps a copy in `call` for rendering.
-- When importing an older prediction with only a pick, leave its odds
-- empty.
CREATE TABLE predictions (
  owner_id     TEXT NOT NULL,
  board_id     TEXT NOT NULL,
  card_id      TEXT NOT NULL,
  predictor    TEXT NOT NULL,                      -- the agent's name (meta.agent, default Claude) or a meta.predictors id
  voter_id     TEXT NOT NULL DEFAULT '',           -- whose answer it predicts; '' for the board's voter
  sealed_at    TEXT NOT NULL,
  odds         TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(odds)),  -- {answer: probability} over every answer of the card, summing to 1; {} when only a pick is known
  pick         TEXT NOT NULL,
  why          TEXT,
  card_rev     TEXT NOT NULL,                      -- board_cards.rev of the wording it predicted
  context_ref  TEXT CHECK (context_ref IS NULL OR json_valid(context_ref)),  -- what the predictor was shown: earlier cards, notes, leanings
  source       TEXT NOT NULL CHECK (source IN ('import', 'api')),
  seq          INTEGER NOT NULL,
  PRIMARY KEY (owner_id, board_id, card_id, predictor, voter_id, sealed_at)
) STRICT;
CREATE INDEX predictions_card ON predictions (owner_id, board_id, card_id);

-- Index card text and the owner’s notes for full-text search across boards.
-- A board.put event updates the card rows for that board.
-- A board_note.set event updates the corresponding note row.
CREATE VIRTUAL TABLE board_text USING fts5(
  text, kind UNINDEXED, owner_id UNINDEXED, board_id UNINDEXED, card_id UNINDEXED, voter_id UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2'
);

-- ---------------------------------------------------------------------------
-- Agent tokens and imports
-- ---------------------------------------------------------------------------

-- Both sign-in modes support the same agent tokens. Each token consists of
-- `hct_` followed by 48 hexadecimal characters. The server stores a SHA-256
-- digest so imported tokens can remain valid. Policy functions check scopes,
-- and token.scopes can change those permissions without issuing a new token.
-- This shared implementation works with proxy installations that have
-- no Better Auth tables.
CREATE TABLE agent_tokens (
  owner_id            TEXT NOT NULL,
  token_id            TEXT NOT NULL,               -- "tok_" + 20 hex; events name it as token:<token_id>
  token_sha256        TEXT NOT NULL UNIQUE,        -- sha256 hex of the whole token
  prefix              TEXT NOT NULL,               -- first 10 characters, for listing and revoking
  host                TEXT NOT NULL,               -- the machine the token writes as; pins origin.host
  label               TEXT,
  scopes              TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(scopes)),  -- e.g. ["post", "ask", "board.put", "answers.read"]
  created_by_user_id  TEXT,                        -- who issued it; NULL for a token imported from tokens.json
  created_at          TEXT NOT NULL,
  revoked_at          TEXT,
  PRIMARY KEY (owner_id, token_id)
) STRICT;

-- One row per import run, written by the importer (not a projection). Every
-- imported event carries an idempotency key built from its source record, so
-- running the same import again adds nothing. A run that adds nothing still
-- gets a row; its import_id repeats, so the key includes started_at.
CREATE TABLE imports (
  owner_id       TEXT NOT NULL,
  import_id      TEXT NOT NULL,                    -- imp_ + 16 hex of the source digest
  source         TEXT NOT NULL,                    -- hub-store for an import from ~/.humanctl/hub
  source_digest  TEXT NOT NULL,                    -- sha256 over the files read
  added          INTEGER NOT NULL,                 -- events appended by this run
  skipped        INTEGER NOT NULL,                 -- records already present by idempotency key
  counts         TEXT NOT NULL CHECK (json_valid(counts)),     -- appended events by type
  unplaced       TEXT NOT NULL CHECK (json_valid(unplaced)),   -- records with no event type, by kind
  started_at     TEXT NOT NULL,
  finished_at    TEXT NOT NULL,
  PRIMARY KEY (owner_id, import_id, started_at)
) STRICT;

-- ---------------------------------------------------------------------------
-- Source records and files retained during import
-- ---------------------------------------------------------------------------

-- Every record read from a source store, kept verbatim, one row per record:
-- each line of ingest.jsonl and of every board's db.jsonl, each deck.json and
-- each tokens.json entry. `outcome` says what became of it:
--   event  it became the event `event_id`
--   same   an event with the same idempotency key and the same payload exists
--          (a repeated line, or a record an earlier import already carried)
--   raw    the schema has no place for it yet, or it cannot be translated; the
--          verbatim text in `raw` is the only copy in the database
-- The check after an import (packages/db/src/import/check.ts) compares these
-- rows with the source, file by file and kind by kind.
CREATE TABLE import_records (
  owner_id    TEXT NOT NULL,
  import_id   TEXT NOT NULL,                       -- the run that first saw the record
  file        TEXT NOT NULL,                       -- path inside the store, e.g. ingest.jsonl, decks/<id>/db.jsonl
  line        INTEGER NOT NULL,                    -- 1-based line number; 0 for a whole file or a tokens.json entry
  sha256      TEXT NOT NULL,                       -- of `raw`
  kind        TEXT NOT NULL,                       -- the source kind: a log kind, a board document collection, deck.json, token
  board_id    TEXT,
  outcome     TEXT NOT NULL CHECK (outcome IN ('event', 'same', 'raw')),
  event_id    TEXT,                                -- set for event and same
  reason      TEXT,                                -- why raw
  raw         TEXT NOT NULL,                       -- the record exactly as read
  created_at  TEXT NOT NULL,
  PRIMARY KEY (owner_id, file, line, sha256),
  CHECK ((outcome = 'raw') = (event_id IS NULL))
) STRICT;
CREATE INDEX import_records_kind ON import_records (owner_id, kind, outcome);

-- Every file of a source store, copied byte for byte into the data folder's
-- blob store (blobs/<first two hex>/<sha256>). Artifact bodies, voice clips,
-- board builds, talk tracks, digests and the log files themselves.
CREATE TABLE import_files (
  owner_id    TEXT NOT NULL,
  import_id   TEXT NOT NULL,
  path        TEXT NOT NULL,                       -- path inside the store
  sha256      TEXT NOT NULL,
  bytes       INTEGER NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (owner_id, path, sha256)
) STRICT;

-- Append-only at the core: no code path updates or deletes an event or an
-- import row. A user's "delete" is a new event.
CREATE TRIGGER events_no_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
CREATE TRIGGER events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
CREATE TRIGGER import_records_no_update BEFORE UPDATE ON import_records BEGIN SELECT RAISE(ABORT, 'import_records are append-only'); END;
CREATE TRIGGER import_records_no_delete BEFORE DELETE ON import_records BEGIN SELECT RAISE(ABORT, 'import_records are append-only'); END;
CREATE TRIGGER import_files_no_update BEFORE UPDATE ON import_files BEGIN SELECT RAISE(ABORT, 'import_files are append-only'); END;
CREATE TRIGGER import_files_no_delete BEFORE DELETE ON import_files BEGIN SELECT RAISE(ABORT, 'import_files are append-only'); END;
CREATE TRIGGER imports_no_update BEFORE UPDATE ON imports BEGIN SELECT RAISE(ABORT, 'imports are append-only'); END;
CREATE TRIGGER imports_no_delete BEFORE DELETE ON imports BEGIN SELECT RAISE(ABORT, 'imports are append-only'); END;

-- Who set each Hidden mark and rule: agent for a token's write, person for the page's, NULL when not known (an
-- imported or system write, or a row from before src/migrate.ts step 3), read as the person's. An agent's token cannot
-- undo a person's hide (apps/server routes/hidden.ts).
ALTER TABLE hidden ADD COLUMN set_by TEXT CHECK (set_by IS NULL OR set_by IN ('person', 'agent'));
UPDATE hidden SET set_by = (SELECT CASE e.auth WHEN 'token' THEN 'agent' WHEN 'proxy' THEN 'person' WHEN 'better-auth' THEN 'person' END
  FROM events e WHERE e.owner_id = hidden.owner_id AND e.type = 'hide.set' AND json_extract(e.payload, '$.scope') = hidden.scope
  AND json_extract(e.payload, '$.key') = hidden.key ORDER BY e.seq DESC LIMIT 1);

-- Version 4 in src/migrate.ts records the live version of each board file. A board put publishes
-- the matching uploads for that host. An interrupted upload leaves the served files unchanged.
ALTER TABLE board_files ADD COLUMN live_sha256 TEXT;
ALTER TABLE board_files ADD COLUMN live_bytes INTEGER;
UPDATE board_files SET live_sha256 = sha256, live_bytes = bytes;

-- Version 5 in src/migrate.ts projects archive.set, not_interested.set and read.set. Archiving hides
-- a feed item without deleting it. `archived_via` records whether reversing Not interested should restore it.
-- Read state is 1 for read, 0 for manually marked unread and NULL when unset. Items older than the
-- `read_since` migration timestamp count as read unless explicitly marked unread.
CREATE TABLE item_states (
  owner_id           TEXT NOT NULL,
  item_key           TEXT NOT NULL,
  archived_at        TEXT,
  archived_via       TEXT CHECK (archived_via IS NULL OR archived_via IN ('archive', 'not_interested')),
  not_interested_at  TEXT,
  read               INTEGER CHECK (read IS NULL OR read IN (0, 1)),
  read_at            TEXT,
  PRIMARY KEY (owner_id, item_key),
  CHECK ((archived_via IS NULL) = (archived_at IS NULL)),          -- archived_via says why, so it is set exactly while archived
  CHECK (not_interested_at IS NULL OR archived_at IS NOT NULL),    -- Not interested always archives
  CHECK (read_at IS NULL OR read IS 1),                            -- a time only while read
  CHECK (read IS NOT 1 OR read_at IS NOT NULL)                     -- read always has its first time
) STRICT;
INSERT INTO settings (key, value, updated_at) VALUES ('read_since', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  ON CONFLICT (key) DO NOTHING;

-- Version 6 in src/migrate.ts projects board.cover.set. The selected card’s picture takes precedence
-- over meta.cover and the four-picture preview for a board’s tile in Taste.
CREATE TABLE board_covers (
  owner_id  TEXT NOT NULL,
  board_id  TEXT NOT NULL,
  card_id   TEXT NOT NULL,                         -- the card whose picture is the tile; a card the board drops later is passed over
  set_at    TEXT NOT NULL,
  PRIMARY KEY (owner_id, board_id)
) STRICT;

-- Version 7 in src/migrate.ts projects board.group.set. Related boards point to the first board
-- in their group. Standalone boards and the first board of a group have no row here.
CREATE TABLE board_groups (
  owner_id        TEXT NOT NULL,
  board_id        TEXT NOT NULL,
  first_board_id  TEXT NOT NULL,
  set_at          TEXT NOT NULL,
  PRIMARY KEY (owner_id, board_id)
) STRICT;

-- Version 8 in src/migrate.ts projects board.meta.set. Boards without a row are active and have
-- no tags or explicitly assigned project.
CREATE TABLE board_marks (
  owner_id     TEXT NOT NULL,
  board_id     TEXT NOT NULL,
  archived_at  TEXT,                               -- set while the board is archived: off every Taste list and count, still searchable
  tags         TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags)),   -- ["hero", "icons"], lower case, no #
  project      TEXT,                               -- what was set, never derived; null shows origin.project, else origin.repo
  set_at       TEXT NOT NULL,
  PRIMARY KEY (owner_id, board_id)
) STRICT;

PRAGMA user_version = 11;
