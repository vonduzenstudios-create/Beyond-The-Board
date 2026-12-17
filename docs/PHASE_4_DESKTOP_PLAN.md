# Phase 4 desktop plan: miniatures, movement and first person

Status: **all owner decisions made** (task #77, 2026-12-16; section 5). Nothing here is
implemented, and approving the plan authorizes no implementation: each task needs its own approval
and #71 stays a prerequisite. The existing private world and interface references (decisions 5, 7 and 9) were opened and
verified on 2026-12-16 (section 2.1); their integration into the game is not started.

Scope: desktop only. New VR engineering, controller work, VR throwing, Quest packaging and headset
testing are deferred (owner, 2026-12-16). No VR milestone is a prerequisite for anything here, and
the existing Enter VR path must keep working as it does today.

References: `PROJECT_VISION.md` §§10 to 12 and Appendix A ("Positions", "Theater of the mind and
tactical combat", "Dice"); `docs/ARCHITECTURE_REVIEW.md` §6.4 and §7 (phase 4 row); audit finding
F9 (`docs/audits/2026-12-15-phase-1-2-architecture-audit.md`); ADR 0004 (positions), 0006
(projection), 0015 (board scale), 0016 (attention and queue), 0025 and 0026 (dice); task #76
(Dice D3).

---

## 1. What the player gets

The look, framing and interface come from the existing private world (BTB 06) and interface
(BTB 07) references (section 2.1). This plan does not design or commission replacements; it
connects that presentation to the authoritative session.

1. **Tabletop, as in the world reference.** The table view the art track built, with its
   octagonal viewing surface and personal framing. Miniatures on round bases. Hover a miniature
   to see its name and state; click it to inspect (the character sheet for your own, the known
   description for others). Drag your miniature to a cell, or click it and then a cell, and the
   path preview shows where it can go before you let go. Rotating, zooming and moving the board
   stay personal.
2. **First person, on a key or a button.** The view changes (a simple fade) to your character's
   eyes, at the reference's standard eye height, in the same room, with the reference's full-height
   walls, continuous interiors and doors. Mouse look (pointer lock),
   `WASD` to walk, the crosshair to point at things. Everything you could click on the board you
   can click in first person: a door, a chest, an NPC. The play panel, narration, voices and the
   Roll button are the same, in the interface reference's layout. Switch back and you are above
   the table exactly where you left the board.
3. **Both views are the same world.** Your character stands in the same place in both. Walking in
   first person moves your miniature on the table; moving the miniature on the table moves you.
   Switching views never changes the game.
4. **Travel between maps.** Interiors that share a map stay continuous: walking through a door
   into a building never loads anything. Separate maps (for example below ground) are reached by
   travel and you can go back the same way.
5. **Several characters, several places (F9).** If you control two characters in two locations
   (later: companions, split parties), you see both. You pick which one you are looking at; the
   other is not lost.
6. **Dice.** On the tabletop the dice bounce on invisible glass above the miniature world (the
   octagon from #76), never touching buildings or figures, and readable however the board is
   turned. In first person they bounce off the floor and walls in front of you. Either way the
   number is the session's one committed result; switching views mid-roll just skips the
   animation.
7. **Movement stops while the GM decides.** While the GM is working on an action, nobody's
   character moves, in either view: walking and moving miniatures pause and pick up again when
   the GM is done. Moves are refused, not queued, so nothing piles up behind a ruling.
8. **Combat is on the grid.** Outside combat you walk freely in first person. In combat (phase 7)
   movement goes square by square so distances can be measured, and the grid is shown. First
   person still works in combat, but the tabletop is the natural view for seeing the whole fight.
9. **Theater of the mind still leads.** Outside combat nobody has to walk anywhere precisely. "I
   go to the bar and ask the keeper" works by text exactly as today (`EnterRegion`, assumed routine
   movement). First person is for being there, not a new obligation. Exact positions matter when
   the stakes depend on them, and in combat (phase 7).

## 2. What exists today (grounded in `main` at dca5ed5)

| Area       | Today                                                                                                                                                                                                                                               |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Positions  | Fixed-point `Position {x, y, z}` at 120 units per foot (`core/units.ts`). No facing.                                                                                                                                                                |
| Movement   | `MoveCharacter` to a destination **cell** (A\*, 8 directions, known floor, occupancy, no budget outside encounters). `EnterRegion` by room name. Both are consequential, so they queue while another action holds the GM's attention (ADR 0016).    |
| Projection | One `PlayerView.location` per player: the first character's location (`session/projection.ts` `focusLocationId`). This is F9.                                                                                                                       |
| Locations  | Adventures may list several locations, but nothing moves a creature between them; The Ratcatcher is one flattened location.                                                                                                                         |
| Miniatures | Procedural full-scale figures on faction-ringed bases (`rendering/board/miniature-view.ts`, `figures/figure-builder.ts`), scaled down with the board. Animated along the authoritative path. Click to select, click a cell to move, path preview.   |
| Board      | Full-scale map frame under `boardAnchor`, fit-to-table scale (ADR 0015), personal yaw, zoom and offset (`board-transform.ts`). Walls are a 1.1 m cut-away (`TABLETOP_WALL_HEIGHT`).                                                                 |
| Camera     | Desktop orbit camera above the table foot; VR seats the player at the foot of the table. No first person.                                                                                                                                           |
| Table      | Rectangular, 3.2 m × 1.7 m (`rendering/scene/table.ts`).                                                                                                                                                                                            |
| Dice       | Lab only (`dice-lab.html`): d20, Rapier pre-simulation with symmetry (ADR 0025), cup throwing (ADR 0026), a rectangular `TraySpec` (`dice/table.ts`). Play uses the Roll button and manual entry (ADR 0019). D3 (#76) adds the set and the octagon. |

### 2.1 Prior work: private creative references (checked 2026-12-16)

The owner's handoff on #77 (2026-12-16) points to private references the original brief left out.
Access and verification, recorded here without private detail:

- **Opened:** the private content repository, branch `coordination/creative-references-20261216`
  at `da3709c` (since 2026-12-17 in this repository under `content-private/creative/`): its `creative/README.md` index, the world (BTB 06) change notes, scene audit and
  playtest readiness sheet, and the interface (BTB 07) playtest walkthrough and audit. The
  standalone reference pages were not run here (they need a local desktop browser); their own
  audits record their desktop checks.
- **Verified:** `node creative/verify.cjs` passed ("Snapshot verified including four world/UI
  pages, 99 WAVs and 54 Aldric clips"): every reference file matches its recorded SHA-256.
- **Status:** the references are private desktop prototypes with their own movement, collisions,
  object actions and simulated character. **None of it is integrated into the game.** On `main`,
  only the existing scene synchroniser reads the player view (maps, creatures, figures,
  committed movement). Nothing private is copied into this repository.

**What to reuse (owner-approved direction in the references):** the octagonal viewing surface,
table framing and fog, independent personal views, static stylised miniatures, full-height walls,
continuous street-level interiors with doors and windows that belong to the same map, the roof
that lifts when a character is inside (tabletop), travel to a separate map with a visible
transition, the standard eye height, and the interface's compact desktop layout and frosted
panels.

**Integration gaps** (from the references' own audits, generic):

| Gap                                                                                                             | Plan requirement                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The reference moves the character, collides and runs object actions itself.                                     | Input becomes requests (`MoveCharacter`, `StepCharacter`, intents). Doors, followers, revealed rooms, lights and props show only confirmed state from the view. |
| Its continuous coordinates differ from a module's grid.                                                         | Map each doorway, stair and passage endpoint to engine cells individually; no single scale and offset for a whole scene. Tested per endpoint.                   |
| It contains every mesh, shortcut and review pose, including undiscovered areas.                                 | Ship only player-safe scene data; nothing in the client may let a player pick, highlight or infer an undiscovered passage. Rehearsal tools stay out of builds.  |
| Local triggers (sounds, moving props) fire on entry or display.                                                 | Disabled in the game; cues play only after the session confirms the outcome, and never reveal masked identities.                                                |
| The interface uses sample characters and local practice values.                                                 | Bind every panel to the projected character by entity id; nothing in the interface writes state outside the validated command flow.                             |
| Submitted geometry is about 520k to 560k triangles per view on desktop; the provisional budget is 150k visible. | Measure in P4.7 against the reference's own counts; no headset claims. Optimisation is its own task if needed.                                                  |
| Character model provenance (third-party CC0 adaptations) is not yet recorded.                                   | Record source, licence and modifications in `docs/ASSET_LICENSES.md` before any model enters the repository.                                                    |
| Delivery of private scene data to players is undesigned.                                                        | P4.4 decides with an ADR how authorised clients receive scene data that is not in the public bundle (ADR 0005, 0024), before integration.                       |

**Authoritative-state mapping:**

| Reference behaviour                   | Driven by                                                                  |
| ------------------------------------- | -------------------------------------------------------------------------- |
| Character position and facing         | `CreatureView` position (P4.1 facing); local prediction only while walking |
| Doors, windows, hatches, containers   | `ObjectView` kind, cells and visible state                                 |
| Rooms shown, fog                      | the projected `MapView` (revealed regions)                                 |
| Other figures                         | visible `CreatureView`s (disguises respected)                              |
| Which map is shown                    | the focused entry of `PlayerView.locations[]` (P4.1)                       |
| Roof lift, framing, view, fade        | local presentation only (never sent to the session)                        |
| Character sheet, actions, roll prompt | the projected character, adjudication view and transcript                  |

**Comparison criteria** (the references' own routes, run in the game client on neutral public
fixtures, with the private module only in private tests): open a door, walk out and back, switch
views at the door and confirm position and door state continue; roof behaviour on the table;
round trip to a separate map and back with the same state; a rejected interaction leaves the
object's appearance unchanged; hidden exits cannot be picked or identified before discovery;
save, reload and reset (no discovery carries over); clicking a miniature opens the same projected
character in every view; renderer counts compared with the reference's recorded desktop baseline.

## 3. Architecture

The rules in `CLAUDE.md` hold throughout: every consequential change is command, validation,
events, reducer in `packages/session`; rendering only observes views; the projection is the only
path to a client.

### 3.1 One world, two presentations (review §6.4)

The board's map frame is already full scale and scaled down by its root. First person reuses the
**same** scene graph objects for the map, miniatures and objects: the board root's transform
switches from tabletop (table anchor, fit scale, personal board transform) to identity at full
scale, the tavern and table are hidden, and the camera moves to the character's eyes. Nothing is
simulated twice and nothing about the switch is sent to the session; perspective is local client
state, like the board transform.

- **The world reference's scene replaces the procedural board for maps that have one.** It is
  mounted under the same board root and driven only by the player view (section 2.1 mapping).
  The procedural `map-mesh` board stays for maps without a scene, for neutral public fixtures and
  for the existing regression tests; it is not extended into a second art style.
- Your own figure is hidden in first person; other figures are shown at full scale.
- Eye height is the world reference's standard eye height (decision 9).

### 3.2 Several locations per player (F9)

`PlayerView.location` becomes `PlayerView.locations[]`: one entry per location where the player
has a character, each with its map view, visible creatures and objects. The client keeps a
**focus** (which character, which location) locally and renders that one. Knowledge, audiences
and secrecy are unchanged: each location entry is built by the same projection rules as today's
single one. Protocol version bump, saves unaffected (views are not saved). An ADR records it.

GM contexts are already keyed to the acting character (phase 3), so the GM side does not change.

### 3.3 Free positions and facing

First person needs positions finer than a cell. Appendix A already allows them; the commands do
not exist yet.

- **Facing** is added to `Position` as an optional heading (additive; old saves and views keep
  working). It is presentation for miniatures and first-person spawn, never a rules input until
  an ADR says so.
- **`StepCharacter`** (name provisional): move a character to a free fixed-point position along a
  short straight segment. Validated in the session: the segment stays on floor the party knows,
  crosses no wall or closed door edge, the destination's derived occupancy is legal for the
  creature's size, and outside encounters there is no budget (phase 7 passes remaining speed).
  Region entry, room descriptions, reveals and escort following run exactly as for
  `MoveCharacter`, so a first-person walk into a new room reveals it the same way a click does.
- **The client walks locally, the session commits.** In first person the camera moves every frame
  against a local copy of the known walls (the same `MapView` the path preview uses), but a step
  is only sent when the player stops, crosses into another cell, or every 0.5 s while walking,
  never per frame. The session's answer is authoritative: on a rejection the camera eases back to
  the last accepted position. A rate limit on the host protects the journal.
- Tabletop clicks keep snapping to cell centres through `MoveCharacter`.
- **Combat is grid based (owner, 2026-12-16).** Free positions are for exploration and social
  play. When an encounter starts (phase 7), each creature settles on its derived anchor cell,
  `StepCharacter` is refused, and movement in both views is cell to cell through `MoveCharacter`
  with the path preview measuring distance. The grid is visible in combat in both views. Phase 4
  builds the free movement and leaves the encounter switch as the hook phase 7 fills.
- **Movement is frozen while the GM decides (owner, 2026-12-16).** Today `MoveCharacter` and
  `EnterRegion` are consequential and wait in the shared action queue while another action holds
  the GM's attention (ADR 0016). That changes: while attention is held, every movement command
  (`MoveCharacter`, `EnterRegion`, `StepCharacter`) is **rejected** with a typed reason
  (`movement-frozen`), not queued, for every player including the one whose action is being
  decided. The client shows the pause and disables walking and dragging until attention returns.
  Attention covers both the adjudication and the narration that follows it, so the freeze lasts
  until the queue would advance. Escort following and moves the session makes itself as part of a
  ruling are unaffected. Other consequential commands (declaring an action) still queue as today.
  ADR 0016 gets an amendment in P4.2.

### 3.4 Why first person cannot bypass anything

- The first-person scene is built only from the player's projected view. Regions the party has
  not revealed are not in the `MapView`, so there is nothing to see through a wall or by clipping
  the camera; beyond a known doorway into an unknown room there is darkness.
- Every move is a session command with the same validation as the tabletop. Walking in first
  person is not a second movement system.
- Visibility stays region based until line of sight (phase 6 or 7, F11). First person shows no
  more than the tabletop does.
- The switch itself is local and changes no state, so it cannot skip the queue, a roll or a
  presentation.
- While the GM is deciding, movement is refused in the session, not just disabled in the client,
  so a modified client cannot walk during a ruling either.

### 3.5 Dice surface, shared with #76

Agreed with the D3 thread on 2026-12-16:

- One **dice surface** description in `packages/dice`: a flat floor, a convex outline (an octagon
  is eight vertices; the lab's rectangle is four) and invisible containment walls and lid. Today
  `TraySpec` is a rectangle (0.44 m × 0.30 m, 3.5 cm walls, 0.40 m containment and lid);
  generalising it to a polygon is part of #76's **desktop integration step**, not its lab PRs A
  and B. Rapier stays cosmetic and client-side.
- **Dice always simulate at real size** (a d20 is 20 mm across, 120 Hz) in their own dice frame,
  about 0.4 m to 0.6 m across, drawn into the scene with one uniform scale. The surface is never
  a full-scale-map-sized floor, or the dice become tiny and the physics tolerances break. It needs
  room for two to four dice at once (advantage, disadvantage, percentile).
- **Tabletop:** the octagon is invisible glass above the miniature world, attached to the table,
  not to the personal board transform. Its height clears the tallest thing on the board at the
  current zoom (`TABLETOP_WALL_HEIGHT` and figure height times board scale, plus a margin), so
  rotating, moving or zooming the board never makes a die touch the world. A faint rim marks the
  edge. The tabletop integration belongs to #76.
- **First person (this plan):** the dice frame sits on a flat patch of floor in front of the
  character. Colliders come only from walls and objects in the player's projected view near that
  patch, mapped into the dice frame, plus invisible containment so a die cannot roll into the
  unknown. Cosmetic: it cannot move anything, reveal geometry or cause another roll.
- **Dice are human sized; you are a miniature (owner, 2026-12-16).** In first person you see
  through a miniature's eyes, so the dice keep their real size relative to the table: drawn at the
  board's tabletop scale they are giants (at the usual 1:60, a d20 stands about 1.2 m tall). The
  simulation is the same real-size one; only the drawing scale changes. The throw lands on a clear
  stretch of known floor in front of the character, with containment kept inside the room, so a
  giant die never lands somewhere the party has not seen. Exact landing distance and how the
  camera keeps the result readable are tuned in P4.5.
- **The result rule.** The session's committed number is decided before the throw; physics only
  picks the path, then one rotational symmetry of the die is applied from the first recorded
  frame. A die is hidden (or under the cup) until that first pose, so nothing ever re-orients a
  visible or held die.
- **Switching views mid-roll (owner, 2026-12-16).** You miss the animation; the result appears
  in the chat as always. Nothing is replayed, re-simulated or rerolled. A switch before the throw
  keeps the pending roll and the player throws in the new view. Reconnects and skipped animations
  keep the same committed result.

### 3.6 Input and interface

Desktop input stays in `packages/input`, producing intents. First person adds pointer-lock mouse
look, `WASD` and a crosshair "select" intent; the same intents drive targeting on the board and in
first person, so `board-interaction` gains a first-person picker rather than a second interaction
system. The keys follow the world reference's controls.

The interface follows the interface reference (BTB 07) rather than extending today's HUD: its
panels are rebuilt in the existing Preact UI over the shared view-models (ADR 0014), bound to the
projected character by entity id, with inspecting, drafting and committing kept separate. Its
audit's open items (focus return after the sheet closes, movement input suppressed while a panel
is open) are acceptance checks. Which interface pieces land in phase 4 versus the UI track is
settled when the tasks are split.

## 4. Proposed tasks

**Relationship to the first playable slice (#95).** #95 proposes a first integration of the
world references into the game (a private world pack with a public renderer and today's
procedural scene as fallback, an arrival and table flow, and a mock grid combat). This plan does
not approve that scope or any exception to #71. If the owner approves #95 and its work merges,
the phase 4 tasks below build on what merged and do not duplicate it: P4.4 would extend that
renderer and walk mode, and the combat grid rules in section 3.3 would follow its encounter
model. Either way, every phase 4 task here stays gated by #71 and its own approval.

Each is one reviewable PR with its own tests, in this order. Sessions per `CLAUDE.md`.

| #    | Task                                                                                                                                                                                                                                                                                                                                                           | Depends on        | Session     |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ----------- |
| P4.1 | ADR and protocol: `PlayerView.locations[]` (F9), client focus, optional facing. Tests: two characters in two locations both visible, nothing extra leaks.                                                                                                                                                                                                      | #71               | Opus high   |
| P4.2 | Free-position movement in the session (`StepCharacter`), movement frozen while the GM decides (ADR 0016 amendment), encounter hook; validation, reveals, escort, occupancy, rate limit, replay and invariant tests.                                                                                                                                            | P4.1              | Opus high   |
| P4.3 | Miniature interaction on desktop: drag to move with path preview, hover card, inspection, facing marker, selection when several characters.                                                                                                                                                                                                                    | P4.1              | Sonnet high |
| P4.4 | Integrate the world reference on desktop: scene delivery ADR, scene mounted under the board root and driven by the view, tabletop and first-person views, standard eye height, pointer lock, `WASD` with local prediction and reconciliation, crosshair, fade; interface reference panels bound to the projection.                                             | P4.2              | Opus high   |
| P4.5 | First-person dice surface and view switch during a roll.                                                                                                                                                                                                                                                                                                       | P4.4, #76 desktop | Opus high   |
| P4.6 | Travel between distinct maps (decision 7): authored connections between locations in the module format, a session command to use one (validated, frozen while the GM decides), per-player visibility on both sides; continuous interiors stay regions of one location. Matches the reference's travel behaviour; the reference is not evidence of integration. | P4.1              | Opus high   |
| P4.7 | Desktop measurements and phase close: perf overlay numbers in both views, `docs/ROADMAP.md`, `docs/ARCHITECTURE.md`, `docs/PERFORMANCE_BUDGET.md`, independent review.                                                                                                                                                                                         | all above         | Opus medium |

P4.2 and P4.3 can run in parallel once P4.1 is merged; P4.6 is independent of P4.2 to P4.5. P4.4 and P4.6 start from the private references (section 2.1).

### Acceptance (desktop)

- Same position in both perspectives: a test moves a character in each view and the session
  state, the miniature and the first-person camera agree (to the fixed-point unit).
- First person cannot bypass movement or visibility: session tests reject steps through walls,
  closed doors, unknown floor and occupied space; a client test shows the first-person scene
  contains no geometry outside the projected view.
- F9: a player with characters in two locations sees both and can focus either.
- Mid-throw view switch: switching views while dice are rolling skips the animation, the
  committed result appears in the chat exactly once, and nothing is rerolled, replayed or shown
  as a settled replacement. A switch before the throw keeps the pending roll; a reconnect keeps
  the same committed result.
- Travel: a round trip between two distinct maps returns to the same state (doors, positions,
  party); interiors on one map stay continuous with no load; each player sees only what their own
  characters and party may see on each map, including a second player who stays behind.
- The section 2.1 comparison criteria pass in the game client.
- Existing play keeps working: tabletop moves, `EnterRegion`, the Ratcatcher and Old Crypt
  regression replays, the dice lab, Enter VR in the emulator.
- Desktop frame time measured in both views with the perf overlay and recorded. No Quest or
  headset claims.

### Not in phase 4 (desktop)

VR first person, teleport, snap turn, smooth locomotion comfort settings in VR, controller
interaction, VR dice throwing, Quest packaging and headset testing (deferred); line of sight
(phase 6 or 7); combat movement budgets and opportunity attacks (phase 7); animated miniatures;
new or replacement art (phase 4 integrates the existing references, section 2.1).

## 5. Owner decisions

All ten were decided on 2026-12-16.

1. **Phase 4 is desktop only. Decided (owner, 2026-12-16):** the Quest packaging smoke test
   moves out of phase 4 into the deferred VR work.
2. **First-person movement on desktop. Decided (owner, 2026-12-16):** free movement outside
   combat (`WASD` plus mouse look); grid based in combat, where distances are measured and the
   grid is visible. Most players are expected to fight from the tabletop view.
3. **Where a first-person walk leaves you. Decided (owner, 2026-12-16):** free positions outside
   combat; creatures settle on cells when combat starts.
4. **Walking while the GM is busy. Decided (owner, 2026-12-16):** all movement is frozen while
   the GM is deciding, so nothing stacks up in the queue. Movement commands are refused, not
   queued (section 3.3). This amends ADR 0016.
5. **First-person look. Decided (owner, 2026-12-16):** the existing world (BTB 06) and interface
   (BTB 07) references are the baseline; connect them to authoritative state and per-player
   visibility. No replacement placeholder environments (section 2.1).
6. **Switching views during a roll. Decided (owner, 2026-12-16):** you miss the animation. The
   result is in the chat exactly once. No reroll, replay or required settled display.
7. **Travel between locations. Decided (owner, 2026-12-16):** in scope (P4.6): distinct maps,
   continuous interiors where they share a map, tested by a round trip and per-player visibility.
8. **Perspective transition. Decided (owner, 2026-12-16):** a short fade; not important.
9. **Eye height. Decided (owner, 2026-12-16):** the reference's standard eye height; no new
   setting.
10. **Dice size in first person. Decided (owner, 2026-12-16):** bigger than real size. You are
    in first person as a miniature, and the dice are real human sized, so they appear as giants
    (section 3.5).

## 6. Open questions for review (technical, no owner decision needed unless they grow)

- Whether facing belongs in `Position` or beside it on the creature record (P4.1 decides; both are
  additive).
- How often first-person steps reach the session over the WebSocket in a five-player game; P4.2
  sets the rate limit and P4.7 measures it.
- First-person draw calls with full-height walls; P4.7 measures on desktop. Quest stays unmeasured
  until VR work resumes.
- The octagon size and glass height come from #76's desktop integration step; this plan cites
  them once that step settles them.
