# ADR 0016: Asynchronous adjudication: GM attention, a shared action queue and stale-response checks

Status: Accepted. Planned (phase 3). The session side lands before any GM orchestrator code.
Date: 2026-12-15

## Context

A creative action needs one or two AI calls that take seconds. Audit finding F4
(`docs/audits/2026-12-15-phase-1-2-architecture-audit.md`, section 4) showed that the session has no
record of work in flight, no record of what an AI answer was based on, and no way to tell a late
answer that is still valid from one that no longer is.

The owner decided on 2026-12-15, in two steps:

1. Adopt the audit's dependency-specific revision checking with explicit preconditions, and never
   lock the whole session while an AI response is awaited.
2. Then, to match the social feel of a table: while one player's consequential action is with the
   GM, other players generally **wait their turn** for consequential actions. Their consequential
   actions go into a shared queue, are revalidated when their turn comes and can be cancelled.
   Non-consequential activity continues. Reactions, assistance, cooperative actions and
   GM-requested participation are explicit exceptions. One player at a time visibly has the GM's
   attention. Timeouts, cancellation and disconnect handling must keep the session from stalling.
   Free exploration returns when no adjudication is active. The revision and precondition checks
   stay as a secondary safeguard.

The second point is a **gameplay rule**, not a technical lock: the server, rendering, networking and
non-consequential interactions stay responsive throughout.

This ADR builds on:

- ADR 0003 (commands, events, pure reducers): the session stays synchronous and pure. Waiting for
  the AI happens in the orchestrator; the session only records it.
- ADR 0009 (the GM issues commands, never writes state; committed checks before the roll).
- ADR 0018 (issuer model and command ledger, audit findings F1 to F3): `Issuer = player | gm`, each
  handler declares which issuer kinds it accepts, GM permission is checked independently of
  `isHost`, and the ledger is keyed by `(issuer, commandId)`, stores a payload fingerprint and the
  original outcome, replays it for a duplicate and rejects a reused id with a different payload
  (`command-id-conflict`). The ledger is saved and committed atomically with state and log. The GM
  issuer carries no run id, so GM command ids derived from adjudication keys stay stable across
  orchestrator restarts. This ADR adds a third kind, `{ kind: 'system' }`, for timers and
  disconnects (section 8), when the first command that needs it is built.
- ADR 0017 (server journal, recovery and AI spend accounting).

## Options considered

| Approach                                                 | Stale answers caught    | Unrelated changes | Table feel           | Verdict                        |
| -------------------------------------------------------- | ----------------------- | ----------------- | -------------------- | ------------------------------ |
| Re-validate consequences only when applied               | Impossible effects only | Unaffected        | Free-for-all         | Necessary, not sufficient      |
| Global sequence check                                    | All                     | Invalidated       | Free-for-all         | Too many false invalidations   |
| Technical lock on the session while a request is pending | All                     | Blocked           | Frozen screen        | Rejected                       |
| Lock the entities involved                               | All                     | Unaffected        | Griefing, deadlocks  | Rejected                       |
| Read set with revisions + preconditions only             | All that matter         | Unaffected        | Free-for-all         | Kept as the safeguard          |
| **GM attention + shared queue, plus read set check**     | All that matter         | Wait their turn   | One player at a time | **Chosen** (owner, 2026-12-15) |

## Decision

### 1. Command classes

Every command type declares one class, checked by the session. This is independent of the issuer
policy each handler declares under ADR 0018.

| Class           | Examples                                                                                                                      | While an adjudication is active                          |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| _client-only_   | look around, board rotate and zoom, switch perspective, open character sheet, browse inventory and abilities, draft an action | never reaches the session; always available              |
| `free`          | table chat, cancel own queued action, cancel own intent, answer a clarification, host session controls (pause, remove player) | runs immediately                                         |
| `consequential` | move, open a door, talk to or act on an NPC, change inventory, use an ability, declare a creative intent                      | **queued** (section 3)                                   |
| `participation` | reaction, assist, cooperate, answer a GM request for participation                                                            | runs immediately if an open window allows it (section 4) |
| GM and system   | GM stage commands, timeouts, disconnect handling                                                                              | run immediately; they are how adjudication progresses    |

