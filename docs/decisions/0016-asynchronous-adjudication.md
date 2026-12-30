# ADR 0016: Asynchronous adjudication: GM attention, a shared action queue and stale-response checks

Status: Accepted. Session side **implemented** (phase 3 step 1); the GM orchestrator with the mock
provider **implemented** (phase 3 step 3, `packages/gm`, ADR 0020). See "Implementation notes" at the end.
Date: 2026-12-15

## Desktop amendment, 2026-12-30

The owner approved the desktop movement freeze in #118. While attention is held, the
session rejects player movement with `movement-frozen` through adjudication and presentation.
This covers `MoveCharacter`, `EnterRegion` and `StepCharacter` for every player. The same rule
applies to travel. A fresh request is required after the action ends. Other declared
intentions can still queue. Movements caused by a ruling or companion follow stay in the
batch that produced them. This supersedes the earlier examples of queueing a move.

Protocol 26 adds short fixed-point exploration steps. Each names the authoritative start,
location and horizontal destination. A step is at most 1.5 cells, enough to cross a diagonal
between adjacent centers. Trace grid boundaries in order and check each footprint against
known floor, walls, doors and occupancy. Reuse the normal movement events for the confirmed
position, discovery, entry, companions and first contact. On encounter entry combatants
settle at the centers of their current tactical spaces at zero cost. Combat still uses grid
movement with a turn and a movement budget.

The host accepts at most ten walk updates per second per connected player across sockets.
Excess traffic gets a transient `step-rate` refusal before it reaches the journal.
A confirmed player view remains the authority for reconciliation. The UI clears held movement
and pauses walking and travel through presentation. Free-position camera prediction is #120.

## Context

A creative action needs AI calls that take seconds. Audit finding F4
(`docs/audits/2026-12-15-phase-1-2-architecture-audit.md`, section 4) showed that the session has no
record of work in flight, no record of what an AI answer was based on, and no way to tell a late
answer that is still valid from one that no longer is.

The owner decided on 2026-12-15, in three steps:

1. Adopt the audit's dependency-specific revision checking with explicit preconditions, and never
   lock the whole session while an AI response is awaited.
2. To match the social feel of a table: while one player's consequential action is with the GM,
   other players generally **wait their turn** for consequential actions. Their consequential
   actions go into a shared queue, are revalidated when their turn comes and can be cancelled.
   Non-consequential activity continues. Reactions, assistance, cooperative actions and
   GM-requested participation are explicit exceptions. One player at a time visibly has the GM's
   attention. Timeouts, cancellation and disconnect handling must keep the session from stalling.
   Free exploration returns when no adjudication is active. The revision and precondition checks
   stay as a secondary safeguard.
3. After reviewing the first draft: **the player rolls**. Committing a check and generating its
   result are separate stages; the player is prompted and initiates the roll (a Roll button in
   phase 3, physical dice in phase 5), cannot escape a committed check by refusing or
   disconnecting, and a retried roll request cannot produce another result. **The GM finishes
   speaking**: a presentation stage for narration comes before attention moves on, without
   requiring every client to acknowledge it. **AI calls stay distinct by stage but not by
   necessity**: adjudication, interpretation and narration remain separate stages, but a stage
   that can be resolved mechanically or from committed outcomes does not need its own paid call.

The attention rule is a **gameplay rule**, not a technical lock: the server, rendering, networking
and non-consequential interactions stay responsive throughout.

This ADR builds on:

- ADR 0003 (commands, events, pure reducers): the session stays synchronous and pure. Waiting for
  the AI happens in the orchestrator; the session only records it.
- ADR 0009 (the GM issues commands, never writes state; committed checks before the roll).
- ADR 0018 (issuers and the command ledger, implemented): `Issuer = player | gm`, per-command issuer
  policies, GM authority independent of `isHost`, a ledger keyed by `(issuer, commandId)` that
  replays the original outcome and rejects a reused id with a different payload
  (`command-id-conflict`), saved and committed atomically with state and log. The GM issuer carries
  no run id, so GM command ids derived from adjudication keys stay stable across orchestrator
  restarts. This ADR adds a third kind, `{ kind: 'system' }`, for timers and disconnects
  (section 10), when the first command that needs it is built.
- ADR 0017 (server journal, recovery and AI spend accounting).
- ADR 0019 (player roll input: virtual dice and manual entry).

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
policy each command declares under ADR 0018.

