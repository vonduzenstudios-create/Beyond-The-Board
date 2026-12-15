# Architecture review and implementation plan

**Status: Approved 2026-12-15, with the owner amendments in section 0.** Where section 0 and the
body differ, section 0 wins. Reviews: `PROJECT_VISION.md` (repo root).

This document reviews the vision, challenges it where I think it is wrong or risky, and proposes
the architecture and phased plan to build against. Section 9 lists the questions only the owner
can answer. Once approved, the decisions in section 2 become ADRs under `docs/decisions/`.

---

## 0. Owner approval and amendments (2026-12-15)

Approved with these answers and adjustments. Each is reflected in `docs/decisions/`.

- **Q1 Backend.** Approved: real AI GM play always uses a backend. Local dev, tests, offline
  mechanical play and the mock GM need no backend and no paid credentials.
- **Q2 Naming.** "Game Master (GM)" in code, docs, schemas and UI, with display terms centralized
  (`packages/core/src/terminology.ts`).
- **Q3 Phase 3 AI slice.** Strongly approved, and extended into a Haiku versus Sonnet comparison on
  identical scenarios: latency, time to first streamed narration, total resolution time, input and
  output tokens, cache effectiveness, cost per creative action, cost per hour, ruling accuracy,
  personality consistency, creativity, and whether the five GMs differ meaningfully. Scenarios must
  include unusual requests, social interaction, unexpected solutions, failed checks, exceptional
  rolls and persistent consequences.
- **Q4 Backgrounds.** SRD 5.2.1 backgrounds; original backstories for every prebuilt character.
- **Q5 UI.** Preact approved for desktop DOM; shared view-models for desktop and VR.
- **Q6 Audience.** Quest 3 and 3S; private testing with friends first. Basic protections before
  paid AI is exposed remotely; no complex account system early.
- **Q7 Budget.** USD 50/month configurable ceiling. Mock by default; no paid calls until the owner
  provides credentials and authorization. Limits: monthly, daily, per session, per request, request
  frequency, concurrency, threshold warnings. TTS/STT costs tracked separately. Tests never spend.
- **Q8 Hosting.** None chosen. Portable Node backend, no vendor-specific dependencies.

Adjustments that supersede parts of the body:

- **Adjudication (supersedes 6.5 step 3–5 and X3).** Commit before the roll: DC, check type,
  modifiers, advantage state, success and failure conditions, _permitted consequence categories and
  mechanical bounds_, and optional exceptional outcomes. After the roll the GM interprets the
  confirmed result creatively within those bounds rather than choosing between two pre-written
  branches. It can never change the DC, invalidate a success, touch dice, or exceed the bounds.
  Degrees of success only via labelled settings or rulings; no automatic natural 20/1 on ability
  checks.
- **Positions (supersedes D3 and 6.4 session bullet).** Fixed-point integers at 120 units per foot
  (a tenth of an inch). Grid occupancy is derived from position and size. Nothing is coupled to
  5-foot increments.
- **Dice (refines 6.8).** No visible relabelling of faces. Match the result by choosing the die's
  initial orientation (a valid rotation) before release, benchmark pre-simulation on Quest, spread
  it across frames if needed, and fall back gracefully if a die fails to settle.
- **Secrets (supersedes 6.5 "keyword check").** Separate adjudication context from narration
  context. Narration receives only confirmed outcomes, authorized discoveries and recipient-specific
  knowledge. Keyword checks are at most a backstop.
- **Early multiplayer check.** A two-simulated-client integration test against one session lands in
  the first milestone.
- **Maintainability.** Packages exist only where they are real boundaries; no placeholder packages.

---

## 1. Summary of what I recommend changing

The vision is unusually strong on authority boundaries (engine owns state, AI proposes, renderer
observes). Most of it should stand. The changes I recommend, in order of impact:

1. **Prove the AI GM early, not in phase 7.** The product's whole bet is that an AI GM with
   validated rulings is fun and affordable. That can be tested in a text-only slice right after
   the first milestone, before months of 3D, dice and rules work. (Section 7.)
2. **Make production server-authoritative even for solo play.** The GM needs a backend for API
   keys anyway, and hidden rooms and secrets cannot be protected if the authoritative session and
   adventure data live in the browser. The browser-local session stays, but only for development,
   tests and the mock GM. (Decision D1.)
