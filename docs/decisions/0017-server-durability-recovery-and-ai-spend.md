# ADR 0017: Server durability, recovery and AI spend accounting

Status: Accepted. Session-side support **implemented** (phase 3 step 1): committed batches,
`prepare`/`commit`, `replay`, `checkInvariants`, and invariant checks on restore. The server journal
and recovery are **implemented** (phase 3 step 2, `apps/server`). The spend ledger (reservations,
settle, release, unknown outcomes, every limit, recovery) and the orchestrator's recovery rules
(S21, S22) are **implemented** in `packages/gm` (phase 3 step 3), and the durable server store
(`apps/server/src/gm/stores.ts`, one ledger for the whole server) with the Claude provider (phase 3
step 4, ADR 0021). All of it comes **before any paid AI call is enabled**.
Date: 2026-12-15

## Context

Audit findings F5 and F6 (`docs/audits/2026-12-15-phase-1-2-architecture-audit.md`): recovery today
means loading the last save a client asked for, so everything committed since is lost even though
clients were told `accepted`; and a restored save is checked against its schema and content but not
against state invariants. Phase 3 adds a server that hosts sessions and spends money on AI calls,
and ADR 0016 adds adjudication records, a shared action queue and provider call keys that must
survive a restart.

Owner direction (2026-12-15):

- Document the architecture now; implement durable journaling and invariant validation with the
  phase 3 server foundation, before paid AI calls are enabled.
- Never acknowledge an authoritative change before it is durably committed.
- Do not assume that application-level idempotency gives provider-level billing idempotency.
- A request with a recorded spending reservation and no recorded response after a crash has an
  **unknown** outcome by default.
- Do not automatically resend a potentially billable request unless the provider explicitly
  guarantees idempotency or the configured recovery policy explicitly permits another charge.
- Account conservatively for spending that may have been incurred.

## Decision

### 1. Commit journal

- Each hosted session has an append-only **journal**. One entry per durable change:
  `{ format, schemaVersion, sessionId, journalPos, hostTime, command (issuer, id, payload),
ledgerUpdate, events, seqRange? }`.
- **Journal position, not event sequence, is the recovery cursor.** `journalPos` is a counter that
  increases by exactly one for every entry, whatever the entry holds. The gameplay event sequence
  (`seq`, `lastSeq`) only moves when events are committed, so several entries can share it: a
  rejected command changes the command ledger (ADR 0018) but commits no event, and so can a
  duplicate-id conflict that is recorded, a queued command's move to its final outcome, or a
  recorded narration completion. Entries with no events still get their own `journalPos` and are
  replayed. Adjudication, attention and queue transitions are events, so they are covered either way.
  A rejection is journaled before it is answered, so a command refused before a crash is not
  accepted on a resend after it.
- **Commit order.** Handler → batch computed against a copy of state (F10) → journal append →
  durable (the store confirms: `fsync` for a file, transaction commit for a database) → state and
  ledger swapped in memory → acknowledgement to the issuer and broadcast to other connections. No
  `accepted`, `queued` or `update` message leaves the server before the entry is durable.
- **Write failure.** If the append or the flush fails, the command is answered `internal-error`,
  state is not swapped, and the session stops accepting commands (read-only, clients told the
  session is paused) until an operator or an automatic restart recovers it. Continuing in memory
  after a failed write would acknowledge changes that recovery cannot reproduce.
- **Batching.** Entries may be group-committed (several batches, one flush) to save latency, as
  long as no acknowledgement for any of them precedes the flush.
- **Snapshots.** Periodically (every N entries or T seconds, configuration) the server writes a
  snapshot in the existing save format (state, command ledger and log) plus the `journalPos` it
  includes, durably, and then starts a new journal segment. Older segments can be archived or
  deleted once a later snapshot is durable.
- **Storage.** Phase 3 implements one store: an append-only file per session with `fsync`, which
  works on any host and keeps the project portable (no hosting commitment yet). A database store
  (SQLite, Postgres or Supabase) is added only if hosting requires it; the journal interface is the
  narrow one the file store needs and does not exist before that store.

### 2. Recovery

On start, or when a session is reopened:

1. Load the latest durable snapshot; validate it with Zod and the content checks `restoreSession`
   already performs; run the invariant check (section 3).
2. Read journal entries after the snapshot's `journalPos`. Each is validated with Zod; its
   `journalPos` must be exactly one more than the previous entry's, and any events it carries must
   continue the event sequence exactly (an entry without events leaves the sequence unchanged). A
   torn final entry (partial write) is discarded: it was never acknowledged, because acknowledgement
   follows the flush. A malformed entry, a gap or a repeat anywhere else stops recovery: the session
   is not opened, and the owner is told.
3. Apply each entry in `journalPos` order: its events through the reducers (not the handlers, which
   would re-roll and re-decide), and its ledger update to the ledger, including entries that carry
   only a ledger update (rejections, conflicts, queued commands reaching their final outcome). Replay is valid only within one schema version
   (ADR 0003): before a server upgrade that changes a schema, a snapshot is taken and migrated; a
   journal from another version is never replayed.
4. Run the invariant check again on the result.
5. Resume adjudications as ADR 0016 section 10 describes, using the spend ledger (section 5 here).
6. Clients reconnect and receive their projected view.

### 3. Invariant check (F6)

One pure function, `checkInvariants(world, state, ledger)`, in `packages/session`, used by
`restoreSession`, by journal recovery, and after every command in tests (and optionally in
development builds). It reports every violation, not just the first. Invariants, as the state model
grows:

- creatures: occupancy rules hold for every cell (no two non-sharing creatures in one cell),
  positions are on floor in their location, template and location ids exist in content;
- control: every `controlledBy` names an existing player, and `players[].characterIds` agrees with
  it (or is derived from it; the session work may make `controlledBy` the single source);
- knowledge: revealed region ids exist in their maps; knowledge holders name existing parties or
  characters (once F8 lands);
- sequence: `lastSeq` equals the last logged event's sequence; the snapshot's `journalPos` is not
  ahead of the journal;
- command ledger: within its per-issuer bound, sequence ranges within `lastSeq`;
- adjudications (ADR 0016): at most one holds attention and it is non-terminal; `attention` names
  it; at most one non-terminal adjudication per actor; attempts and revisions are non-negative and
  basis revisions are not greater than current ones; deadlines are present on every non-terminal
  state;
- action queue: at most one entry per character; every entry's issuer exists; queue ids are unique.

A failure on load refuses the save or the recovery with the list of violations. A failure after a
command in tests fails the test.

### 4. Local mode

The in-browser host (`apps/client/src/local/`) keeps save-on-demand and runs the invariant check on
restore. It holds no keys and makes no paid calls (ADR 0001), so it needs no spend ledger.

### 5. AI spend ledger

- **Its own journal.** The spend ledger is append-only with its own monotonically increasing
  position, recovered the same way as a session journal. It is never pruned: entries may be
  archived by month, but the index of call keys is kept, so a key can never be reserved or settled
  twice, however old it is. This protection is independent of the bounded command ledger
  (ADR 0016 section 13).
- **Scope.** One server-wide ledger, because limits span sessions (monthly, daily), with
  per-session and per-request views. It has the same durability guarantee as the journal: written
  and flushed before the action it records is taken. It may share the journal's store.
- **Entries**, keyed by the provider call key `(sessionId, adjudicationId, stage, attempt)` from
  ADR 0016, plus a separate key space for narration calls and, later, TTS and STT (tracked
  separately, as the owner decided):
  - `reserved`: model, price table version, the maximum cost of the request (input tokens counted
    before sending, plus `max_tokens` at the output price), time;
  - `settled`: actual usage reported by the provider, actual cost, and a reference to the recorded
    response;
  - `unknown`: written by recovery for a reservation with no settlement; counted at the reserved
    amount;
  - `adjustment`: a manual reconciliation against the provider's usage report, with who made it
    and why. Never automatic, never assumed.
- **Order for every billable call.** Check all limits (monthly, daily, session, request,
  frequency, concurrency) against committed spend plus this reservation → write `reserved` durably
  (in the same journal batch as `StartAdjudicationAttempt`) → send → write the response and
  `settled` durably → only then submit GM commands built from the response.