| Class           | Examples                                                                                                                       | While attention is held                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| _client-only_   | look around, board rotate and zoom, switch perspective, open character sheet, browse inventory and abilities, draft an action  | never reaches the session; always available              |
| `free`          | table chat, cancel own queued action, cancel own intent, host session controls (pause, remove player, skip narration)          | runs immediately                                         |
| `attention`     | commands by the player whose adjudication holds attention, about that adjudication: answer a clarification, roll when prompted | runs immediately if the adjudication is in that state    |
| movement        | a step, a board move or entering a region                                                                                      | refused with `movement-frozen`                           |
| `consequential` | open a door, talk to or act on an NPC, change inventory, use an ability, declare a creative intent                             | **queued** (section 3)                                   |
| `participation` | reaction, assist, cooperate, answer a GM request for participation (including a requested roll)                                | runs immediately if an open window allows it (section 4) |
| GM and system   | GM stage commands, narration completion, timeouts, automatic rolls, disconnect handling                                        | run immediately; they are how adjudication progresses    |

Changing campaign settings is `consequential`, because the active adjudication was committed under
the current settings. Communication between players stays outside the session (a chat channel now,
voice in phase 9); if chat is routed through the session it is `free`.

### 2. GM attention

- `SessionState.attention` is either `null` (free exploration) or
  `{ adjudicationId, actor, declaredBy, phase }`, where `phase` is `adjudicating` or `presenting`.
  At most one adjudication holds attention per session.
- A `DeclareIntent` that arrives while attention is free takes it immediately. One that arrives
  while attention is held is queued like any consequential command. A queued intent has no
  adjudication record, makes no AI call and reserves no money until it reaches the front.
- When the adjudication becomes terminal, its mechanical outcome is committed and attention moves
  to `presenting` in the same batch (section 7). Attention is released only when presentation ends;
  the session then advances the queue (section 3).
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
- **Advance.** After any batch that releases attention, the session takes the head of the queue and
  runs its command through the normal pipeline, under its original issuer and id, against the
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

Participation is allowed while attention is held only through a **window** recorded on the
adjudication record, so every exception is explicit, bounded and validated:

- **GM-requested participation.** The GM command
  `RequestParticipation(adjudicationId, characterIds, kind, prompt)` opens a window for named
  characters (a group check, or "does anyone stop him?"). Those characters' players may answer with
  `Participate`; others may not. A requested roll follows the same rules as the actor's roll
  (section 6).
- **Assistance and cooperation.** While the adjudication is `pending` (before a check is
  committed), any character who meets the intent type's assist preconditions (present, conscious,
  within range, not the actor) may submit `Assist` or `Cooperate`. The orchestrator includes them in
  the next attempt's context and basis. Once a check is committed the window closes, so help cannot
  be added after the DC is known.
- **Reactions.** Only when the rules engine opens a reaction window for a trigger (most reactions
  arrive in phase 7). The first phase 3 slice has no reaction window.
- No window is open while attention is `presenting`.
- Every window has a deadline (section 10). An answer after the window closes is rejected.
- Participation commands change the world only through the adjudication they join, or through
  their own effects, validated like any other command.

### 5. Adjudication records and the read set (secondary safeguard)

With the queue in place, most changes that could make an AI answer stale wait their turn. The read
set still catches the rest: participation, the GM's own earlier consequences, timers and NPC
schedules when they arrive, and recovery after a crash.

**Record.** `DeclareIntent`, when it takes attention, commits `IntentDeclared` and creates
`SessionState.adjudications[adjudicationId]`:

| Field                     | Meaning                                                                                                                                 |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `adjudicationId`          | From the declaring event's sequence number: deterministic, monotonic, survives save, load and recovery.                                 |
| `actor`, `declaredBy`     | The acting character, and the player issuer who declared it (for cancel, clarification and rolling).                                    |
| `intent`                  | Intent type from a closed list (for example `talk`, `persuade`, `search`), target ids, and the player's text (untrusted).               |
| `locationId`              | Where the actor was when it took attention.                                                                                             |
| `status`, `stage`         | Section 7. `stage` is `adjudication`, `interpretation` or `narration`.                                                                  |
| `attempt`                 | Current attempt for the current stage, starting at 1. Only the session increments it.                                                   |
| `basis`                   | Read set of the current attempt.                                                                                                        |
| `preconditions`           | Engine preconditions plus narrower ones committed with the check.                                                                       |
| `participants`, `windows` | Characters who joined, and open participation windows with deadlines.                                                                   |
| `check`                   | Once committed: check type, DC, modifiers, advantage, success and failure conditions, consequence bounds, default outcomes (section 6). |
| `roll`                    | Once rolled: the dice, the total, success or failure, and who initiated it (player, or system on timeout). A fact that stands.          |
| `createdAt`, `deadlineAt` | Host-stamped times (section 10).                                                                                                        |
| `terminal`                | Reason (stale precondition, timeout, cancelled by whom) and which consequences were applied or not applied.                             |