3. **Treat the AI GM as just another command issuer.** It submits a small, closed set of
   validated commands, exactly like a player with different permissions. The session stays
   synchronous and pure; all AI orchestration lives outside it. (Section 6.5.)
4. **Commit both outcome branches before the roll.** When the GM calls for a check, it commits
   DC, roll type and the consequence set for success and for failure. After the roll the engine
   applies the committed branch and the AI only narrates. This closes the "AI reinterprets the
   result" gap in the vision's step 10. (Section 6.5.)
5. **Keep Rapier out of the authoritative simulation.** Nothing mechanical in this game needs
   rigid-body physics. Rapier drives cosmetic dice and maybe first-person collision, on the
   client only. Rename `packages/simulation` to `packages/session` to avoid the confusion.
6. **Use integer grid positions in the session.** Cells and feet as integers; meters and floats
   exist only in presentation. This makes determinism, validation and the tabletop/first-person
   shared world straightforward. (Decision D3.)
7. **Split content into public and secret at the data level.** Secret content (NPC motives,
   hidden rooms, trap locations) is server-only and is never bundled into the client. Map
   geometry for undiscovered areas is sent only when revealed. (Decision D5.)
8. **Do not couple game state to Colyseus Schema.** If Colyseus is used, use it for rooms,
   matchmaking and reconnection with our own message protocol. Our state stays plain data that
   the headless engine owns. (Decision D8.)
9. **Use "GM" in code, not "Dungeon Master".** "Dungeon Master" is a Wizards of the Coast
   trademark and the SRD 5.2.1 itself deliberately says "Game Master". User-facing naming is a
   legal question for you; code identifiers should not bake the term in. (Decision D12, Q2.)
10. **Scope the rules work honestly.** Ten level-5 characters across ten classes, with six
    spellcasters, is the single largest chunk of work in the vision. Build a data-driven effect
    system first and ship four classes before the other six. (Section 3, item R1.)

---

## 2. Decisions that are expensive to reverse

These should be settled before code is written. Each will become an ADR.

| #   | Decision                             | Recommendation                                                                                                                                                                         | Why it is costly to change later                                                                        |
| --- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| D1  | Where the authoritative session runs | Server in production, always. Browser-local only for dev, tests and offline mock play.                                                                                                 | Secrets, AI keys, anti-cheat and save ownership all depend on it.                                       |
| D2  | State model                          | Plain-data state + commands → events → pure reducers. Snapshots for saves and checkpoints; event log for history, replay and replication. Not full event sourcing.                     | Every system writes through it. Full event sourcing would make every schema migration a replay problem. |
| D3  | Position representation              | Integer cells (5 ft) and integer feet in the session; elevation as integer feet; facing as 8-way enum. Floats only in rendering.                                                       | Movement, LOS, cover, AoE, pathfinding and both perspectives depend on it.                              |
| D4  | Map model                            | Square grid with walls and doors on cell _edges_, terrain on cells, per-location maps, multi-level by location.                                                                        | LOS, cover, movement, rendering and content authoring all depend on it.                                 |
| D5  | Content secrecy                      | Each content record splits public and secret fields; the build ships only public data to the client; secret data loads on the server. Undiscovered map regions are streamed on reveal. | Retrofitting secrecy after content is authored means re-authoring it.                                   |
| D6  | Visibility                           | Every event carries an audience. Clients receive per-player projections, never raw state. Player knowledge is the union of their characters' knowledge plus party knowledge.           | Leaks are designed out, not patched out.                                                                |
| D7  | Schema source of truth               | Zod for content, saves, protocol messages and AI tool schemas (tool JSON Schemas generated from Zod). Every schema versioned, with migrators.                                          | One validation library threaded through everything.                                                     |
| D8  | Networking coupling                  | Transport-agnostic protocol package. Colyseus (currently 0.18) evaluated in the multiplayer phase for rooms and reconnect only, not Schema state sync.                                 | Colyseus Schema classes would leak into the headless core and violate the no-framework rule.            |
| D9  | AI authority                         | AI acts only through a closed vocabulary of GM commands, each validated, bounded by campaign settings, and recorded with reason, profile, scope and duration.                          | The safety, fairness and replay guarantees rest on it.                                                  |
| D10 | Rules modelling                      | Data-driven effect system (damage, heal, save, condition, area, duration, concentration, resource) for spells and features, with named code hooks for the exceptions.                  | Hundreds of spells and features get authored against it.                                                |
| D11 | Rendering                            | three.js `WebGLRenderer` on WebGL2. Shared palette-texture material for low-poly art. Keep rendering isolated so WebGPU can be evaluated later.                                        | The art pipeline and draw-call budget follow from the material strategy.                                |
| D12 | Naming                               | `gm` / `GameMaster` in code. The user-facing title is a content string.                                                                                                                | Identifiers spread through every package, schema and save file.                                         |
| D13 | Repo tooling                         | pnpm workspaces, TypeScript project references, strict mode, ESLint with import-boundary rules, per-package `lib` settings that exclude DOM from headless packages.                    | Restructuring a monorepo later is painful; boundaries are cheap only at the start.                      |
| D14 | UI technology                        | DOM UI on desktop with a small reactive library (Preact proposed), world-space panels in VR, sharing view-models.                                                                      | Thirteen-plus panels in vanilla DOM becomes the monolith the vision warns against.                      |