Changing campaign settings is `consequential`, because the active adjudication was committed under
the current settings. Communication between players stays outside the session (a chat channel now,
voice in phase 9); if chat is routed through the session it is `free`.

### 2. GM attention

- `SessionState.attention` is either `null` (free exploration) or
  `{ adjudicationId, actor, declaredBy }`. At most one adjudication holds attention per session.
- A `DeclareIntent` that arrives while attention is free takes it immediately. One that arrives
  while attention is held is queued like any consequential command. A queued intent has no
  adjudication record, makes no AI call and reserves no money until it reaches the front.
- Attention is released in the same batch that makes its adjudication terminal (section 6). The
  session then advances the queue (section 3).
- When attention is free and the queue is empty, every consequential command runs immediately, as
  today: free exploration.
- Party splits (phase 4, audit F9) may need one attention per scene. That is decided with party
  splitting; until then there is one per session.

### 3. The shared action queue

- `SessionState.actionQueue` is an ordered list of
  `{ queueId, issuer, commandId, command, enqueuedAt }`. `queueId` comes from the enqueuing event's
  sequence number. Order is arrival order at the session (ADR 0003): first come, first served.
- **Enqueue.** A `consequential` command that arrives while attention is held is checked for shape,
  issuer authorization and the issuer's control of the acting character, then accepted with outcome
  `queued` and event `ActionQueued`. World validation (reachability, occupancy, target state) is
  deferred to execution, because the world will have changed by then.
- **Limit.** One queued action per character. Queuing another for the same character replaces it
  (the old one is cancelled, with an event). The queue is therefore bounded by the number of
  characters.
- **Cancel.** `CancelQueuedAction(queueId)` is `free` and accepted from the player who queued it or
  the character's current controller.
- **Advance.** After any batch that leaves attention free, the session takes the head of the queue
  and runs its command through the normal pipeline, under its original issuer and id, against the
  current state, as a batch of its own. This is the revalidation: a move to a cell that is now
  occupied is rejected with the usual code; a `DeclareIntent` whose target has gone is rejected.
  The session repeats until a command takes attention or the queue is empty. The session does this,
  not the host, so local and server play behave the same and every batch is journaled like any
  other (ADR 0017).
- **Ledger.** The command ledger (ADR 0018) records `queued` first; when the queued command runs or
  is cancelled, the entry moves to its final outcome (`accepted`, `rejected` with its code, or
  `cancelled`) exactly once. A resend of the same id is answered with the entry's current outcome,
  so a queued command can never run twice.
- **Delivery.** The issuer receives `ActionQueued`, then the execution outcome or a recipient-safe
  `QueuedActionDropped` with the rejection reason. Other players see that someone is waiting (who,
  and in what order), not what they queued.

### 4. Exceptions: participation windows

Participation is allowed during an active adjudication only through a **window** recorded on the
adjudication record, so every exception is explicit, bounded and validated:

- **GM-requested participation.** The GM command
  `RequestParticipation(adjudicationId, characterIds, kind, prompt)` opens a window for named
  characters (a group check, or "does anyone stop him?"). Those characters' players may answer with
  `Participate`; others may not.
- **Assistance and cooperation.** While the adjudication is `pending` (before a check is
  committed), any character who meets the intent type's assist preconditions (present, conscious,
  within range, not the actor) may submit `Assist` or `Cooperate`. The orchestrator includes them in
  the next attempt's context and basis. Once a check is committed the window closes, so help cannot
  be added after the DC is known.
- **Reactions.** Only when the rules engine opens a reaction window for a trigger (most reactions
  arrive in phase 7). The first phase 3 slice has no reaction window.
- Every window has a deadline (section 8). An answer after the window closes is rejected.
- Participation commands change the world only through the adjudication they join, or through
  their own effects, validated like any other command.

### 5. Adjudication records and the read set (secondary safeguard)

With the queue in place, most changes that could make an AI answer stale wait their turn. The read
set still catches the rest: participation, the GM's own earlier consequences, timers and NPC
schedules when they arrive, and recovery after a crash.

**Record.** `DeclareIntent`, when it takes attention, commits `IntentDeclared` and creates
`SessionState.adjudications[adjudicationId]`:

| Field                     | Meaning                                                                                                                                       |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `adjudicationId`          | From the declaring event's sequence number: deterministic, survives save, load and recovery.                                                  |
| `actor`, `declaredBy`     | The acting character, and the player issuer who declared it (for cancel and clarification).                                                   |
| `intent`                  | Intent type from a closed list (for example `persuade`, `improvise-use`, `search`), target ids, and the player's text (untrusted).            |
| `locationId`              | Where the actor was when it took attention.                                                                                                   |
| `status`, `stage`         | Section 6. `stage` is `adjudication` (before the roll) or `interpretation` (after it).                                                        |
| `attempt`                 | Current attempt for the current stage, starting at 1. Only the session increments it.                                                         |
| `basis`                   | Read set of the current attempt.                                                                                                              |
| `preconditions`           | Engine preconditions plus narrower ones committed with the check.                                                                             |
| `participants`, `windows` | Characters who joined, and open participation windows with deadlines.                                                                         |
| `check`, `roll`           | Once committed: check type, DC, modifiers, advantage, success and failure conditions, consequence bounds, default outcomes. The roll is fact. |
| `createdAt`, `deadlineAt` | Host-stamped times (section 8).                                                                                                               |
| `terminal`                | Reason (stale precondition, timeout, cancelled by whom) and which consequences were applied or not applied.                                   |

Records are server-only. Terminal records are pruned to a bounded history; their events stay in the
log.

**Revisions.** Every creature, interactive object (door, gate, chest, lever) and NPC memory record
carries `rev`, incremented by the reducer in the same event that changes it. Each location keeps a
`presenceRev` per region, incremented when a creature enters or leaves the region, which catches new
arrivals that no entity's own revision shows. Revisions come from the event stream, so replay
reproduces them. They never reach a client, since a changed revision would reveal hidden activity.

**Basis.** When the orchestrator builds a context it reads one consistent snapshot and records the
revisions of what the context draws on: the actor, targets, participants, interactive objects in
scope, and the presence revisions of the regions in scope. It submits the basis with
`StartAdjudicationAttempt` (section 7); the session checks that it covers what the intent type
requires. Entities outside the basis are not dependencies.

**Preconditions** are data from a closed, Zod-validated vocabulary, evaluated by pure session
functions: `present(entity, location)`, `conscious(entity)`, `not-condition(entity, fleeing)`,
`not-engaged-hostile(entity)`, `within-range(a, b, feet)`, `object-state(gate, closed)`,
`can-reach(agent, object)`, `attitude-at-least(npc, indifferent)`. Each intent type and each
consequence category declares its engine preconditions; a committed check may add narrower ones,
labelled as an AI ruling. The AI can never remove or weaken the engine's.

**Commit-time check.** Every GM stage command carries `{ adjudicationId, stage, attempt, basis }`.
Its handler:

1. Rejects (nothing changes) if the record is terminal, in another stage or on another attempt: a
   late answer, or an answer after a timeout or cancellation.
2. Compares every basis revision with current state.
3. Evaluates all preconditions. If no revision changed and a precondition fails, that is an engine
   bug and is reported as an invariant violation; the command is handled the same way.
4. If all hold, validates each consequence against current state and campaign bounds and commits.
   Entities whose revision changed are listed on the outcome event, so narration uses current
   state.
5. If a precondition fails, the command is **accepted** and its effect is `AdjudicationStale` with
   the failed precondition: no consequence applies. It is accepted, not rejected, so that the record
   leaves its non-terminal state and attention is released.

Before the roll a stale answer is discarded whole. After the roll, the roll and its success or
failure stand (ADR 0009): consequences are checked one by one, a consequence whose own
preconditions fail is recorded as not applied with its reason, and if the adjudication's own
preconditions fail no consequence applies and the record ends `stale`. The roll is made inside
`CommitCheck`, so there is no gap between committing a check and rolling it.

Every outcome is one atomic batch: status transition, consequences, attention release and outcome
event commit together or not at all (audit finding F10). Queue advancement follows in its own
batches.

### 6. Lifecycle