Records are server-only. Terminal records are pruned to a bounded history; their events stay in the
log, and a watermark keeps them protected after pruning (section 13).

**Revisions.** Every creature, interactive object (door, gate, chest, lever) and NPC memory record
carries `rev`, incremented by the reducer in the same event that changes it. Each location keeps a
`presenceRev` per region, incremented when a creature enters or leaves the region, which catches new
arrivals that no entity's own revision shows. Revisions come from the event stream, so replay
reproduces them. They never reach a client, since a changed revision would reveal hidden activity.

**Basis.** When the orchestrator builds a context it reads one consistent snapshot and records the
revisions of what the context draws on: the actor, targets, participants, interactive objects in
scope, and the presence revisions of the regions in scope. It submits the basis with
`StartAdjudicationAttempt` (section 9); the session checks that it covers what the intent type
requires. Entities outside the basis are not dependencies.

**Preconditions** are data from a closed, Zod-validated vocabulary, evaluated by pure session
functions: `present(entity, location)`, `conscious(entity)`, `not-condition(entity, fleeing)`,
`not-engaged-hostile(entity)`, `within-range(a, b, feet)`, `object-state(gate, closed)`,
`can-reach(agent, object)`, `attitude-at-least(npc, indifferent)`. Each intent type and each
consequence category declares its engine preconditions; a committed check may add narrower ones,
labelled as an AI ruling. The AI can never remove or weaken the engine's. (Implemented
2026-12-15:) at `CommitCheck` the session rejects a check whose own preconditions name an unknown
entity or location (`unknown-target`), or are false already while nothing they name changed since
the basis (`precondition-failed`): that is malformed GM output, and the GM may try again. Stale
remains the outcome only when the basis changed what the failing precondition is about.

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
   leaves its non-terminal state and attention can move on.

Before the check is committed, a stale answer is discarded whole. Once a check is committed it
stands, and once rolled the result stands (ADR 0009): at interpretation, consequences are checked
one by one, a consequence whose own preconditions fail is recorded as not applied with its reason,
and if the adjudication's own preconditions fail no consequence applies and the record ends
`stale`. The world can change between commit and roll only through participation, since every other
consequential action is queued.

Every mechanical outcome is one atomic batch: status transition, consequences, the move of attention
to `presenting`, and the outcome event commit together or not at all (audit finding F10).

### 6. The roll is the player's

- **Commit.** `CommitCheck` (GM) validates and commits the check type, DC, modifiers, advantage
  state, success and failure conditions, permitted consequences with their bounds, and a **default
  outcome** for success and for failure: a minimal set of consequences inside the bounds (possibly
  none) that applies if interpretation cannot be obtained. It commits `CheckCommitted` and moves the
  record to `awaiting-roll`. No die is rolled. The assist window closes.
- **Prompt.** The actor's controller is prompted to roll, with the committed dice request (which
  dice, how many, advantage or disadvantage). The player chooses **virtual dice** (a **Roll button**
  in phase 3, physical virtual dice in phase 5) or **manual entry** of real dice rolled at the
  table (ADR 0019). What is shown of the DC follows campaign settings.
- **Roll.** `RollCheck(adjudicationId, input)` (class `attention`, accepted only from the actor's
  current controller while the record is `awaiting-roll`) takes the raw dice from the session's RNG
  (virtual) or from the validated manual entry, resolves them with the same rules function, and
  commits `CheckRolled` (with the input method) in one batch; the record moves to `rolled`. Clients
  learn the result from the event. In phase 5 the visual dice then resolve to that committed result
  (physically consistent faces, no visible relabelling); the visual never decides it.
- **No second result.** Only a record in `awaiting-roll` can be rolled, by either method, and rolling moves it out of
  that state in the same batch. A repeated `RollCheck` with the same id (double click, resend after
  a lost acknowledgement, reconnect) is answered from the ledger with the original outcome. A
  `RollCheck` with a new id after the roll is rejected (`not-awaiting-roll`). The RNG state never
  leaves the session, so a result cannot be predicted from the prompt.