---

## 3. Challenges to the proposed architecture

**C1. The roadmap tests the riskiest idea last.** Phases 2–6 build rendering, miniatures, dice,
rules and combat before the AI GM appears in phase 7. If AI adjudication turns out to be slow,
expensive, inconsistent or simply not fun, that is learned after most of the budget is spent. A
text-only GM slice needs only a minimal rules subset and no 3D. I recommend doing it as phase 3.

**C2. "Local session now, server later" undersells the server.** The vision implements a local
session first and multiplayer last. But the AI GM needs a backend from day one of AI work, and
secrets cannot be hidden from a browser that holds them. So the server exists from the AI slice
onward, and solo play goes through it. The upside: by the multiplayer phase, the client already
talks to a real server through the real protocol, and multiplayer becomes rooms, reconnect and
presence rather than a re-architecture.

**C3. `packages/simulation` conflates two things.** It reads as both "authoritative game session"
and "physics". The authoritative session has no rigid-body physics at all: movement is grid-based
and dice results come from the RNG. Rapier belongs to the client presentation layer. I propose
`packages/session` for the authoritative engine and keeping Rapier inside rendering (dice) only.

**C4. The proposed package list is mostly right, but some packages should not exist yet.**
`audio` has no work until the voice phase; creating it now is the empty abstraction the vision
forbids. I'd create packages when the first real code needs them, and split `ai` into a
provider-free orchestration package (`gm`) whose Anthropic adapter is only importable by the server.

**C5. `protocol` should sit _below_ `session`, not beside it.** If commands, client-visible events
and player views are defined in `protocol`, then the client depends only on `protocol` and can
never import session internals or secret types. The session implements the protocol. This makes
"don't leak hidden state" a compile-time property.

**C6. Personality numbers should never reach the engine.** The vision already says they are not
success percentages. I'd go further: the engine reads only effective _campaign settings_
(leniency, difficulty, lethality, transparency). A GM profile supplies default settings and prompt
material. That also resolves the overlap between "rules strictness" on the profile and "rules
leniency" in campaign settings (section 4, item X1).

**C7. Two UIs are unavoidable; plan for it.** WebXR immersive sessions cannot show DOM overlays,
so every panel needed in VR has to exist as a world-space panel too. Sharing view-models
(state + actions) between a DOM presenter and a world-space presenter keeps the logic single, and
VR should get a prioritized subset first (dice, actions, conversation, initiative) rather than
all thirteen panels.

**C8. Pure event sourcing is not worth it here.** Rebuilding state from the full event log on
every load means every event schema change needs a replay-safe migration forever. Snapshots plus
an event log gives replay for tests and debugging, history for the UI, and simple saves.

---

## 4. Contradictions and ambiguities in the vision, with proposed resolutions

**X1. Profile "rules strictness" versus campaign "rules leniency".** Both describe the same thing.
Resolution: the profile's numbers seed the default campaign settings and shape the prompt; the
effective campaign setting is what the validator enforces. A host override wins.

**X2. Difficulty, lethality and leniency modes are not SRD.** "Story / Normal / Hard / Brutal" and
"Forgiving / Hardcore" have no SRD definition. Per the vision's own labelling rule, each must be
defined explicitly as a _campaign-specific mechanic_ with documented effects (e.g. encounter
budget multiplier, whether instant death applies) and listed in `RULES_COVERAGE.md`.

