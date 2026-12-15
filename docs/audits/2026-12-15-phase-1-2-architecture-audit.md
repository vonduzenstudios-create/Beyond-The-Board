# Independent architecture audit: phases 1 and 2

Date: 2026-12-15. Audited commit: `fc391b5` (`main`, the first playable milestone).
Scope: the repository against `PROJECT_VISION.md` (including Appendix A), the approved
`docs/ARCHITECTURE_REVIEW.md`, the ADRs and the first milestone requirements. No implementation
file was changed. Phase 3 has not been started.

## Recommendation: GO for Phase 3, with conditions

The foundation is sound and lean. The headless packages, enforced boundaries, command → event →
reducer pipeline, Zod at every edge, per-player projection and the two-client test are the right
base, and `pnpm check` passes on `main` (81 tests, no boundary violations). Nothing found needs a
rewrite.

Phase 3 adds the three things the current session was never asked to handle: a second kind of
command issuer (the GM orchestrator), asynchronous work that finishes after the world has moved on,
and a server that must survive restarts while money is being spent. Four items should land as the
**first Phase 3 pull requests, before any orchestrator or provider code**:

1. Issuer-scoped, persisted command idempotency that replays the original result (F1, F2).
2. An issuer model that includes the GM orchestrator (F3).
3. An ADR, plus the session-side state machine, for asynchronous adjudication with read-set
   preconditions (F4, section 4 below).
4. A durability plan for the server: commit journal, invariant check on load (F5, F6).

Items F7 to F9 must be fixed before the first feature that triggers them (named per finding), most
likely inside Phase 3. The rest can wait.

## How this was checked

- Read every file in `packages/session`, `packages/protocol`, the client's net and local modules,
  the spatial projection and visibility code, the rendering lifecycle code and the tests.
- Ran `pnpm check` on `main`: passes.
- Wrote throwaway probe tests (deleted afterwards, not committed) against the real session:

| Probe                                                                   | Result                                   |
| ----------------------------------------------------------------------- | ---------------------------------------- |
| Accept a command, save, restore, resend the same command id             | **accepted again** (applied twice)       |
| Player `guest` submits a command whose id `host` already used           | **`duplicate`**, guest's command dropped |
| Resend a command id that was rejected                                   | `duplicate`, original rejection not sent |
| Restore a save with two creatures in one cell and an unknown controller | **restore succeeds**                     |
| Audience of `CreatureMoved` and `RegionsRevealed`                       | both hard-coded `party`                  |

## 1. Findings

Severity: **High** blocks or endangers the next phase; **Medium** will cost real rework if left
past the stated point; **Low** is worth fixing when nearby.

### F1. Duplicate-command protection does not survive save/load or recovery (High)

- **Where:** `packages/session/src/session.ts`, `createGameSession` (`processed`, `processedOrder`,
  `remember`, lines 41–65); `save.ts`, `createSaveFile` / `restoreSession`.
- **What:** the remembered ids live in a closure. They are not part of `SessionState`, not saved,
  and a restored session starts with an empty set. Confirmed by probe: a command accepted before a
  save is accepted again after restore. The same happens after a server restart, which is exactly
  when clients resend unacknowledged commands.
- **Consequence:** double moves today; in Phase 3, a resent "spend", "roll" or "resolve" applied
  twice, and AI work started twice for one intent.
- **Correction:** move the ledger into `SessionState` (bounded per issuer, e.g. last 256 entries)
  so it is saved, restored and validated with the state. Add the restore-then-resend test.
- **When:** before Phase 3.

### F2. Command ids are global, not scoped to the issuer, and duplicates do not replay the result (High)

- **Where:** `session.ts` `submit` (line 56 checks `command.id` alone); `protocol/src/messages.ts`
  (`outcome: 'duplicate'`); `apps/client/src/net/game-client.ts` (ignores `duplicate`).
- **What:** ids are checked before the issuer is known, so one player's id blocks another's
  (confirmed by probe). Ids are client-chosen strings and every event's `causedBy` shows them to
  all players. A `duplicate` answer does not say what happened the first time, although the schema
  comment says "its earlier outcome stands"; a client whose acknowledgement was lost never learns
  whether it was accepted or why it was rejected.
- **Consequence:** with random UUIDs the cross-player collision is unlikely in friendly play, but
  the key is wrong for a server, for scripted clients, and for the GM orchestrator, whose ids must
  be deterministic (see F4) and would collide across sessions or attempts.
- **Correction:** key the ledger by `(issuer, commandId)`. Store the outcome (accepted with first
  and last seq, or the rejection) and answer a duplicate with that outcome. Consider dropping
  `causedBy` from client-visible events or mapping it to the recipient's own ids only.
