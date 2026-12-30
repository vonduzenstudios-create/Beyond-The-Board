# Architecture

Updated 2026-12-30 for the integrated desktop build. See
[architecture decisions](decisions/README.md) for rationale and
[the architecture review](ARCHITECTURE_REVIEW.md) for the original findings.

## Runtime topology

```
 Implemented (development, tests, offline play)
 ┌───────────────────────────────────────────────────────────────┐
 │ apps/client (browser / WebXR)                                 │
 │  rendering ◄─ scene-sync ◄─ GameClient ◄─► LocalTransport ─┐  │
 │  input ─► board-interaction ─► GameClient                  │  │
 │  ui (Preact) ◄─ signals ◄─ GameClient                      │  │
 │                                  src/local/ ── SessionHost ─┘  │
 │                                                 └─ session     │
 └───────────────────────────────────────────────────────────────┘

 Implemented (phase 3 step 2): apps/server hosts one session over WebSocket
 (ws://127.0.0.1:8787/play?player=<id>) with the same SessionHost, journaling every change before
 it is acknowledged. Implemented (step 4): the client's WebSocket transport (?server=ws://...),
 and the GM orchestrator with the Claude provider and credentials on the server (ADR 0021). Real AI
 play always uses the server.
```

The local transport encodes every message to JSON and validates it with the protocol's Zod
schemas, exactly as a network hop would, so serialization and leakage bugs surface in local play.

## Packages

| Package       | Owns                                                                                        | May import                                           |
| ------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `core`        | ids, `Result`, seeded RNG (xoshiro128\*\*), fixed-point units, terminology, schema versions | zod                                                  |
| `rules`       | SRD mechanics as data and pure functions: sizes, movement costs, campaign settings, rulings | core, zod                                            |
| `spatial`     | grid maps, edges and walls, A\* pathfinding, region visibility, occupancy, map views        | core, rules, zod                                     |
| `content`     | Zod schemas and cross-reference validation for `content/`                                   | core, rules, spatial, zod                            |
| `protocol`    | wire contract: commands, events, player views, client/server messages                       | core, rules, spatial, zod                            |
| `session`     | authoritative state, command handlers, reducers, projection, saves, session host            | content, core, protocol, rules, spatial, zod         |
| `rendering`   | three.js scene: tavern, table, GM seat, board, miniatures, perf monitor, XR session         | content, core, protocol, rules, spatial, three       |
| `input`       | desktop pointer, keyboard, orbit camera, XR controllers → device-independent intents        | core, three                                          |
| `ui`          | Preact components and shared view-models                                                    | content, core, protocol, rules, preact, signals      |
| `dice`        | cosmetic physical dice: die shapes, symmetry, Rapier pre-simulation, recorded rolls (0025)  | rapier3d-compat                                      |
| `apps/client` | composition root; the only place packages are wired together                                | everything; `session`, `gm` only from `src/local/`   |
| `tools`       | Node scripts (content validation and roots, build guard, GM and dice benchmarks)            | content, protocol, session, gm, dice                 |
| `gm`          | GM orchestrator: contexts, execution paths, mock provider, spend ledger, pacing (ADR 0020)  | content, core, protocol, rules, session, zod         |
| `apps/server` | session hosting over WebSocket, journal, recovery, GM, Claude provider, spend (0017, 0021)  | content, core, gm, protocol, session, tools, ws, sdk |

The first six, `gm` and `dice` are headless: compiled with `lib: ["ES2023"]` and no DOM or Node types, and
dependency-cruiser rejects Node built-ins, three.js and Preact there. `pnpm lint:boundaries`
enforces the whole matrix; a planted forbidden import was verified to fail it.

Character statistics (ADR 0028) are derived, never stored: `rules/src/statistics.ts` computes
ability modifiers, skill, tool and saving throw bonuses, Passive Perception and Initiative, each
total with its labelled, provenance-tagged parts. Check resolution, the GM context and the desktop
character card all call it, through `creatureStatistics()` in `content`. A character built from
origins (ADR 0031: a background, a species, feats, class and subclass features) has base scores plus sourced
grants: `content/src/build.ts` resolves its answers against the definitions in the content bundle
(`backgrounds/`, `feats/`, `species/`, `classes/`, `subclasses/`, `spells/`) into final scores,
proficiencies, Expertise, contributions, resources and the spells the character has by source,
with spell save DCs and attack modifiers from `rules/src/spells.ts` (C3g), so every caller sees
the same final numbers.