**X3. "AI interprets the result" after the roll versus "never change a committed DC".** Committing
only the DC still lets the AI decide after seeing the roll what success _means_. Resolution: commit
both consequence branches before the roll (section 6.5). The post-roll AI call narrates the
committed outcome; it may add narrative flavor but no new mechanical effects.

**X4. Free exploration in first person versus server-owned positions.** Resolution: the
authoritative position is a cell. First-person walking is local presentation constrained to
walkable, revealed cells; crossing into a new cell submits `MoveCharacter`, which the server
validates. Rejected moves snap back. In encounters, first-person movement uses the same path
preview as the tabletop and cannot exceed remaining movement.

**X5. "Board manipulation must not reveal hidden rooms" versus a client that renders the map.**
Moving the camera can always reveal whatever geometry the client has. Resolution: the client is
never sent unrevealed geometry (D5). Fog of war is then presentation, not security.

**X6. Per-player visibility versus one player controlling several characters.** Resolution:
knowledge belongs to characters; a player sees the union of their characters' knowledge plus
party-shared knowledge. Private information is addressed to characters, delivered to whoever
controls them.

**X7. Independent board transforms versus shared presence.** If each player rotates and scales the
board independently, another player's pointing hand points at the wrong miniature. Resolution:
send pointing and highlights in board-local coordinates so each client renders them on its own
board transform; accept that remote hand positions near the board will not line up exactly.

**X8. "Physically thrown dice" versus "authoritative result" versus "real physics".** Resolution in
section 6.8: the server generates the result when the throw is submitted; the client simulates the
whole trajectory instantly from the throw gesture, finds the face that lands up, and pre-rotates the
die's face mapping so the authoritative value lands up. Spectators replay the recorded trajectory.

**X9. Ten characters with "original backgrounds" versus the SRD.** As far as I can find, SRD 5.2.1
includes only four backgrounds (Acolyte, Criminal, Sage, Soldier) and one subclass per class. The
ten characters either use those, or original backgrounds are authored and labelled as homebrew.
To confirm against the official SRD text before character work starts.

**X10. "Dungeon Master" naming.** "Dungeon Master" is a Wizards of the Coast trademark; the
CC-BY-4.0 license on the SRD does not license trademarks, and SRD 5.2 uses "Game Master". A
commercial product built around "selectable Dungeon Masters" should get a legal opinion. Code
will use `gm` either way so the displayed term can change without a refactor.

**X11. Store packaging is phase 12, but it constrains boot flow now.** Meta's store guidance
expects immersive PWAs to enter VR directly on launch with no 2D landing page, and startup time is
a store check. That conflicts with a 2D GM selection screen and with loading assets before the
session starts. Resolution: design the boot so GM selection exists in VR too, and do a packaging
smoke test early (phase 4), not at the end.

---

## 5. Missing systems

1. **Conversation floor control.** With up to six players talking to one GM, someone has to decide
   which declarations the GM handles, in what order, and which ones to batch into one AI request.
   Proposed: a per-scene declaration queue with a short batching window; one adjudication in flight
   per scene; encounters follow initiative.
2. **Scene and location model.** The vision has a tavern, a town and a dungeon but no notion of
   which map is on the table, how a party splits across maps, or how scenes change. Needed before
   the GM can retrieve "relevant world state".
3. **Content pipeline.** A validator CLI that checks all content against schemas and cross-references
   (every referenced id exists) in CI, plus the public/secret build split.
4. **Save migrations.** Versioned schemas need a migrator chain and test fixtures of old saves.
5. **AI evaluation harness.** LLM behavior cannot be unit tested alone. Needed: a scenario suite run
   against the mock (every CI run) and against real models (on demand, cost-capped) that checks
   invariants: valid tool calls, DCs from the allowed table, no secret leakage, consequences within
   bounds, persona distinctness. Record real responses as fixtures so regressions replay offline.
6. **Access control for the AI backend.** Any deployed server that calls a paid API needs at least
   invite codes or accounts, per-session and per-player spending caps, and rate limits. Without it,
   a public demo link is an open tab on your API bill.
7. **Development HTTPS and headset access.** WebXR requires a secure context. Document
   `adb reverse` (localhost on the Quest) and a LAN HTTPS option from the start.
8. **Asset pipeline.** glTF optimization (gltf-transform with meshopt), KTX2/Basis texture
   compression, an asset manifest, and license metadata checked in CI against `ASSET_LICENSES.md`.
9. **Observability for playtests.** The event log plus AI request log makes a full session
   replayable. Add an export for bug reports.