- **No escape.** Once a check is committed, the player cannot cancel the adjudication, and refusing
  to roll or disconnecting does not avoid the result:
  - **Automatic roll timeout** (campaign setting, configurable; off means "wait for the overall
    cap"): when the roll deadline passes, the system submits `AutoRoll(adjudicationId)` with an id
    derived from the adjudication, which rolls virtually exactly as `RollCheck` would and records
    that the system initiated it.
  - **Disconnect**: if the actor's controller is disconnected while `awaiting-roll`, the system
    rolls virtually when the disconnect grace period ends (or at the roll deadline, if earlier).
  - Host or system cancellation after the check is committed first auto-rolls, then applies the
    default outcome for the result.
- GM-requested participation rolls (section 4) follow the same rules for each participant.

### 7. Presentation: the GM finishes speaking

When an adjudication becomes terminal, its outcome is already committed; attention moves to
`presenting` in the same batch, and the queue does not advance until presentation ends.

- **What is presented.** For a resolved adjudication: GM narration, streamed. For stale, timed-out,
  cancelled or declined outcomes: a short notice (deterministic or narrated, by policy).
- **Streaming.** Narration text streams to its recipients as transient presentation messages
  outside the event log, filtered per recipient like events. When it finishes, the final text is
  committed once as `NarrationDelivered` (recipient-scoped) for recaps and saves. Future streamed
  TTS (phase 9) is another presentation channel for the same text.
- **End of presentation.** The orchestrator submits `PresentationComplete(adjudicationId)` (GM)
  when the stream has finished and the **pacing** allowance has passed: a configurable reading time
  derived from the text length (and, with TTS, the audio duration), with a minimum and maximum.
  Presentation also ends on:
  - **Host skip**: `SkipPresentation` (`free`, host only) ends it at once. The text stays available
    to everyone; only the wait is skipped.
  - **Timeout**: a presentation deadline (configuration) after which the system submits
    `ExpirePresentation`.
  - **Failure**: if the narration call fails, times out or is refused by the spend limits, the
    orchestrator presents a deterministic summary built from the committed outcome and then
    completes. A crash mid-narration is handled in section 12.
- **No client must acknowledge.** Clients may report "finished reading" or "audio finished" as
  hints that a future setting can use to end presentation early when every connected player has
  reported, but presentation never waits for a client beyond the pacing allowance. A disconnected,
  stalled or muted client cannot delay the session.
- **Mechanical outcomes stand** whatever happens to narration. Presentation changes no game state
  apart from attention and the delivered narration record.
- During presentation, players keep every non-consequential interaction; consequential commands
  keep queuing; no participation window is open.

### 8. Lifecycle

```
     DeclareIntent (attention free)                    DeclareIntent (attention held)
                │                                                 │
                ▼                                                 ▼
  ┌──────── pending ◄── AnswerClarification ── clarifying      queued ── cancel ──► dropped
  │       │   │   │  ── RequestClarification ──►┘                 │
  │       │   │   └─ CommitCheck ─► awaiting-roll                 └─ reaches the front:
  │       │   │                        │ RollCheck / AutoRoll        revalidated, then pending
  │       │   │                        ▼                             (or rejected)
  │       │   │                      rolled ── ResolveAdjudication ──┐
  │       │   └─ ResolveWithoutRoll ─────────────────────────────────┤
  │       └─ DeclineIntent / RouteToMechanic ────────────────────────┤
  │                                                                  ▼
  └─► stale / timed-out / cancelled ───────────────────────────► resolved (terminal)
                                                                     │
                         attention: presenting ── PresentationComplete / SkipPresentation /
                                                  ExpirePresentation ──► released, queue advances
```

| Status          | Entered by                                                                                               | Issuer           | Leaves by                                                                                                                    |
| --------------- | -------------------------------------------------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `pending`       | `DeclareIntent` taking attention                                                                         | player           | `CommitCheck`, `ResolveWithoutRoll`, `DeclineIntent`, `RouteToMechanic`, `RequestClarification` (GM); stale; timeout; cancel |
| `clarifying`    | `RequestClarification`                                                                                   | GM               | `AnswerClarification` from the declaring player → `pending`, new attempt; timeout; cancel                                    |
| `awaiting-roll` | `CommitCheck` (no roll yet)                                                                              | GM               | `RollCheck` (actor's controller) or `AutoRoll` (system). Cannot be cancelled or expire without a roll                        |
| `rolled`        | `RollCheck` or `AutoRoll`                                                                                | player or system | `ResolveAdjudication` (GM); stale; interpretation timeout or system cancel, which apply the committed default outcome        |
| `resolved`      | `ResolveWithoutRoll`, `ResolveAdjudication`, `DeclineIntent`, `RouteToMechanic`, default outcome applied | GM or system     | terminal                                                                                                                     |
| `stale`         | a GM stage command whose preconditions fail                                                              | GM               | terminal                                                                                                                     |
| `timed-out`     | `ExpireAdjudication` before a check is committed                                                         | system           | terminal                                                                                                                     |
| `cancelled`     | `CancelIntent` before a check is committed                                                               | player or system | terminal                                                                                                                     |

Every terminal status moves attention to `presenting`; presentation ends attention.
`StartAdjudicationAttempt` (GM) records a new attempt, its stage and basis without changing status.
`RouteToMechanic` carries the ordinary engine command (for example an attack) for the actor; the
session ends the adjudication and runs that command under a derived id before it advances the queue,
so the actor is not sent to the back of the line.

### 9. AI stages, execution paths, attempts and retries

**Stages stay distinct.** Adjudication (does this need a check, and what is committed), interpretation
(what the confirmed result does, within the committed bounds) and narration (what players are told)
remain separate stages in the state machine, with separate contexts: narration context only ever
holds committed outcomes and what each recipient may know (ADR 0009).

**Calls are not one per stage.** A stage that can be resolved mechanically or from committed outcomes
does not need its own paid call. Phase 3 implements these execution paths behind the same commands
and benchmarks them (latency, cost, creative quality, integrity); the default path is chosen from
the benchmark and recorded in `docs/AI_GM_SPEC.md`:

| Path                     | Adjudication | Interpretation                                                                                     | Narration                                                                     | Paid calls |
| ------------------------ | ------------ | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------- |
| A. Full                  | AI           | AI                                                                                                 | AI                                                                            | 3          |
| B. Committed outcomes    | AI           | mechanical: the committed default (or a pre-committed outcome per result) is applied by the engine | AI                                                                            | 2          |
| C. Interpret and narrate | AI           | AI, in the same call as narration, using the narration-safe context only                           | AI (same call)                                                                | 2          |
| D. No roll               | AI           | none                                                                                               | AI, or folded into the adjudication answer when the context is narration-safe | 1 or 2     |
| E. Routine or declined   | none or AI   | none                                                                                               | template or short AI                                                          | 0 or 1     |

Rules that no path may relax: every consequence is validated by the session before anything is
narrated as having happened; narration streamed to players starts only after the outcome it
describes is committed (a combined call's text is buffered until the commit succeeds, and discarded
if it does not); a combined call is used only when the context builder determines deterministically
that the context contains nothing the recipients may not know. Narrative quality and game-state
integrity are not traded for cost: a cheaper path is chosen only if the benchmark shows comparable
quality.

**Attempts and keys.**

- Before each provider call the orchestrator submits
  `StartAdjudicationAttempt(adjudicationId, stage, attempt, basis)`. The provider call key is
  `(sessionId, adjudicationId, stage, attempt)`, and the spend reservation for that key is journaled
  with it (ADR 0017). A combined call uses the key of its first stage.
- GM command ids are derived from the key (`adj:<adjudicationId>:<stage>:<attempt>`), so
  resubmission after a lost acknowledgement or a restart is answered from the ledger, and a
  different payload under the same id is rejected.
- **Retry policy.** A new attempt is a new potentially billable request, allowed only:
  - after a response that was received but failed validation, up to `maxAttemptsPerStage`
    (configuration, default 2: one retry);
  - after a stale result before the check is committed, when the campaign's stale policy is
    `re-adjudicate` (one per intent, default off; the default is a short deterministic notice at no
    AI cost);
  - after a clarification is answered, or a participant joins before the check.

  Every attempt is checked against the spending limits first. A request whose outcome is unknown is
  never retried automatically (ADR 0017). Narration is never retried after its text began
  streaming; a failure falls back to the deterministic summary.

- Transport-level resubmission of the same command is not a retry; the ledger makes it a no-op.

### 10. Timeouts, cancellation and disconnects

Attention must always come back. Every waiting state has a deadline, and the system issuer ends it
when the deadline passes.

- **Time.** The session has no clock. The host stamps server time on every command it submits, and
  the stamp is journaled with the command, so replay is deterministic.
- **Deadlines** (configuration, tuned by the phase 3 benchmark): per AI stage (from
  `StartAdjudicationAttempt`), for a clarification answer, for each participation window, for the
  roll (automatic roll timeout, section 6), for presentation (section 7), and an overall cap on how
  long one adjudication may hold attention, whatever happens inside it.
- **Expiry.** A server scheduler submits the matching system command (`ExpireAdjudication`,
  `CloseParticipationWindow`, `AutoRoll`, `ExpirePresentation`). Ids derive from the adjudication
  and stage, so repeats are no-ops, and each handler ignores a record that has moved on. Before a
  check is committed, expiry ends the adjudication with a recipient-safe notice at no AI cost.
  Awaiting a roll, expiry rolls. After the roll, expiry applies the committed default outcome, so a
  roll is never lost.
- **Late answers** after a timeout are rejected at step 1 of the commit-time check. Their cost is
  still recorded (ADR 0017).
- **Cancellation by the player.** `CancelIntent` is accepted from the declaring player or the
  actor's current controller only before a check is committed (`pending`, `clarifying`).
  `CancelQueuedAction` works at any time before the action runs.
- **Cancellation by the host or system** is allowed from any non-terminal status (for example the
  session is closing). After a check is committed it auto-rolls if needed and applies the default
  outcome. The orchestrator stops waiting for a cancelled request, but a sent request is not free:
  its reservation stays counted (ADR 0017).
- **Disconnects.** When the player holding attention disconnects, a grace period (configuration)
  starts. If they reconnect in time nothing changes, and the AI work continues meanwhile. If not:
  before a check is committed, the system cancels the adjudication; awaiting a roll, it auto-rolls;
  after the roll, the adjudication continues without them and its narration is kept for them. A
  disconnected player's queued actions and open participation slots are dropped after the same
  grace period. Presentation never waits for any client. A host disconnect follows the same rules;
  on the server the session keeps running.
- **Server restart.** Attention, the queue and adjudication records are session state and are
  restored with it (section 12).

### 11. What players see

- The projection carries `attention: { characterId, phase } | null` and the queue as an ordered list
  of waiting characters, for everyone who can see those characters. Queued commands are shown only
  to their issuer.
- **Subtle indication** (planned UI and rendering work): a soft glow on the base of the miniature
  that has the GM's attention, the GM avatar turning towards that player's seat, and a quiet HUD line
  naming the character, with small markers for those waiting. Display strings come from
  `packages/core/src/terminology.ts`. No modal and no blocking overlay: other players can still
  look, inspect and prepare.
- The roll prompt (Roll button in phase 3) appears only for the player who must roll, with the
  automatic roll countdown; everyone who can see the actor sees the result.
- A consequential command submitted while attention is held shows as queued in the client at once,
  so waiting is visible and never looks like a frozen game.
- Stale, timeout and dropped notices are built from facts the recipient already knows. If the
  failing fact concerns something the actor cannot perceive, the notice is generic ("the moment
  passes"), so staleness is not an oracle for hidden activity (compare audit finding F11).
- Outcome events name the actor; delivery resolves controllers and knowledge holders (audit F8).

### 12. Recovery after a server restart

Recovery restores state from snapshot plus journal (ADR 0017), including attention, the queue and
the records. Then, for every non-terminal adjudication, the orchestrator looks up the spend ledger
entry for the current key:

| Spend ledger for the current key | Action                                                                                                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Response recorded                | Rebuild the GM command from the recorded response and submit it under its deterministic id. If it was committed before the crash the ledger replays the outcome. Never resent. |
| Reservation only                 | Outcome **unknown**: counted at the reserved amount, not resent (ADR 0017). The system expires the stage: notice before the check, default outcome after the roll.             |
| Nothing (attempt never started)  | If the deadline has not passed, start the attempt. Otherwise expire it.                                                                                                        |

An adjudication in `awaiting-roll` waits for the player's roll again, with its original deadline.
If attention is `presenting` at recovery, the narration stream is not resumed or resent: the
committed narration record is shown if it exists, otherwise the deterministic summary, and
presentation ends after its pacing allowance. If attention is free and the queue is not empty after
recovery (a crash between release and advance), the session advances the queue. Deadlines are
wall-clock times, so downtime counts. The disconnect grace period starts for every player at
recovery.

### 13. Prevention of duplicate mechanical consequences

1. Adjudication ids and queue ids are assigned by the session: one intent, one record; one queued
   command, one entry.
2. The state machine allows one terminal transition per record, only from the expected stage and
   attempt.
3. GM, roll and system command ids are deterministic and issuer-scoped; the persisted ledger replays
   the first outcome and rejects a different payload under the same id. A queued command's ledger
   entry moves to its final outcome exactly once.
4. A check is committed once (only from `pending`) and rolled once (only from `awaiting-roll`); a
   repeated roll request replays the original result.
5. The provider response is recorded durably before any GM command built from it is submitted, so
   recovery replays the answer instead of asking again.
6. Consequences, the status transition and the move to presentation commit as one batch (F10), and
   nothing is acknowledged before the batch is durable (ADR 0017).
7. **Beyond the ledger window.** The ledger keeps 256 entries per issuer (ADR 0018), enough for
   transport retries. Protection that must last longer does not rely on it: adjudication ids are
   monotonic, and the session keeps `adjudicationWatermark`, the highest id whose record has been
   pruned; any command naming an id at or below the watermark, or a terminal record, is rejected
   without effect, however old. Queue ids are protected the same way. Spend records are keyed
   uniquely and kept permanently (ADR 0017). Any future operation that must happen exactly once
   over long periods (real-money transactions, if ever introduced) gets its own durable unique key
   and never relies on the command ledger.

## Scenarios

Each becomes a regression test when the session side is implemented (mock orchestrator, no
provider).

**S1. The guard (owner's scenario).** Player 1 declares `persuade` on the guard: A1 takes attention,
basis `{ hero: 12, guard: 7, gate: 3, presence(gatehouse): 4 }`. Player 2 tries to frighten the
guard away: the intent is queued and Player 2 sees that they are waiting for the GM. A1 resolves:
the guard is friendly and the gate opens; the GM narrates; presentation ends. The queue advances:
Player 2's intent is revalidated (the guard is still present) and takes attention, with a context
that includes the guard's new attitude.

**S2. The guard flees anyway (safeguard).** As S1, but the GM opens a participation window
("does anyone interrupt?") and Player 2's answer makes the guard flee: guard rev 8. The answer for
A1 (`npc-attitude: friendly`, `environment: open gate`) arrives; `not-condition(guard, fleeing)`
fails; A1 is `stale`, nothing applies, and Player 1 gets "the guard bolts before you finish". No
second AI call under the default policy.

**S3. Free exploration.** No adjudication is active: two players move their characters freely and
nothing is queued.

**S4. Queued move revalidated.** While A1 holds attention, Player 3 queues a move into the corridor.
A1's outcome opens the gate and an NPC steps into that corridor cell. The queued move runs after A1's
presentation and is rejected `occupied`; Player 3 gets the drop notice and can move elsewhere.

**S5. Queue cancellation and replacement.** Player 3 queues a move, then cancels it: it never runs.
Player 3 queues a move and then a different action for the same character: the first is cancelled
and replaced.

**S6. Non-consequential activity.** While A1 holds attention (in any phase), Player 2 rotates the
board, opens a character sheet and chats; nothing reaches the queue and nothing waits.

**S7. Assistance.** While A1 is `pending`, Player 2's character, standing beside the hero, assists:
accepted and included in the next attempt's basis. After `CommitCheck`, a second assist is rejected
(window closed).

**S8. The player rolls.** A1 commits DC 13: `awaiting-roll`, no RNG draw yet. Player 1 presses
Roll: 17, success, `rolled`. Interpretation and narration follow.

**S9. Double roll.** Player 1 double-clicks Roll and the client resends after a lost
acknowledgement: the same id replays the original 17. A `RollCheck` with a new id is rejected
`not-awaiting-roll`. Exactly one RNG draw happened.

**S10. Manual entry.** The check is Persuasion with advantage and +5. Player 1 chooses manual entry
and enters 8 and 17: the engine keeps 17 and resolves a total of 22, recorded as `manual`. A
manual entry sent after a virtual result is rejected (ADR 0019).

**S11. Refusing to roll.** Player 1 does not press Roll. At the automatic roll deadline the system
rolls for them; the result stands. Player 1 cannot cancel A1 after `CommitCheck`.

**S12. Disconnect awaiting the roll.** Player 1 disconnects in `awaiting-roll`. At the end of the
grace period the system rolls; interpretation proceeds; Player 1 sees the narration on reconnect.

**S13. Change after the roll.** After the roll of 17, a GM-requested participation by Player 2
knocks the guard unconscious. The success stands; `conscious(guard)` fails; A1 ends `stale` with no
consequence; narration reports the success and that the guard can no longer act on it.

**S14. Narration holds attention.** A1 resolves and narration streams. Player 3's move submitted
mid-narration is queued and runs only after presentation ends (stream finished plus pacing).

**S15. Host skips; client stalls.** During A1's narration the host presses skip: presentation ends
and the queue advances; the text stays available. In another run, one client is muted and never
reports finishing: presentation still ends after the pacing allowance.

**S16. Narration fails.** The narration call fails. A1's committed consequences stand; players get
the deterministic summary; presentation completes; attention moves on.

**S17. Timeout and late answer.** A1's adjudication-stage deadline passes before any check:
`ExpireAdjudication`, notice, presentation, release. The AI answer then arrives and is rejected; its
cost is recorded.

**S18. Clarification never answered.** The GM asks Player 1 to clarify and Player 1 does not answer.
The clarification deadline expires A1 and attention passes on.

**S19. Duplicate submission.** The orchestrator resubmits `ResolveAdjudication` for A1 attempt 1
after a lost acknowledgement: the ledger replays the original outcome. A different payload under the
same id is rejected. A client resends a queued command: answered with its current outcome, and it
does not queue twice.

**S20. Long after the window.** After 300 further GM commands, A1's record is pruned. A replay of
A1's `ResolveAdjudication` is rejected by the watermark, not applied.

**S21. Restart with a recorded response.** Crash after recording the response for
`(A1, interpretation, 1)`, before submitting. Recovery submits from the record; the provider is not
called.

**S22. Restart with a reservation only.** Crash after reservation and send, with no response
recorded. Recovery marks the cost unknown at the reserved amount, does not resend, applies the
default outcome for the roll, presents the deterministic summary and advances the queue.

**S23. Invalid AI output.** The answer fails validation; attempt 2 starts within
`maxAttemptsPerStage` and the limits. A late answer for attempt 1 is rejected.

## Consequences

- `SessionState` gains `attention`, `actionQueue`, `adjudications`, `adjudicationWatermark`, entity
  revisions and per-region presence revisions; the save schema version increases, with a migration
  setting revisions to 0 and the new collections empty.
- Every command type declares a class (section 1); GM and system commands accept only their issuer
  kinds.
- The ledger (ADR 0018) gains the `queued` outcome and its move to a final outcome.
- In exploration only one AI adjudication runs per session at a time, which also bounds concurrent
  AI requests and spend per session.
- The orchestrator holds no game state across restarts apart from the spend ledger and recorded
  responses (ADR 0017).
- Latency matters more now that others wait and the player rolls in between: see the phase 3
  latency target in `docs/AI_GM_SPEC.md`.

## Implementation notes (phase 3 step 1)

Code: `packages/session/src/adjudication/`, `src/handlers/` (intent, gm-stage, roll, presentation,
system, queue), `src/timers.ts`, `src/host.ts`. Vocabulary (intents, consequences, preconditions,
check specification) lives in `packages/rules/src/adjudication.ts`; commands and events in
`packages/protocol`. Scenario tests: `packages/session/test/adjudication.test.ts` with the scripted
GM in `test/table.ts`.

Choices made while implementing, within the decision above:

- **Consequential commands** include `DeclareIntent`, queued per character while
  attention is held. `SelectGameMaster` and `ChangeCampaignSettings` are also consequential but have
  no acting character: they are refused `not-now` while the GM is busy rather than queued.
- **Stage commands** carry `{ adjudicationId, stage, attempt }`. `StartAdjudicationAttempt` records
  the attempt's basis, which must cover the actor, the targets, assistants and the presence of their
  regions. At most 4 attempts per stage.
- **Preconditions.** Engine preconditions (actor conscious, targets present and conscious, within
  10 ft to interact or 60 ft to talk) are derived from the intent at every stage; the record keeps
  only the check's own, narrower ones.
- **Path B** is `CommitCheck` with `interpretation: 'committed'`: the outcome for each result is
  committed before the roll and applied in the roll's batch, with no interpretation call.
- **`ResolveParticipation`** (GM) rules on a requested participant's answer. It carries the stage
  reference of the attempt that asked and is checked like every GM answer: that attempt must still
  be current, the window open (before its deadline), the participant must have answered and not
  yet been ruled on (`ParticipationResolved` marks it, once only), and once a check is committed the
  ruling must stay inside the check's committed bounds as well as the engine's limits. Assistance
  (`Assist`) is not ruled on this way; it is part of the next attempt's basis.
- **A clarification answer ends the attempt that asked** (section 8): `ClarificationAnswered`
  clears the basis, so any answer to the old attempt is refused and the GM must start a new one.
  A participant joining before the check allows a new attempt but does not force one.
- **Narration after the presentation ended.** `DeliverNarration` is accepted for any settled
  adjudication not yet narrated, whatever the attention state, so text the host skipped mid-stream
  or that outlived the presentation timeout still reaches the chronicle, recaps and saves.
  `CompletePresentation` still needs the presentation to be running.
- **Stale notices** reach a player only with the entities their party can see:
  `changedSinceBasis` is filtered per recipient like other events (sections 5 and 11).
- **Timers** are pure: `dueTimers(state, now)` returns system commands with deterministic ids;
  `host.tick()` submits them. Defaults: start 15 s, each stage 30 s, clarification 180 s,
  participation 60 s, presentation 90 s, overall cap 15 min; automatic roll after the campaign's
  `rollTimeoutSeconds` (default 120, 0 turns it off). Disconnect grace on the host: 60 s.
- **Pruning** keeps the 16 newest terminal records; older ids fall below the watermark.
- **Not yet implemented:** `RouteToMechanic` (no engine mechanic to route to until phases 6 and 7);
  checks rolled by participants. S21 and S22 are tested in `packages/gm`.
- **S6** is tested at the host: while an adjudication holds attention, in every phase, another
  player's resync is answered at once with the current attention and an empty queue, and adds no
  event, queue entry or ledger record. Board rotation, zoom and camera moves never leave the client
  (`applyBoardIntent` takes only the board). There is no chat or character-sheet command yet; when
  they arrive they must be non-consequential and get the same test.