- **Committed spend**, the figure all limits use, is: settled costs + unknown entries at their
  reserved amount + open reservations at their reserved amount + adjustments. Requests that were
  cancelled, timed out or answered late after being sent stay in it.
- **Limits reached.** The request is not sent; the adjudication gets a deterministic notice or the
  GM falls back to mechanical play; the owner is warned as thresholds approach (AI_GM_SPEC).
- Prices are configuration with an effective date, never code.

### 6. Billing idempotency and recovery policy

- The application's idempotency (command ledger, deterministic GM command ids, recorded responses)
  stops the game from applying consequences twice. It says nothing about whether the provider bills
  twice for two sends of the same request. No provider is assumed to deduplicate billing.
- After a crash, a key with `reserved` and no `settled` is marked `unknown` and counted at the
  reserved amount. The adjudication is expired (ADR 0016 section 10). It is **not resent**.
- Configuration `ai.recovery.unknownOutcome`:
  - `mark-unknown` (default): as above.
  - `resend-if-provider-idempotent`: resend under the same provider idempotency key only for a
    provider whose documentation explicitly guarantees idempotent billing for that key. Whether any
    configured provider offers this is verified when that provider is integrated and recorded in its
    configuration; until then this setting behaves like `mark-unknown`.
  - `resend-allow-second-charge`: resend once as a new reservation, counting both the unknown
    amount and the new reservation. Off unless the owner turns it on explicitly.
- Provider error classes treated as "not billed" (so an immediate retry within the retry policy is
  allowed) are only those the provider's documentation states are not billed, recorded per provider
  at integration. Anything else after the request may have left the server (timeouts, dropped
  connections, server errors) is treated as possibly billed.
- Narration calls follow the same reservation rules. A narration call lost in a crash is not
  resent automatically; the committed outcome is shown with a short deterministic summary instead
  (ADR 0016 section 12). Narration failure never undoes a committed mechanical outcome.

## Gate for paid calls

Paid AI calls stay disabled until all of the following exist and are tested with the mock provider:
the journal with commit-before-acknowledge, recovery with the invariant check, the spend ledger with
reservations and unknown outcomes, and the limits; and until the owner supplies credentials and
authorizes spending.

## Tests to add with the implementation

- Journal positions: a run of rejected commands (ledger-only entries) between two accepted ones is
  recovered completely, and a rejected command resent after recovery gets its original rejection.
- Kill-and-recover: commit batches, crash at each point (before append, after append before flush,
  after flush before acknowledgement), recover, and check that every acknowledged batch is present
  and nothing unacknowledged is.
- A torn final entry is discarded; a corrupted middle entry stops recovery.
- Corrupted saves (two creatures in one cell, unknown controller, `lastSeq` mismatch, revealed region
  that does not exist) are refused with the violations listed.
- Invariants hold after every command in the session tests.
- Spend: reservation without settlement becomes unknown at the reserved amount and is not resent
  under the default policy; limits count unknown and open reservations; a late response after a
  timeout is still settled and counted; no test sends a real request (mock provider, empty key).

## Consequences

- The server owns durability; the session stays pure and gains only `checkInvariants`.
- Acknowledgement latency includes one flush; group commit keeps it small. This is measured in the
  phase 3 benchmark, not assumed.
- Saves remain the portable format; the journal is a server detail between snapshots.

## Implementation notes (phase 3 step 1)

- `GameSession.submit(issuer, command, at)` returns the `CommittedBatch`es it produced: each holds
  the issuer, command id, time, events and ledger changes, including ledger-only batches for
  rejections and the extra batches when a queued command runs. All batches of one submission must
  be journalled together.
- `prepare(issuer, command, at)` computes without committing; `commit()` refuses if anything else
  committed meanwhile. This is the hook for journal-before-apply on the server.
- `replay(batch)` reapplies a journalled batch without re-running handlers; the test rebuilds an
  identical state and ledger from the batches of a run with rejections, queueing and an
  adjudication.