10. **Generated-content safety.** AI output reaches players by voice and text. Store policy and
    content ratings will need a stance on moderating it. Flagging now, not designing now.

---

## 6. Recommended architecture

### 6.1 Runtime topology

```
                    production / multiplayer / any AI play
 ┌──────────────┐   protocol msgs    ┌──────────────────────────────────────┐
 │ apps/client  │ ◄────────────────► │ apps/server                          │
 │ (browser/VR) │   (WebSocket)      │  SessionHost ── session (authority)  │
 │ rendering    │                    │       ▲                              │
 │ input, ui    │                    │       │ GM commands (validated)      │
 │ dice physics │                    │  GM orchestrator ── provider (keys)  │
 └──────────────┘                    └──────────────────────────────────────┘

        development / tests / offline mock play
 ┌──────────────────────────────────────────────┐
 │ apps/client ── LocalTransport ── session     │  same protocol, encoded and
 │                               └─ mock GM     │  validated on every message
 └──────────────────────────────────────────────┘
```

The local transport encodes and validates every message exactly like the network one, so
serialization and leakage bugs show up in single-player development, not in phase 12.

### 6.2 Packages and dependency direction

```
apps/
  client/      Vite app: composition root, transports, wiring of rendering/input/ui
  server/      (from phase 3) Node: session host, GM orchestration, provider adapters, keys
packages/
  core/        ids, Result, seeded RNG, units and grid math, schema/version helpers
  rules/       SRD mechanics as pure functions and types; no content, no I/O
  content/     Zod schemas, loaders and cross-reference validation for content/
  protocol/    wire contract: commands, client events, player views, envelopes, versions
  session/     authoritative state, command handlers, reducers, visibility projection,
               encounters, interaction system, programmed enemy tactics
  gm/          (phase 3) context retrieval, prompt assembly, GM tool schemas, provider
               interface, mock provider, routing, cost tracking
  rendering/   three.js: tavern, table, board, miniatures, GM avatar, dice, perf stats
  input/       desktop and XR adapters producing semantic intents
  ui/          DOM UI (Preact) and shared view-models; VR world-space panels
content/       game-masters/ characters/ adventures/ monsters/ items/ spells/ environments/
assets/        source assets → processed by tools/ into the client's public folder
tools/         content validator, asset pipeline, scenario runner
docs/
```

Allowed imports (anything not listed is forbidden and enforced by lint):

| Package     | May import                                                                                          |
| ----------- | --------------------------------------------------------------------------------------------------- |
| core        | zod                                                                                                 |
| rules       | core                                                                                                |
| content     | core, rules                                                                                         |
| protocol    | core, rules (types)                                                                                 |
| session     | core, rules, content, protocol                                                                      |
| gm          | core, rules, content, protocol, session (read-only query API)                                       |
| rendering   | core, protocol, three, rapier                                                                       |
| input       | core, three                                                                                         |
| ui          | core, protocol, preact                                                                              |
| apps/client | core, protocol, rendering, input, ui; session and mock GM only through the dev-only local transport |
| apps/server | core, content, protocol, session, gm, provider SDKs                                                 |

`core`, `rules`, `content`, `protocol` and `session` compile with `lib: ["ES2023"]` and no DOM or
Node types, so a stray `window` or `fs` fails type checking rather than code review.

### 6.3 Session model

- **Commands** carry a client-generated id (idempotency), issuer (player id or `gm` or `host`),
  type and payload. Handlers validate against state and rules and return events or a typed
  rejection. Duplicate command ids return the original result.
- **Events** carry sequence number, type, payload, cause (command id), game time and **audience**
  (everyone, party, specific characters, server-only).
- **Reducers** are pure `(state, event) → state`. The same reducers run on the server and,
  for the subset each client is allowed to see, inside client view stores.
- **Projection** `projectFor(player)` builds a player view; `eventsFor(player, sinceSeq)` filters
  and redacts events. A property test asserts no server-only field ever appears in any projection.
- **Randomness** comes from a seeded PRNG (e.g. PCG32) whose state is part of the server snapshot
  and is never projected to a client. Tests inject a scripted RNG.
- **Time model.** Exploration mode processes commands in arrival order with the declaration queue
  for GM-adjudicated actions; encounter mode enforces initiative and action economy. Game time
  (rounds, minutes) is separate from wall time.