```
     DeclareIntent (attention free)                 DeclareIntent (attention held)
                │                                              │
                ▼                                              ▼
  ┌──────── pending ◄── AnswerClarification ── clarifying    queued ── cancel ──► dropped
  │  (holds GM attention) ── RequestClarification ──►┘         │
  │       │       │       │                                    └─ reaches the front:
  │       │       │       └─ CommitCheck ──► rolled               revalidated, then pending
  │       │       └─ ResolveWithoutRoll ───────┤ ResolveAdjudication  (or rejected)
  │       └─ DeclineIntent / RouteToMechanic ──┤
  │                                            ▼
  │                                        resolved
  └─► stale (failed precondition)   timed-out (deadline)   cancelled
      Every terminal status releases attention; the queue then advances.
```

| Status       | Entered by                                                                      | Issuer           | Leaves by                                                                                                                    |
| ------------ | ------------------------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `pending`    | `DeclareIntent` taking attention                                                | player           | `CommitCheck`, `ResolveWithoutRoll`, `DeclineIntent`, `RouteToMechanic`, `RequestClarification` (GM); stale; timeout; cancel |
| `clarifying` | `RequestClarification`                                                          | GM               | `AnswerClarification` from the declaring player → `pending`, new attempt; timeout; cancel                                    |
| `rolled`     | `CommitCheck` (commits the check and rolls in one batch)                        | GM               | `ResolveAdjudication`; stale; timeout or system cancel, which apply the committed default outcome                            |
| `resolved`   | `ResolveWithoutRoll`, `ResolveAdjudication`, `DeclineIntent`, `RouteToMechanic` | GM               | terminal                                                                                                                     |
| `stale`      | a GM stage command whose preconditions fail                                     | GM               | terminal                                                                                                                     |
| `timed-out`  | `ExpireAdjudication`                                                            | system           | terminal                                                                                                                     |
| `cancelled`  | `CancelIntent`                                                                  | player or system | terminal                                                                                                                     |

`StartAdjudicationAttempt` (GM) records a new attempt, its stage and basis without changing status.
`RouteToMechanic` carries the ordinary engine command (for example an attack) for the actor; the
session ends the adjudication and runs that command under a derived id in the next batch, before it
advances the queue, so the actor is not sent to the back of the line.

### 7. Attempts, retries and AI request keys

- Before each provider call the orchestrator submits
  `StartAdjudicationAttempt(adjudicationId, stage, attempt, basis)`. The provider call key is
  `(sessionId, adjudicationId, stage, attempt)`, and the spend reservation for that key is journaled
  with it (ADR 0017).
- GM command ids are derived from the key (`adj:<adjudicationId>:<stage>:<attempt>`), so
  resubmission after a lost acknowledgement or a restart is answered from the ledger, and a
  different payload under the same id is rejected.
- **Retry policy.** A new attempt is a new potentially billable request, allowed only:
  - after a response that was received but failed validation, up to `maxAttemptsPerStage`
    (configuration, default 2: one retry);
  - after a stale result before the roll, when the campaign's stale policy is `re-adjudicate` (one
    per intent, default off; the default is a short deterministic notice at no AI cost);
  - after a clarification is answered, or a participant joins before the check.

  Every attempt is checked against the spending limits first. A request whose outcome is unknown is
  never retried automatically (ADR 0017).

- Transport-level resubmission of the same command is not a retry; the ledger makes it a no-op.

### 8. Timeouts, cancellation and disconnects

Attention must always come back. Every non-terminal state has a deadline, and the system issuer ends
it when the deadline passes.

- **Time.** The session has no clock. The host stamps server time on every command it submits, and
  the stamp is journaled with the command, so replay is deterministic.
- **Deadlines** (configuration, tuned by the phase 3 benchmark): per AI stage (from
  `StartAdjudicationAttempt`), for a clarification answer, for each participation window, and an
  overall cap on how long one adjudication may hold attention (from `DeclareIntent`), whatever
  happens inside it.
- **Expiry.** A server scheduler submits `ExpireAdjudication(adjudicationId, stage, attempt)` or
  `CloseParticipationWindow(...)` as the system issuer. Ids derive from the key, so repeats are
  no-ops, and the handler ignores a record that has moved on. Before the roll the actor's controller
  gets a deterministic, recipient-safe notice at no AI cost. After the roll the committed check's
  **default outcome** for the rolled result applies: `CommitCheck` must carry, for success and for
  failure, a minimal set of consequences inside the committed bounds (possibly none), so a roll is
  never lost.