- `checkInvariants(world, state, ledger)` checks creatures, occupancy, control, objects, knowledge,
  adjudications and attention, the queue and the ledger. Restore runs it and refuses a save with
  the violations listed; `GameSessionOptions.assertInvariants` runs it after every command (on in
  all session tests).

## Implementation notes (phase 3 step 2: `apps/server`)

- **Entry granularity.** One journal entry per submission, holding every `CommittedBatch` it
  produced (the command's own batch and any queued actions it released), so a submission is
  recovered whole or not at all. `journalPos` rises by one per entry. An entry carries the batches
  (issuer, command id, host time, events with audiences, ledger changes) rather than the command
  payload: replay needs only those. Entries are validated with the same Zod schema on write and on
  read, so an entry recovery could not replay is never written (the command fails before it is
  acknowledged and the session halts).
- **File layout** (`apps/server/src/session-store.ts`), one directory per session:
  `snapshot-<pos>.json` (save format plus `journalPos`), `journal-<pos>.jsonl` (entries after
  `<pos>`), and `lock` (the owning process id, created exclusively; a lock left by a process that
  is no longer running is removed and the exclusive create retried once, so two processes never
  write one journal; `--reset` refuses while another process holds the lock). Each line is
  `<crc32> <json>\n`; the checksum catches damage that still parses.
- **Commit order** (`durable-session.ts`): `prepare` against the current state → append → `fsync`
  → `commit` in memory → the session host acknowledges and broadcasts. The wrapper refuses to
  write an entry for a submission prepared before another one was committed. Writes are
  synchronous, one flush per submission; there is no group commit, because on the cloud test
  container a submission with its flush took 0.19 ms median and 0.44 ms at the 95th percentile
  (400 submissions). That container is not the owner's hardware; the phase 3 benchmark measures
  it on the real host before group commit is considered.
- **Write failure.** The command is answered `internal-error`, nothing is applied, connected players
  (and anyone who connects later) are told the game is paused, timers stop, and every later command is refused until a restart
  recovers. If the flush failed after the bytes were written, the entry may survive: recovery then
  includes it, and a client resending the same command id gets its recorded outcome from the
  ledger, never a second application.
- **Torn entries.** Only a last line that was never completely written is discarded: one with no
  line end, no checksum or a checksum that does not match, or one followed only by zero bytes.
  Recovery truncates the file there before appending. A line whose checksum matches was written
  whole and may have been acknowledged, so if it does not parse or fails the schema (for example
  after a schema change), recovery stops instead, wherever the line is. Any fault on an earlier
  line also stops recovery with the problem listed; so do a gap, a repeat, another session's entry,
  a non-empty segment newer than the latest snapshot, a replay error, or a broken invariant after
  replay.
- **Snapshots** every 500 entries (configurable): the new segment file is created first, the
  snapshot is written to a temporary file, flushed, renamed into place and the directory flushed;
  older files are then deleted. A failure before the rename keeps the current segment; a failure
  during it stops the session like a write failure. Windows cannot flush a directory, so that step
  is skipped there. Snapshots use the save format, which holds the whole event log, and are written
  synchronously before the 500th command's acknowledgement; that cost grows with the campaign.
  Acceptable for the playtest; the phase 3 benchmark measures it, and the options are to trim the
  log in snapshots or to snapshot after acknowledging (the journal already holds the entry).
- **Transport** (`server.ts`): `ws://<host>:<port>/play?player=<id>`, loopback only by default
  because players are not authenticated yet; browser origins other than loopback are refused unless
  configured; unknown players and other paths are refused before the upgrade; text messages up to
  64 KiB. A 250 ms tick runs `SessionHost.tick()` for timers and disconnects.
- **CLI** (`pnpm game-server`): creates the session from the adventure and players given, or
  recovers it; `--reset` moves the old directory aside and starts afresh. Recovery problems are
  printed and the session is not opened.
- **Not yet:** player authentication before the server is reachable beyond the owner's machine.
  The client's WebSocket transport and the GM orchestrator on the server with a durable spend store
  landed in phase 3 step 4 (ADR 0021). After a restart, players who never reconnect now
  start their disconnect grace period when the host starts (phase 3 step 3), so their queued actions
  are dropped and their rolls made like anyone else's.