- **Saves and checkpoints** are versioned snapshots plus the event log tail. AI responses are
  recorded as events, so a replay never calls the AI.

### 6.4 Coordinates and scale

- Session: integer cells (1 cell = 5 ft), integer feet for distances and elevation.
- Full scale world space: meters, `1 ft = 0.3048 m`, `1 cell = 1.524 m`, +Y up.
- Tabletop: the same world root node, scaled by a presentation factor (default 1:60, so a 5 ft
  square is one inch, about 25.4 mm, like real miniatures) and placed on the table by a per-player
  board transform. A 30 × 20 square dungeon is roughly 0.76 m × 0.51 m on the table at that scale.
- One scene graph for the adventure world; tabletop and first person differ only by the root
  transform and which surroundings are loaded (tavern versus nothing). They are never rendered
  at the same time.

### 6.5 AI GM pipeline

The session stays synchronous and pure. The GM orchestrator lives outside it, watches for
adjudication requests, and answers with GM commands.

1. A player declares intent (text, speech or a button). The session records a
   `DeclarationReceived` event and queues it for adjudication if no engine rule handles it directly.
   Routine actions (move, open an unlocked door, equip, attack) never reach the AI.
2. The orchestrator builds a context packet by deterministic retrieval: the actor's sheet summary,
   entities and properties in the scene, relevant NPC memory, active objectives, only the secrets
   tied to entities in the scene, relevant rule snippets, the active GM profile and campaign
   settings. No vector database for the demo; keyed retrieval is enough for an adventure this size.
3. **Adjudication call** (structured, non-streamed, routed to the cheaper model by default). The model
   must answer with exactly one tool: `resolve_without_roll`, `decline`, `request_check`,
   `route_to_mechanic` (e.g. "that's an attack"), or `ask_clarification`. `request_check` includes
   ability/skill, DC (from the SRD DC table), advantage state, who rolls, visibility, and the
   consequence set for success **and** for failure.
4. The session validates and commits it as `CheckCommitted`. Consequences must come from the closed
   vocabulary (attitude change, faction change, recruit companion, rename entity, relationship,
   temporary situational effect, distraction, quest path, promise/obligation, narrative event,
   reveal, environmental change), reference real entities, and stay within bounds set by the
   campaign's leniency. Each carries reason, originating profile, scope and duration.
5. The player throws; the session generates the roll, computes the result and applies the committed
   branch. The AI cannot change anything at this point.
6. **Narration call** (streamed, can route to the stronger model): narrate the confirmed outcome in
   the profile's voice. Text streams to subtitles and, later, sentence by sentence to TTS.
7. Memory writes (NPC remembers, promise recorded) are GM commands validated like any other.

Other boundaries:

- Player text is wrapped and labelled as untrusted data in prompts. Its worst case is a ruling that
  is still within validated bounds.
- Prompt order for caching: static engine instructions and tool schemas, then the GM profile, then
  the adventure briefing, then dynamic context. Switching GM invalidates only the later parts.
- Secret leakage through narration cannot be fully prevented, only reduced: send only scene-relevant
  secrets and run a cheap check for secret-tagged terms before discovery. This is a known residual risk.
- Model ids, routing, timeouts, retries and spending caps live in server configuration.
- Mock provider: scripted responses keyed by intent plus replay of recorded real responses.

### 6.6 Content

- JSON (or JSON5) files under `content/`, validated by Zod schemas in `packages/content`, every
  file carrying a schema version.
- Records have stable ids; cross-references are checked by the validator in CI.
- Public versus secret fields are explicit in the schema. The client build includes public data
  only; the server loads both.
- GM profiles are pure data: identity, presentation ids, default campaign settings, prompt
  fragments, example dialogue and prewritten example rulings for the selection screen.
- Each rules record (spell, monster, item) carries a provenance tag (SRD 5.2.1 with section
  reference, homebrew, campaign) to satisfy the vision's labelling rule.

### 6.7 Rendering and performance

- three.js `WebGLRenderer` on WebGL2 with XR enabled. WebGPU on Quest WebXR is not mature enough
  to bet on; keep it as a later evaluation.
- Low-poly art with one shared palette texture across most models, so most of the scene uses one
  material. Repeated dungeon pieces use `InstancedMesh` or `BatchedMesh`; static tavern geometry is
  merged. Baked vertex colors or lightmaps; no dynamic shadows beyond blob shadows under miniatures.