- **Late answers** after a timeout are rejected at step 1 of the commit-time check. Their cost is
  still recorded (ADR 0017).
- **Cancellation by the player.** `CancelIntent` is accepted from the declaring player or the
  actor's current controller while `pending` or `clarifying`. After the roll a player cannot cancel,
  so cancelling cannot discard a bad roll. `CancelQueuedAction` works at any time before the action
  runs.
- **Cancellation by the host or system** is allowed from any non-terminal status (for example the
  session is closing); after the roll it applies the default outcome. The orchestrator stops waiting
  for a cancelled request, but a sent request is not free: its reservation stays counted (ADR 0017).
- **Disconnects.** When the player holding attention disconnects, a grace period (configuration)
  starts. If they reconnect in time nothing changes, and the AI work continues meanwhile. If not,
  the system cancels the adjudication (default outcome if rolled) and attention passes on. A
  disconnected player's queued actions and open participation slots are dropped after the same grace
  period. A host disconnect follows the same rules; on the server the session keeps running.
- **Server restart.** Attention, the queue and adjudication records are session state and are
  restored with it (section 10).

### 9. What players see

- The projection carries `attention: { characterId } | null` and the queue as an ordered list of
  waiting characters, for everyone who can see those characters. Queued commands are shown only to
  their issuer.
- **Subtle indication** (planned UI and rendering work): a soft glow on the base of the miniature
  that has the GM's attention, the GM avatar turning towards that player's seat, and a quiet HUD line
  naming the character, with small markers for those waiting. Display strings come from
  `packages/core/src/terminology.ts`. No modal and no blocking overlay: other players can still
  look, inspect and prepare.
- A consequential command submitted while attention is held shows as queued in the client at once,
  so waiting is visible and never looks like a frozen game.