- **When:** before Phase 3 (same change as F1).

### F3. The only possible issuer is a player (High)

- **Where:** `session.ts` `submit(playerId, …)` rejects unknown players; `handlers/types.ts`
  `HandlerContext.issuer: PlayerRecord`; `audience.ts` `RecordedEvent.issuer` comment.
- **What:** ADR 0009 says the GM issues commands like a player, but there is no way to express a
  GM (or system/timer) issuer, no GM-only command space, and handlers authorize with `isHost` and
  `controlledBy` on a player record.
- **Consequence:** Phase 3 would either fake the GM as a player (and let a real host-player call GM
  commands) or bolt a second path into `submit`.
- **Correction:** `Issuer = { kind: 'player', playerId } | { kind: 'gm', orchestratorRunId } |
{ kind: 'system' }`; handlers declare which issuer kinds they accept; the host only ever creates
  player issuers from connections, and the GM issuer is reachable only from server code.
- **When:** before Phase 3.

### F4. No model for asynchronous adjudication or stale AI results (High)

- **Where:** `session.ts` (synchronous `submit`, no pending work in state); `state.ts` (no entity
  revisions); `docs/AI_GM_SPEC.md` (flow assumes the world waits); ADR 0003, ADR 0009.
- **What:** the session is synchronous and pure, which is correct, but nothing records that an
  adjudication is in flight, what world facts it was based on, or how a late answer is checked.
  Handlers validate a GM command against the current state, which catches impossible effects (a
  gate that no longer exists) but not effects that are possible yet no longer justified (the guard
  who fled "agrees" to open the gate). See section 4 for the scenario and the recommended design.
- **Consequence:** without it, stale AI consequences can be committed, the same intent can be paid
  for twice, and a server restart mid-request leaves orphaned work.
- **Correction:** section 4. Write it as an ADR and implement the session side (adjudication
  records, entity revisions, preconditions, state machine) before orchestrator code.
- **When:** before Phase 3 orchestrator code; the ADR first.

### F5. No durability or recovery path for a server-hosted session (High for Phase 3)

- **Where:** `save.ts` (save on demand only); `session.ts` (state and log in memory); ADR 0001.
- **What:** recovery today means "load the last save the client asked for". Everything committed
  since is lost, while clients were told `accepted` and saw the events. Phase 3 also adds a spend
  ledger, which must never be lost.
- **Consequence:** after a crash, players see the world jump back; the AI may be called again for
  intents whose results were already narrated and paid for.
- **Correction:** for the Phase 3 server, append each committed batch (events, command ledger
  entry, adjudication transitions) to an append-only journal before acknowledging, and snapshot
  periodically; recover as snapshot plus replay of the journal tail. Reducers are already pure and
  replay is already tested, so this fits ADR 0003 (replay is within one schema version; migrations
  still apply to snapshots only). Keep the spend ledger in the same journal or a store with the
  same guarantee. In-browser local mode can keep save-on-demand.
- **When:** in Phase 3, before any paid call.

### F6. Restore does not check state invariants (Medium)

- **Where:** `save.ts` `restoreSession` (checks schema, adventure, locations, templates, GM only).
- **What:** confirmed by probe: a save with two creatures in one cell and a creature controlled by a
  nonexistent player restores without complaint. Also unchecked: `players[].characterIds` agreeing
  with `creatures[].controlledBy` (two sources of truth for control), `lastSeq` agreeing with the
  log tail, positions on floor, revealed region ids existing in the map.
- **Consequence:** a corrupt or hand-edited save, or a buggy migration, produces a session that
  behaves strangely later instead of failing at load. Recovery (F5) makes this matter more.
- **Correction:** one `checkInvariants(world, state)` used by `restoreSession`, by journal
  recovery, and after every command in tests. Make `controlledBy` the single source of truth and
  derive `characterIds` in the projection, or check both.
- **When:** with F5 in Phase 3.

### F7. Events are filtered per recipient but never projected per recipient (Medium)

- **Where:** `handlers/move-character.ts` (`CreatureMoved` and `RegionsRevealed` audience fixed to
  `party`, lines 72 and 89); `projection.ts` `eventsVisibleTo`; `host.ts` broadcast loop.
- **What:** the view is projected per player, but an event is either delivered whole or not at
  all. `CreatureMoved` always goes to the party with the full path, whoever moved. Today only party
  characters move, so nothing leaks (the two-client test confirms). The first GM command that moves
  an NPC, or any enemy turn, will send unseen positions and paths to every client.