- Fixed foveation and framebuffer scale exposed as settings; evaluate Quest multiview
  (`OCULUS_multiview`) support in three.js during the WebXR phase.
- Bundle the WebXR input profile assets locally rather than fetching them from a CDN, for
  offline PWA use and store startup time.
- The performance overlay reads `renderer.info` and frame timing from day one, so every later phase
  has a baseline to compare against. Desktop uses a DOM overlay; VR a small canvas-texture panel.

### 6.8 Dice

1. The session commits the roll request (check, DC, branches) before the throw.
2. The client captures the throw gesture (VR release velocity, desktop drag) and submits
   `SubmitRollGesture`. Throw strength has no mechanical effect.
3. The server generates the result with its RNG and returns it (one round trip, hidden behind the
   release animation).
4. The client runs the whole Rapier simulation for that throw instantly, finds the face that lands
   up, re-maps the die's face labels so the authoritative value is the one that lands up, then plays
   it back. Nothing is rerolled.
5. Spectators receive the recorded trajectory (a few hundred transforms) and play it back, so no
   cross-client physics determinism is needed.
6. A timeout auto-throws so a player cannot avoid a committed roll by never throwing.

### 6.9 Input and UI

- `input` turns mouse, keyboard, touch and XR controller or hand input into semantic intents (select,
  hover, grab, drag, release with velocity, open menu, teleport). Nothing downstream knows the device.
- UI view-models (state plus actions, no rendering) are shared; DOM presenters on desktop,
  world-space presenters in VR.

### 6.10 Networking

- `protocol` defines versioned, Zod-validated messages: command envelopes, acknowledgements and
  rejections, event batches, view snapshots, presence.
- `LocalTransport` (in process) and `WebSocketTransport` implement the same interface.
- In the multiplayer phase, evaluate Colyseus 0.18 for rooms, matchmaking and reconnection using
  plain messages; compare against a thin `ws` server. Cosmetic presence (heads, hands, pointing)
  goes on an unreliable, rate-limited channel that the session never sees.

---

## 7. Revised roadmap

Each phase ends with type checking, lint, tests and build passing, an architecture check, and docs
updated. Performance baselines are recorded from phase 2 onward rather than in a late polish phase.