## Data flow for a move

1. The player drags a miniature or selects it and clicks a cell.
   `board-interaction` previews the path with the same
   `spatial` pathfinding and `occupancyFor` the server uses, on a map rebuilt from the player's
   `MapView`, so the preview never knows more than the player.
2. `GameClient.submit` sends `{ type: 'command', command: MoveCharacter }` with a fresh id.
3. The session host decodes and validates the message, runs the handler (controller check, known
   floor, occupancy, path within budget), and either rejects to the sender only or appends
   `CreatureMoved` and `RegionsRevealed` events.
4. Reducers apply the events. Each connection receives the events its audience allows plus its own
   projected view.
5. `scene-sync` animates the miniature along the path and updates the revealed map; the UI reads
   the new view through signals.

Doors and features on the board (task #90) come from `PlayerView.objects` the same way: the board
draws a door on the edge between its two cells and leaves the map's wall out of that doorway; a
concealed door is not in the view, so its edge stays a plain wall. A state change from an update
(not a snapshot) swings the panel once every miniature has finished walking, away from the figure
beside it. A click on a door or feature toggles its id as a target of the next action (the play
model's chips); the session decides what that action does.

## Session model

- State (`SessionState`, version 2): players; creatures with fixed-point positions, revisions,
  NPC attitudes, temporary effects and memory; interactive objects (doors and features) with
  states and revisions; knowledge by holder (`party`, `character:<id>`: revealed regions,
  discovered secrets, facts); presence revisions per region; GM attention, the action queue,
  adjudication records and their watermark; the chronicle; chosen GM, campaign setting overrides,
  RNG state, last sequence number.
- Commands: 26 types in three issuer classes. Player: move, declare/cancel intent, answer a
  clarification, roll, assist, participate, cancel a queued action, skip presentation (host),
  cancel an adjudication, plus the host's settings commands. GM: start an attempt, clarify, commit a
  check, resolve without a roll, decline, resolve, request and resolve participation, deliver
  narration, complete presentation. System: expire, automatic roll, expire presentation, handle
  disconnect. Rejection codes are typed (`not-authorized`, `occupied`, `stale`, `out-of-bounds`,
  `invalid-dice-entry`, ...).
- Events carry an audience (everyone, party, players, holders, server only) and are projected per
  recipient (F7): hidden NPCs' changes are dropped, movement paths are clipped, other players'
  queued commands are stripped.
- Issuers: `player` (built by the host from a connection), `gm` (server code only) or `system`
  (timers and disconnects). Each command declares which issuers it accepts; host and GM
  permissions are independent (ADR 0018).
- Idempotency: a command ledger beside the state keeps the last 256 commands per issuer with their
  outcome. A resend of the same command replays the original result; reusing an id for a different
  command is rejected `command-id-conflict` (ADR 0018).
- Atomicity: a command's events are applied to a copy and committed with the ledger in one step; a
  failure commits nothing and the host answers `internal-error`.
- Saves: `{ format, schemaVersion, state, events, commandLedger }` (format version 3, with
  migrations from 1 and 2), validated, checked against content and refused if `checkInvariants`
  finds violations.
- Time: commands are submitted with the host's clock (`submit(issuer, command, at)`); the session
  never reads a clock. `dueTimers(state, now)` lists the system commands whose deadlines passed and
  the host submits them on `tick()`.
- Combat (_implemented_ for one authored fight at a time, ADR 0035, protocol 17): `encounter` in
  state holds combatants, Initiative order, the current turn (movement left, action used) and the
  one pending combat roll. `packages/session/src/combat.ts` runs Initiative, turns and automated
  foes and companions in the batch of the command that reached them, so the session only ever
  waits on a player's roll or turn. Combat numbers come from `combatProfile` in `content`; Hit
  Points are the C5b `expended` record. Players see foes' health as a word, never their numbers.

## Coordinates

- Session: integers in 1/120 ft. A 5 ft cell is 600 units. +Y up, columns along +X, rows along +Z.
- Rendering: meters (1 ft = 0.3048 m). The board's map frame is full scale and the board root is
  scaled to fit the table (ADR 0015), then rotated, zoomed and offset by the player's local
  `BoardTransform`.

## Maps and visibility

- Maps are authored as text layouts: each character is a region key, `#` is rock. Walls are
  generated on edges between rock and floor and between different regions, unless the map lists a
  doorway or secret door on that edge.
- A party sees the regions its characters stand in plus regions across open edges. Secret regions
  and secret doors are never revealed that way. Line of sight is planned.
- Knowing a secret door and passing it are separate (2026-12-15). An adventure may place a door
  object on a secret door's edge (`concealedBy` names the secret). Until the party knows the
  secret, the edge stays a wall and the object is invisible; once known, the door is visible but
  blocks while closed or locked, and the room beyond stays unseen until the door opens. A secret
  door with no door object opens when found, as before. Saves made before a door object existed
  get it open if the secret was already found, so a route that was passable stays passable.
- Rooms (`rooms` in the adventure) carry an authored description per region. The session writes a
  `RoomDescribed` event, with no roll and no model call, the first time the party enters a
  described region, again when the visible state of its objects changed (only the change), and
  whenever a player asks (`LookAround`). `EnterRegion` moves a character into a named or the only
  sensible neighbouring region, the same as a click on the board.
- The chat transcript (`transcript` in state and in each player view, protocol version 6) records
  what the engine itself says: the declared action, each roll as resolved (raw dice, kept dice,
  modifiers, total, success, the DC only when shown, how it was rolled) and room descriptions,
  ordered with narration by a shared sequence number. The GM's prose never repeats the roll.
- Pathfinding: A\* with 8 directions, 5 ft per step including diagonals (the SRD's default grid
  rule), no cutting a wall corner, allies passable but not stoppable, enemies impassable.

## Rendering

- Tavern, table, GM seat and figures are procedural low-poly geometry with vertex colours, merged
  per material (about 17 draw calls for the whole first scene). Floors and walls are instanced.
- The GM's avatar, chair runes and colours come from the profile's `presentation.figure` data.
- XR: `XrSessionController` requests `immersive-vr` with `local-floor`, optional `bounded-floor`
  and `hand-tracking`. Entering VR seats the player at the foot of the table facing the GM.

World packs (ADR 0034, _implemented_ for the slice, task #95). A host with a private content root
serves `worlds/<location>/pack/` (manifest `world.json`, schema in `packages/content`, plus GLB
files) at `/world/<location>/`. When connected to a server, the client loads the pack for the
focused location in its view; `WorldPresentation` (`packages/rendering/src/world`) replaces the
procedural tavern with the pack's hall, hangs the board under the table's octagonal portal
(stencil masked), draws the pack's scene for the region your character is in, reveals region
nodes as the projected map grows and swings doors from projected object state. Without a pack
the procedural scene is unchanged. Also implemented (ADR 0034 §6): the walk-in to your seat, the
GM's portal introduction (`gm-speech` message, mock-built, outside the event log) and walk
mode. The desktop controls below extend this slice.

### Desktop views and travel

The session projects one board per distinct controlled location in `PlayerView.locations`
(ADR 0036). Choosing a controlled character changes client focus. The camera, local targets
and pack selection follow that character. The session still validates control, occupancy,
known floor, gates and travel for every command. A player who stays behind receives only
their own projection. The pack server checks access to the requested board separately.

Outside combat the first-person camera predicts a short walk on the projected map.
`StepCharacter` includes the location and expected starting position. The session checks
the path and commits the fixed-point endpoint. On rejection the camera eases back to the
confirmed point. The miniature and eye use the same map frame and position at 120 units
per foot. Positions can include an optional heading. Combat uses grid moves. Looking around
and switching views are local controls.

Ordinary rooms share a map. A step, a tabletop move or Travel can use a known connector
to another map. The session validates the approach, gate, landing and followers, then
commits the crossing together. A blocked landing leaves the party in place. Coordinates
belong to a location so the surface and cellar can overlap. Restoration uses the old
region and location when converting a save made before the split (ADR 0036).

### Dice in play

The desktop client can show a committed roll on the tabletop glass or on clear, known
floor in first person (ADRs 0025 and 0026). The renderer has no authority over the result.
Switching views before committing preserves the prompt. Switching during a throw or
losing the landing surface ends the animation. The log retains one result across
reconnection. The development dice lab remains separate from play.

## Phase 3: adjudication and durability

Decisions: ADR 0016, 0017 and 0020. The session side below is **implemented** (phase 3 step 1)
and exercised by scenario tests with a scripted GM. The server journal and recovery are
**implemented** (phase 3 step 2, `apps/server`, ADR 0017 implementation notes). The GM
orchestrator with the mock provider, the spend ledger and the client UI for intents, rolls and
narration are **implemented** (step 3; see `docs/AI_GM_SPEC.md`); local play runs them in the
browser. The Claude provider, the durable spend ledger and the client's WebSocket transport are
**implemented** (step 4, ADR 0021); paid calls wait for the owner's authorization.

- **GM attention and the shared action queue.** While one player's creative action is with the GM,
  player movement and travel are refused immediately through presentation (ADR 0016).
  Other declared intentions can wait, be cancelled and be revalidated when their turn comes.
  Looking around, the personal board view, perspectives, sheets, inventory browsing, preparing
  actions and chat stay available. Reactions, assistance, cooperation and GM-requested
  participation go through explicit windows. This is a gameplay rule held in session state, not a
  lock: the server, rendering and networking stay responsive.
- **The player rolls.** Committing a check and rolling it are separate stages. The player rolls
  virtually with Roll or a physical animation, or enters real dice by hand
  (ADR 0019); both feed one rules function. A timeout or disconnect rolls virtually; a check cannot
  be escaped and a roll cannot be repeated.
- **Presentation.** After the outcome is committed, the GM's narration streams while attention is
  still held, so the next queued action waits for it. Pacing, host skip and timeouts end it; no
  client has to acknowledge it.
- **Stale-answer safeguard.** Entities carry revisions and regions carry presence revisions. Each
  AI attempt records the revisions it read; GM commands are checked against them and against
  declared preconditions at commit time.
- **Timeouts, cancellation, disconnects.** Every waiting state has a deadline enforced by a system
  issuer, so attention always comes back. A roll is never lost: each committed check carries a
  default outcome.
- **Server durability** (_implemented_, `apps/server`; the session provides committed batches,
  `prepare`/`commit`, `replay` and `checkInvariants`). Each durable change (events, ledger change, or a ledger change alone) is
  appended to a journal at its own journal position and flushed before anything is acknowledged; recovery is snapshot plus journal replay through the
  reducers, followed by `checkInvariants`.
- **Ownership and knowledge** (_implemented_, ADR 0023 and ADR 0024 R4a). Content is the
  enduring definition; who holds what is session state (objects' `carriedBy`, `keys`), changed only
  by `custody`; what someone saw or was told is knowledge (`KnowledgeRecord`: discoveries, facts,
  `told` topics, witnessed `handovers`). GM and narration contexts read possessions from state,
  never from descriptions (`packages/session/src/possessions.ts`).
- **AI spend** (_implemented_, ADR 0021). A durable reservation precedes every billable request; a reservation with no
  recorded response after a crash is an unknown outcome, counted in full and not resent by default.

## Planned, not built

The full rules engine, full combat (a minimal fight exists, ADR 0035), voice, VR UI panels,
VR board manipulation and the content secrecy split at build time remain future work.
The character gallery (`characters.html`) is a development tool.
See `docs/ROADMAP.md`.

Adventure modules (ADR 0024, accepted). Implemented (R2): declared state, closed conditions,
several objectives and endings, in `packages/content` (schema and `conditions.ts`) and
`packages/session/src/adventure-state.ts` (evaluation, recorded once after every accepted
command). Implemented (R3): authored interactions, in `packages/session/src/interactions.ts`
(availability, the authored check and outcomes the session substitutes when the GM cites one by
`interactionId` through `handlers/gm-stage.ts`), local recognition in
`packages/gm/src/local-rulings.ts`, tool checks, and concealed features and containers in
`packages/session/src/knowledge.ts`. Implemented (R5): disguised creatures, in
`packages/session/src/disguise.ts` (who is fooled is knowledge of the `revealedBy` secret).
Implemented (R6): escort, in `packages/session/src/escort.ts` (willingness, lapses, following
after the leader by legal steps). Implemented (R7): the module layout and loader
(`packages/content/src/module.ts`), handouts projected from knowledge, and the server's private
content root (`tools/content-files.ts`: `--content-private`, or `content-private/`), which no
client bundles; the client takes adventure titles from `server-info` and miniatures from creature
views, and `pnpm check:bundle` guards the build. Since 2026-12-17 that root is the tracked folder
`content-private/` of this repository (ADR 0024 §6, amendment), with its own walkthrough tests
(`pnpm test:content`).
Authoring standard: `docs/ADVENTURE_AUTHORING.md`.