- **Consequence:** hidden-information leaks of exactly the kind ADR 0006 meant to design out, and
  the fix would then touch every event type.
- **Correction:** give each event type a projection function `(event, recipient) → event | partial
| nothing` (for movement: path segments inside the recipient's visible area, or an
  appeared/disappeared pair), and keep the audience as a coarse first filter. Add a two-client test
  where a hidden NPC moves.
- **When:** before the first command that moves or changes a non-party creature (likely Phase 3 GM
  consequences, at the latest Phase 7).

### F8. Knowledge is party-wide and audiences address players, not characters (Medium)

- **Where:** `state.ts` `partyKnowledge`; `audience.ts` (`party` returns true for everyone,
  `players` lists player ids); `knowledge.ts`.
- **What:** there is one implicit party with one shared knowledge store. Private knowledge can only
  be expressed as "send this event to these players", which binds a character's discovery to
  whoever controls the character at that moment and stores nothing in state.
- **Consequence:** the vision requires individual character knowledge, private discoveries,
  companions with their own personalities and NPCs who know only what they plausibly learned. AI
  context retrieval (AI_GM_SPEC step 2) needs "what does this character know", which today cannot
  be asked. Retrofitting after saves and GM memory accumulate means migrating both.
- **Correction:** knowledge holders in state: `knowledge: Record<HolderId, KnowledgeRecord>`, where
  a holder is a party (with an id, allowing splits later) or a character. Audiences name holders
  (`{ kind: 'holders', ids }`), resolved to players at delivery through current control. Party
  knowledge stays the default; a character's private facts sit in its own record; AI retrieval
  reads the actor's record plus its party's.
- **When:** the data shape before the first discovery or private-narration consequence in Phase 3;
  party splits can wait.

### F9. Projection assumes one location per player (Medium)