| Phase            | Scope                                                                                                                                                                                                                                                    | Acceptance criteria (summary)                                                                                                                                           |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1                | Foundation: monorepo, tooling, CI, docs, core, protocol, session skeleton, content schemas, five GM profiles as data                                                                                                                                     | All checks green in CI; boundary lint rejects a forbidden import; session tests run headless in Node; all five profiles validate                                        |
| 2                | First playable tabletop (the vision's milestone, details in section 8)                                                                                                                                                                                   | Desktop flow works end to end; Enter VR works in an emulator; perf overlay shows baseline                                                                               |
| **3 (moved up)** | **Text-only AI GM slice**: `apps/server`, `gm` package, mock and Anthropic providers, declaration → adjudication → committed check → roll (plain, non-3D) → narration, three consequence types, cost tracking, fixture recording, client talks to server | 20 scripted scenarios × 5 GMs produce only valid rulings; no secret leaks in tests; measured median latency and cost per creative action; owner playtest verdict on fun |
| 4                | Miniatures, movement, first-person switching, early Quest PWA packaging smoke test                                                                                                                                                                       | Same position in both perspectives; FP cannot bypass movement or visibility; packaged build launches on a headset                                                       |
| 5                | Physical dice                                                                                                                                                                                                                                            | Visible face always equals the authoritative result across 10,000 simulated throws; spectators see the same roll                                                        |
| 6                | Rules engine core and effect system; four characters (Fighter, Rogue, Cleric, Wizard)                                                                                                                                                                    | `RULES_COVERAGE.md` lists every implemented rule with its tests; characters validate against the rules                                                                  |
| 7                | Encounters, initiative, tactical enemy AI, interaction system; remaining six characters                                                                                                                                                                  | A full scripted encounter runs headless and deterministically from a seed                                                                                               |
| 8                | Full GM: all consequence types, memory tiers, companions, personality tuning, selection screen previews                                                                                                                                                  | Behavioral scenario suite distinguishes the five GMs; spending caps enforced                                                                                            |
| 9                | Voice: STT and TTS provider interfaces, streamed narration, distinct voices                                                                                                                                                                              | Time from end of narration text to first audio measured and within target                                                                                               |
| 10               | The Hollow Bell (writing starts earlier, in parallel, as content)                                                                                                                                                                                        | Complete playthrough with each GM; multiple resolutions reachable                                                                                                       |
| 11               | Visual polish, audio, accessibility, optimization                                                                                                                                                                                                        | Measured headset frame rate at target in every scene                                                                                                                    |
| 12               | Multiplayer: rooms, invitations, reconnect, presence, host controls, voice chat                                                                                                                                                                          | Desktop and Quest players complete a session together; reconnect restores state                                                                                         |
| 13               | Store packaging and distribution                                                                                                                                                                                                                         | Store checks pass in a test submission                                                                                                                                  |

---

## 8. First milestone plan (phases 1 and 2)

Scope is the vision's section 23 list, with these specifics:

- **Session** in `packages/session` with commands `SelectGameMaster`, `ChangeCampaignSettings`,
  `MoveCharacter`; events `GameMasterSelected`, `CampaignSettingsChanged`, `CharacterMoved`.
  Movement validated against walls, occupancy and walkable cells with grid pathfinding. Save/load
  round trip and seeded RNG in place even though dice come later.
- **LocalTransport** that encodes and validates every message.
- **Content:** five GM profiles (data only, prewritten sample lines and an example ruling each), one
  test dungeon map with 4–6 rooms, one player miniature and one enemy miniature.
- **Rendering:** procedural tavern, table, enchanted chair, placeholder GM avatar whose color and
  silhouette come from the profile, board with floors and walls, miniatures on round bases,
  contextual grid shown while a miniature is selected, movement preview path.
- **Desktop controls:** orbit camera around the table; board rotate, zoom and reposition as a
  per-player transform; click to select, click to move.
- **WebXR:** Enter VR button when supported, renders the scene, detects controllers and logs their
  profiles. Verified with an emulator only; headset steps documented in `TESTING.md` and marked
  unverified until someone runs them.
- **GM selection screen** (DOM) with the indicators and sample dialogue from the profile data.
- **Perf overlay:** FPS, frame time, draw calls, triangles, geometries, textures.
- **Docs:** all twelve required documents created, each honest about planned versus implemented.
  ADRs D1–D14.
- **Tests:** session handlers and reducers, pathfinding, unit conversions, content validation,
  projection no-leak test, save/load round trip, idempotent command handling.

Out of scope for this milestone: server, AI calls, dice, rules beyond movement, audio, first person.

Definition of done: `pnpm install`, `pnpm dev` starts and the desktop flow works; `pnpm typecheck`,
`pnpm lint`, `pnpm test` and `pnpm build` pass locally and in GitHub Actions; the report the vision
asks for in section 23 is written into `docs/ROADMAP.md`.

---

## 9. Questions for the owner

1. **Solo play needs the backend.** Do you accept that real (non-mock) play always connects to a
   server, even for one player?
2. **"Dungeon Master" naming.** Keep it in the UI pending legal advice, or switch the user-facing term
   now (for example "Game Master" or "Storyteller")? Code uses `gm` regardless.
3. **Moving the AI GM slice to phase 3.** Agree?
4. **Character backgrounds.** Use only SRD backgrounds, or author original ones labelled as homebrew?
5. **Preact for the DOM UI.** Acceptable, or do you prefer another small library or none?
6. **Hardware and audience.** Do you have a Quest 3 or 3S for testing? Who plays the demo: you and
   friends, invited testers, or the public? This decides how much access control is needed early.
7. **API budget.** A monthly ceiling for development AI spend, so caps can be configured.
8. **Hosting.** Any preference for where the server will run later? Not needed until phase 3.

---

## Sources consulted

- SRD 5.2.1 and its CC-BY-4.0 license: <https://www.dndbeyond.com/srd>
- Meta Horizon OS immersive PWA guidance: <https://developers.meta.com/horizon/documentation/web/pwa-webxr/>
- Meta Quest browser multiview: <https://developers.meta.com/horizon/documentation/web/web-multiview/>
- Colyseus 0.18 release: <https://colyseus.io/blog/colyseus-018-is-here/>
- three.js WebGPURenderer manual: <https://threejs.org/manual/en/webgpurenderer>
- Rapier deterministic builds: <https://github.com/dimforge/rapier.js>
- "Dungeon Master" term and trademark background: <https://en.wikipedia.org/wiki/Dungeon_Master>

Versions above were checked on 2026-12-15 and must be re-verified against npm when scaffolding.