- Stale, timeout and dropped notices are built from facts the recipient already knows. If the
  failing fact concerns something the actor cannot perceive, the notice is generic ("the moment
  passes"), so staleness is not an oracle for hidden activity (compare audit finding F11).
- Outcome events name the actor; delivery resolves controllers and knowledge holders (audit F8).

### 10. Recovery after a server restart

Recovery restores state from snapshot plus journal (ADR 0017), including attention, the queue and
the records. Then, for every non-terminal adjudication, the orchestrator looks up the spend ledger
entry for the current key:

| Spend ledger for the current key | Action                                                                                                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Response recorded                | Rebuild the GM command from the recorded response and submit it under its deterministic id. If it was committed before the crash the ledger replays the outcome. Never resent. |
| Reservation only                 | Outcome **unknown**: counted at the reserved amount, not resent (ADR 0017). The system expires the adjudication (default outcome if rolled) and attention passes on.           |
| Nothing (attempt never started)  | If the deadline has not passed, start the attempt. Otherwise expire it.                                                                                                        |

If attention is free and the queue is not empty after recovery (a crash between release and
advance), the session advances the queue. Deadlines are wall-clock times, so downtime counts. The
disconnect grace period starts for every player at recovery.

### 11. Prevention of duplicate mechanical consequences

1. Adjudication ids and queue ids are assigned by the session: one intent, one record; one queued
   command, one entry.
2. The state machine allows one terminal transition per record, only from the expected stage and
   attempt.
3. GM command ids are deterministic and issuer-scoped; the persisted ledger replays the first
   outcome and rejects a different payload under the same id. A queued command's ledger entry moves
   to its final outcome exactly once.
4. The roll is made inside `CommitCheck`; a repeat replays, and a record past `pending` cannot
   commit another check, so there is no re-roll.
5. The provider response is recorded durably before any GM command built from it is submitted, so
   recovery replays the answer instead of asking again.
6. Consequences, the status transition and attention release commit as one batch (F10), and
   nothing is acknowledged before the batch is durable (ADR 0017).

## Scenarios

Each becomes a regression test when the session side is implemented (mock orchestrator, no
provider).

**S1. The guard (owner's scenario).** Player 1 declares `persuade` on the guard: A1 takes attention,
basis `{ hero: 12, guard: 7, gate: 3, presence(gatehouse): 4 }`. Player 2 tries to frighten the
guard away: the intent is queued and Player 2 sees that they are waiting for the GM. A1 resolves:
the guard is friendly and the gate opens. The queue advances: Player 2's intent is revalidated (the
guard is still present) and takes attention, with a context that includes the guard's new attitude.

**S2. The guard flees anyway (safeguard).** As S1, but the GM opens a participation window
("does anyone interrupt?") and Player 2's answer makes the guard flee: guard rev 8. The answer for
A1 (`npc-attitude: friendly`, `environment: open gate`) arrives; `not-condition(guard, fleeing)`
fails; A1 is `stale`, nothing applies, and Player 1 gets "the guard bolts before you finish". No
second AI call under the default policy.

**S3. Free exploration.** No adjudication is active: two players move their characters freely and
nothing is queued.

**S4. Queued move revalidated.** While A1 holds attention, Player 3 queues a move into the corridor.
A1's outcome opens the gate and an NPC steps into that corridor cell. The queued move runs after A1
and is rejected `occupied`; Player 3 gets the drop notice and can move elsewhere.

**S5. Queue cancellation and replacement.** Player 3 queues a move, then cancels it: it never runs.
Player 3 queues a move and then a different action for the same character: the first is cancelled
and replaced.

**S6. Non-consequential activity.** While A1 holds attention, Player 2 rotates the board, opens a
character sheet and chats; nothing reaches the queue and nothing waits.

**S7. Assistance.** While A1 is `pending`, Player 2's character, standing beside the hero, assists:
accepted and included in the next attempt's basis. After `CommitCheck`, a second assist is rejected
(window closed).

**S8. Change after the roll.** A1 commits DC 13 and rolls 17. Before interpretation arrives, a
GM-requested participation by Player 2 knocks the guard unconscious. The success stands;
`conscious(guard)` fails; A1 ends `stale` with no consequence; narration reports the success and
that the guard can no longer act on it.

**S9. Timeout and late answer.** A1's stage deadline passes: `ExpireAdjudication`, notice, attention
released, the queue advances. The AI answer then arrives and is rejected; its cost is recorded.

**S10. Clarification never answered.** The GM asks Player 1 to clarify and Player 1 does not answer.
The clarification deadline expires A1 and attention passes on.

**S11. Disconnect.** Player 1 disconnects while A1 is `rolled`. The grace period passes: the system
cancels A1, applies the default outcome for the roll and releases attention; Player 1's queued
action is dropped.

**S12. Duplicate submission.** The orchestrator resubmits `ResolveAdjudication` for A1 attempt 1
after a lost acknowledgement: the ledger replays the original outcome. A different payload under the
same id is rejected. A client resends a queued command: answered with its current outcome, and it
does not queue twice.

**S13. Restart with a recorded response.** Crash after recording the response for
`(A1, interpretation, 1)`, before submitting. Recovery submits from the record; the provider is not
called.

**S14. Restart with a reservation only.** Crash after reservation and send, with no response
recorded. Recovery marks the cost unknown at the reserved amount, does not resend, expires A1 and
advances the queue.

**S15. Invalid AI output.** The answer fails validation; attempt 2 starts within
`maxAttemptsPerStage` and the limits. A late answer for attempt 1 is rejected.

## Consequences

- `SessionState` gains `attention`, `actionQueue`, `adjudications`, entity revisions and per-region
  presence revisions; the save schema version increases, with a migration setting revisions to 0 and
  the new collections empty.
- Every command type declares a class (section 1); GM and system commands accept only their issuer
  kinds.
- The ledger (ADR 0018) gains the `queued` outcome and its move to a final outcome.
- In exploration only one AI adjudication runs per session at a time, which also bounds concurrent
  AI requests and spend per session.
- The orchestrator holds no game state across restarts apart from the spend ledger and recorded
  responses (ADR 0017).
- Narration (AI_GM_SPEC step 7) is generated only from committed outcomes, which carry the
  changed-entity list. Latency matters more now that others wait: see the phase 3 latency target in
  `docs/AI_GM_SPEC.md`.