- **Where:** `projection.ts` `focusLocationId` (first character's location) and the creature filter
  (line 44); `protocol/src/view.ts` `PlayerView.location` (singular).
- **What:** a player controlling two characters in different locations sees only the first one's
  location; the second character disappears from their view.
- **Consequence:** the vision's "multiple characters controlled by one player", companions and
  first person for one character while another stays on the tabletop all need several locations
  per player.
- **Correction:** `PlayerView.locations[]`, one entry per location where the player has a character
  (or the party has knowledge they are entitled to), each with its map view and visible creatures;
  the client chooses which to show. The protocol is versioned and no external client exists, so
  this is cheap now and costly after Phase 12.
- **When:** can wait until party splitting or first person (Phase 4). Phase 3 should key AI context
  off the acting character, not the player's single location, so it does not depend on this.

### F10. A throwing handler or reducer can half-commit and crash the transport (Low)

- **Where:** `session.ts` `submit` (assigns `state` and pushes to `log` per event, lines 76–78);
  `host.ts` `receive` (no try/catch around `session.submit`).
- **What:** if the second of two events fails in a reducer, the first is already committed. Any
  exception escapes into the transport callback.
- **Consequence:** harmless while handlers are this small; GM commands with several consequences
  make multi-event batches common, and on a server an uncaught error kills the session loop.
- **Correction:** apply the batch to a local variable and assign once; catch in the host, answer
  `internal-error`, log, and keep the session alive.
- **When:** with the first multi-consequence GM command.

### F11. Rejection reasons can become an oracle for hidden creatures (Low)

- **Where:** `handlers/move-character.ts` (occupancy uses every creature in the location; rejection
  distinguishes `occupied` from `unreachable`); the client preview uses visible creatures only.
- **What:** with region visibility a creature on known floor is always visible, so nothing leaks
  today. With line of sight (planned) a hidden creature would turn a path the client previewed as
  valid into an `occupied` rejection.
- **Correction:** when line of sight lands, validate against what the mover can perceive and
  resolve hidden blockers as an in-world event ("you bump into something") instead of a rejection.
- **When:** with line of sight.

### F12. Missing tests that matter (Medium)

The existing tests are behavioural and good (two-client wire test, raw-message leak scan, replay
equals state). Missing:

- resend after restore (F1), cross-issuer id reuse and duplicate result replay (F2);
- invariant check after every command, and on load with corrupted saves (F6);
- a hidden NPC moving while two clients are connected (F7);
- a property test: random command sequences from two players, checking invariants, replay
  equality and no leaks;
- once F4 exists: the guard scenario in section 4, the unrelated-change case, a timed-out request
  and a restart with a pending adjudication.

Rendering and input have one unit test; that is acceptable at this stage given the browser smoke
test, but frame and draw-call baselines should be recorded as data (`PERFORMANCE_BUDGET.md`) once a
headset run exists.

## 2. Areas reviewed with no significant findings

- **(1) Organization and boundaries.** Nine packages plus the client, each with a clear owner;
  dependency-cruiser enforces the matrix and the client may import `session` only from
  `src/local/`. Package count is justified by real boundaries (headless versus three.js versus
  Preact).
- **(2) Simulation, presentation, input.** Rendering only consumes `PlayerView` and events
  (`scene-sync.ts`); input emits device-independent intents; path preview reuses the same
  `spatial` code on the player's projected map, so it cannot know more than the player.
- **(3) Authoritative ownership.** One writer (`applyEvent`), handlers are pure, the issuer comes from
  the connection, never the payload (tested).
- **(4) Multiplayer readiness** at the session level is good apart from F1, F2, F7 and F9. The local
  transport serializes and validates every message, so wire bugs show up in local play.
- **(5) Command validation and events.** Typed rejection codes, sender-only rejections, deterministic
  ordering of conflicting commands (tested).
- **(8) Coordinates.** Fixed-point integers at 120 per foot, grid derived from position, tabletop
  scale kept in the renderer (ADR 0015). Facing is not in `Position` yet; adding it is additive.
  `MoveCharacter` is grid-only by design; a free-position command is planned for first person and
  fits the model.
- **(10) Rendering and resources.** Shared materials, merged geometry, instanced floors and walls,
  every view class disposes its geometry and detaches itself, map rebuilt only when its signature
  changes. About 17 draw calls. Small per-call allocations in path preview and `followPath` are
  not worth changing until profiled on a headset.
- **(11) WebXR.** `immersive-vr` with `local-floor`, controller rays, no head-pose manipulation,
  shared frame loop. Unverified on hardware, as the roadmap states; nothing here can be judged
  further without a headset run.
- **(13) Premature engineering.** Little found. The save migration hook is empty but tiny and will be
  needed; the RNG in state is unused until dice but correctly kept server-only. The `input` and
  `ui` packages are small but sit on real dependency boundaries.

## 3. The five most consequential risks

1. **Stale or duplicated AI consequences (F4, F3).** The defining Phase 3 feature has no
   concurrency model yet. Getting this wrong means unfair outcomes, broken narration and double
   spending, and every GM command built on the wrong model has to be redone.
2. **Idempotency that does not survive recovery and is keyed wrongly (F1, F2).** Every retry path
   in a networked, AI-driven game runs through it, including spend.
3. **No durable commit path on the server (F5, F6).** A restart loses acknowledged events and the
   spend ledger, and an unchecked restore hides corruption.
4. **Knowledge model too coarse for private character knowledge (F8, F9).** Cheap to change now,
   expensive once saves, GM memory and AI retrieval depend on it.
5. **Whole-event delivery instead of per-recipient event projection (F7).** The first moving NPC
   leaks; fixing it after many event types exist touches all of them.

## 4. Asynchronous AI requests: the guard scenario and the recommended design

### What would happen today

Player 1 asks to persuade the guard to open the gate. Phase 3 would read the scene, call the
model, and some seconds later submit GM commands. Meanwhile Player 2's action makes the guard flee
(a committed event). The AI then answers "the guard agrees and opens the gate".

- If the answer is turned into "set guard attitude friendly" plus "open gate", both handlers would
  check only that the guard and gate exist and the GM may change them. **Both would be accepted**:
  the gate opens although nobody is left to open it, and the narration contradicts what Player 2
  just saw.
- If the orchestrator compared the global `lastSeq`, **any** change anywhere (a third player moving
  in another room) would invalidate the answer, wasting money and making the GM feel unresponsive.
- If the session were locked while waiting, every player would freeze for the length of a model
  call, which the vision's multiplayer and first-person goals cannot accept.

### Options considered

| Approach                                    | Stale answers caught    | Unrelated changes | Locking                        | Verdict                      |
| ------------------------------------------- | ----------------------- | ----------------- | ------------------------------ | ---------------------------- |
| Re-validate consequences only at apply      | Impossible effects only | Unaffected        | None                           | Necessary, not sufficient    |
| Global sequence check (`expectedSeq`)       | All                     | **Invalidated**   | None                           | Too many false invalidations |
| Global lock while a request is pending      | All                     | Blocked           | **Whole game**                 | Rejected                     |
| Lock the entities involved                  | All                     | Unaffected        | Targets; griefing and deadlock | Rejected as the default      |
| **Read set with revisions + preconditions** | All that matter         | Unaffected        | None                           | **Recommended**              |

### Recommended design for Phase 3

1. **Adjudication records live in session state.** A player's creative intent is a command
   (`DeclareIntent`) that commits `IntentDeclared` and creates an adjudication record:
   `{ adjudicationId, actor, targets, locationId, basis, preconditions, status, attempt }`. The id
   is assigned by the session (for example from the event seq), so it is deterministic and survives
   save, load and recovery. Status moves through
   `pending → check-committed → rolled → resolved`, or `stale`, `cancelled`, `timed-out`. Only the
   session changes status.

2. **Entity revisions form the read set.** Each entity record (creature, object, NPC memory, door
   or gate) carries a `rev` the reducer increments whenever an event changes it. When the
   orchestrator builds the adjudication context it records the revisions it read (`basis`: actor,
   targets, location features in scope). This is optimistic concurrency on what was read, not on
   the whole world.

3. **Preconditions are declared, not inferred.** Each intent type and each consequence category
   declares the facts it depends on, checked by the session in code: for persuasion, the target is
   present, conscious, not fleeing or hostile-engaged, and within conversational range of the actor;
   for "open gate", the gate exists, is closed, and the agent who opens it can reach it. The AI may
   add narrower conditions from the closed vocabulary but cannot remove the engine's.

4. **Commit-time check (compare, then re-evaluate).** Every GM command carries
   `{ adjudicationId, attempt, basis }`. The handler:
   - rejects if the adjudication is not in the expected status (resolves twice, late after
     timeout, wrong attempt): this is also the idempotency guard;
   - if every basis revision is unchanged, validates the consequences normally;
   - if some changed, re-evaluates the declared preconditions against current state; if they still
     hold (the guard took one step but is still there), it proceeds; if not, it marks the
     adjudication `stale` with the failed precondition and applies nothing.
     Each consequence is still validated individually at apply time.

5. **What happens when stale.** Configurable per campaign: (a) a short deterministic, recipient-safe
   notice ("the guard bolts before you finish"), at no AI cost; or (b) one re-adjudication with
   fresh context, counted against the cost limits and capped at one retry per intent. Default (a).

6. **Where in the flow staleness can arise.** Before the roll: discard the AI answer and re-ask or
   notify; nothing was rolled. After `CheckCommitted` and the roll: the roll and its success or
   failure are facts that stand (ADR 0009); only consequence application is re-validated, and a
   consequence whose preconditions failed is recorded as not applied with its reason, so narration
   reflects it. Because the roll happens inside the session in the same command that commits the
   check, the window is the time between the roll and the interpretation answer.

7. **No global lock.** Other players keep acting. One pending adjudication per actor (a second
   intent from the same character is queued or rejected as `busy`). Targets are not locked; an
   optional, cosmetic "in conversation" flag can inform other players and NPC behaviour without
   blocking them. In encounters the turn order already serializes the acting creature, and the
   pending request has a timeout that falls back to (a).

8. **Idempotent AI requests and spend.** The provider call key is
   `(sessionId, adjudicationId, attempt, stage)`. Before calling, the orchestrator writes a spend
   reservation to the journal (F5) under that key; on completion it records actual usage and the
   response before submitting GM commands. On restart, a key with a recorded response is replayed
   from the record and never sent again; a key with only a reservation is either re-sent once
   under the same key (counted once) or marked `timed-out`, by setting. GM command ids are derived
   from the same key, so the issuer-scoped ledger (F1, F2) rejects a second submission.

### Guard scenario under this design

1. Player 1: `DeclareIntent(persuade, target guard, "open the gate")` → adjudication A1 pending,
   basis `{ actor: rev 12, guard: rev 7, gate: rev 3 }`.
2. Player 2's action commits `GuardFled` → guard rev 8 (position and condition change).
3. The AI answers; the orchestrator submits `ResolveAdjudication(A1, attempt 1, basis)` with
   `npc-attitude: friendly` and `environment: open gate`.
4. Guard revision changed → preconditions re-evaluated → "target present and not fleeing" fails →
   A1 becomes `stale`, nothing applied, Player 1 receives the deterministic notice. No second AI
   call under the default setting.
5. Had a third player only walked down another corridor, no basis revision would change and A1
   would resolve normally. Had the guard only shifted one square, the revision would change, the
   preconditions would still hold, and A1 would resolve.

## 5. Changes to existing documents that this audit suggests

Not made here, since this pull request only adds the report: ADR 0003 (issuer-scoped persisted
idempotency; journal and recovery), ADR 0006 (per-recipient event projection; knowledge holders),
ADR 0009 plus a new ADR for asynchronous adjudication, `AI_GM_SPEC.md` (adjudication state
machine, stale handling), `MULTIPLAYER.md` (idempotency wording).
