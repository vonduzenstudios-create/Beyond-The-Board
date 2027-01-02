# Roadmap

**Owner rule, 2026-12-23.** Only Aldric on live Claude Haiku is in scope. Disregard all
offline GM output and comparisons with other profiles or models. Without verified live
Aldric-on-Haiku evidence, GM behavior is unverified. See [Appendix A](../PROJECT_VISION.md).
Other profiles and past comparisons below describe history only. No roster work is planned.

Phases follow `docs/ARCHITECTURE_REVIEW.md` section 7, as approved on 2026-12-15.

## Desktop progress and next steps, 2027-01-02

The [play guide](GAME_DESIGN.md) describes the current controls. The
[official playtest](https://vonduzenstudios-create.github.io/Beyond-The-Board/)
uses the level-three Ratcatcher party. The level-five Training Yard and
the six additional class builds used in tests remain separate.

- **Cellar movement** (#281, #492, #602, #640). Entering either marked
  square costs 5 extra feet in combat. Walking outside combat is unchanged.
  In first person, H faces a known stair or hatch. Wait for G or walk ahead
  to cross. The GitHub browser checks the return trip and a 5 ft step
  followed by a 10 ft step against the movement balance.
- **Combat choices** (#621, #627, #631, #633, #642). Compare visible target
  conditions on weapon and spell attacks and check missing HP before healing.
  On otherwise equal immediate attacks, enemies prefer the better roll
  against a visible target.
- **Recovery** (#637, #639). Level-five Ava can use Spare the Dying in
  combat or through First aid between encounters. The ally stays at zero HP.
  The recovery timer survives saving and reloading.
- **Area spells** (#643). Spellbook and typed casts flag automatic Dexterity
  failures and identify Restrained as a source of Disadvantage. The GitHub
  browser compares Burning Hands and Thunderwave with level-three Eli.
- **Walking** (#646, #647). Each loaded world pack keeps its own references
  to named objects. Each camera placement reads the current map transform
  once. Tests cover replacement views, cutaways, doors, collision fixtures,
  moving map frames and the return to a customized tabletop camera.
- **Spell targeting** (#651, #652). Sacred Flame shows visible Dexterity
  save effects. Split casts number each ray or dart beside its recipient
  and initiative slot.
- **Weapon practice** (#656). Long Rest training explains how to use
  Cleave on a direct hit and warns when the weapon is missing.
- **Retreat** (#658). An automatic retreat uses at most two path searches
  regardless of exit size. Equal-cost routes keep their previous steps,
  even if the mover has only enough Speed to get partway there.
- **Group spells** (#661). Typed and Spellbook confirmations show each
  recipient's current initiative slot, spell level and chosen effect.
  Undo can remove a selection that became unavailable.
- **Attack warnings** (#662). Initiative, the Spellbook and typed attacks
  show when the acting character is Prone, Restrained, Blinded or Poisoned.
  The roll still combines all sources of Advantage and Disadvantage.
- **Desktop Perf** (#664). Compare the active draw limit with measured FPS.
  CPU averages use drawn frames, including the first one. Frame intervals
  only count gaps between draws.
- **Scene measurements** (#666). Desktop Perf reports drawing buffer
  dimensions and enabled scene objects before culling and occlusion.
  Closing Perf stops the scene count.
- **Melee approaches** (#668). A 5 ft melee approach uses at most two
  path searches per target and weapon. Command Approach uses the same
  movement but ends the turn without an attack.
- **Command Flee** (#670). A single search visits reachable stops. If a
  farther square is available, a second search keeps the original route.
- **Cunning Strike** (#673). At level five, initiative, the Spellbook and
  typed attacks show the chosen effect and remaining Sneak Attack dice.
  Trip flags visible save effects and targets already Prone.
- **Ranged tactics** (#674). When equally affordable firing positions
  give the same sight and cover, an archer can favor a better attack
  roll against a target it already sees.
- **Board refresh** (#676). Replacing one wall with another updates the
  map even when the count stays the same. Discovery and restored views
  refit the visible floor without resetting the player's controls.
- **First-person step cost** (#678). The G prompt explains the extra
  feet already in a combat move. GitHub Chrome checks both ordinary
  and difficult ground in the cellar.
- **Table height** (#679). Help offers a lower or higher table relative
  to the seated desktop player. The default preserves the original seat.
  Entering the hall and opening the glass use the same seat, including
  on Skip (#695).
- **Roll details** (#682). Expand a shared roll in Dice history to see
  the original faces, kept dice and recorded modifiers. Search by die
  size or check modifier.
- **Party** (#683). Check who is taking a turn and who has a combat
  roll pending on the current map.
- **Movement markers** (#685). Moving a route into view refreshes
  its camera bounds. Repeating the same path or spell footprint
  leaves the existing marker positions in place.
- **Prayer of Healing** (#686). Check missing HP, recipient count and
  spell level. Losing an eligible recipient or the chosen slot clears
  the selection before casting.
- **GPU timing** (#690). Desktop Perf shows a separate sample from one
  draw when the browser supports it. Closing Perf stops the timer.
- **Dice playback** (#691). Perf keeps the main scene in the draw
  call and triangle totals while the dice are on screen.
- **Dice preparation** (#693). Open Perf before a throw to see dynamic
  body counts and time spent preparing the trajectories.
- **Misty Step** (#698). The Spellbook and typed action show the
  landing's distance, direction, known difficult terrain and spell level.
- **Slot changes** (#699). A missing slot blocks the draft cast until
  the player chooses an available level and selects targets again.
- **Concentration** (#701). Hold Person ends the caster's previous Bane
  before the initial Wisdom save. Another caster's Bane still applies.
- **Typed spells** (#702). Check the action summary for the spell and
  remaining duration you would give up when changing concentration.
- **Keyboard** (#706). L opens Party in either view. O opens the
  Spellbook in combat, including weapon attacks for noncasters.
- **Panel focus** (#709). Open a panel with its shortcut and use Tab
  to reach the controls. Keyboard scrolling leaves the camera still.
- **Typed casting** (#711, #712). Check area targets by initiative slot
  and spell level. Single-target spells show your selected skill, word,
  condition or damage type before casting.
- **Dice history** (#714). Damage details distinguish Savage Attacker
  sets, the recorded choice and extra dice. The same face comparison
  labels the thrown dice.
- **Spell costs** (#716, #718). Typed wards show Holy Water and slot
  costs. Automatic Shield shows the current lowest slot and whether
  the Reaction is spent. Spiritual Weapon repeats at its original level.
- **Initiative targets** (#720). Drafting a punch or kick uses unarmed
  reach. Disabled choices explain why an attack or spell is unavailable.
- **Combat dice** (#722). Preview Bless and Bane on attacks, Sacred
  Flame and area saves. Check automatic failures separately.
- **Dictate** (#724). Editing or sending a draft, changing turns or
  pausing cancels pending speech input. The browser check uses test
  callbacks and never requests microphone access.
- **Voice selection** (#726). Stored-only playback checks the browser's
  local voice list again before speaking. The browser test simulates
  changes to that list.
- **Reading** (#729, #730). Read earlier log entries while new results
  arrive, then jump to the latest. Scroll long opening captions without
  losing Dismiss. Repeated playback errors respect dismissal.
- **Short Rest** (#733). Check virtual healing ranges or enter a face
  for exact healing. An unfinished entry blocks spending.
- **Long Rest** (#734). Review temporary HP loss, Hit Dice recovery
  and Exhaustion. Finish in the panel to apply edits to training or spells.
- **Spell saves** (#736, #738). Check the caster’s spell DC and each
  visible target’s Bless and Bane dice. Replacing concentration can
  leave another caster’s die in effect.
- **Travel** (#740). Find the nearest difficult square on either camera.
  Maps with marked cover also show the nearest square for each cover type.
- **Dice history** (#742, #744). Compare a Hit Die total with actual
  healing. Review new death saves and see who attempted first aid with
  Medicine. Previously saved summaries stay readable.
- **First aid** (#747). Check the dice, modifier and natural death save
  outcomes before rolling. Eligible rescuers can compare Medicine with a kit.
- **Nearby** (#748). Check first-person directions before pinning a landmark.
- **Party** (#750). Review your characters’ concentration and spent
  Reactions between turns.
- **Dice history** (#756). Review each public combat saving throw
  under **Saving throw**, including concentration and repeat saves.
  Find Hide and grapple escape rolls under **Check**.
- **Desktop Perf** (#766). Check the loaded world model count and
  combined file size alongside the active scene and renderer readings.
- **World replacement** (#767). The loader records original model
  resources before the portal applies its own materials. Clearing a
  world or closing the table releases those resources, including hidden
  scenery. Neutral replacement tests cover retained board materials.
- **Hidden scenery** (#770). Idle animation pauses for the fallback
  tavern and seat when hidden, and for the portal glass during a walk.
  Tests count updates while the board and doors continue moving.
- **Interrupted world loads** (#779). A failed multi-file load releases
  both earlier and late model results. The client also releases unused
  responses after a location or access change.
- **Portal materials** (#783). Imported floors get their portal
  materials once, even when hidden on arrival. Board pieces and
  overlays still pick up new materials on every update.
- **Physical dice** (#791, #794, #796). Each pending roll keeps its own
  entries. Choose a default for future rolls and check invalid faces by
  weapon set, die number and range.
- **Desktop throws** (#798, #800). An unrelated view update leaves the
  cup in hand. The prompt explains when to look for clear floor, switch
  to the tabletop or choose instant or manual entry.
- **Combat movement** (#802, #804, #806, #807, #809, #811). Compare
  movement after standing or dashing and check which actions can
  protect a move. Clicks and drops recheck routes, including known
  map exits. Long routes show the limit of reaction warnings.
- **Primal Knowledge** (#813). Explicit Hide and escape declarations
  use the same Strength previews and commands as the controls during Rage.

Run automated checks on GitHub. After each reviewed merge, confirm Pages
deployed that commit and check the official client. These checks establish
software behavior only. Hardware performance and live Aldric behavior need
separate evidence. The holds on #72, #73 and VR remain in place.

## Desktop acceptance, 2026-12-30

The owner approved #117 through #123 under the [desktop plan](PHASE_4_DESKTOP_PLAN.md).
The following checks cover the integrated client and free software regressions. They
do not evaluate Aldric. The live evaluation (#72), tier B (#73) and VR remain on hold.

- **Control and visibility** (#117, #119). A player can focus either controlled character
  on a split party, inspect figures, drag a miniature and see a legal path and facing.
  Projection tests cover the other player, hidden rooms and access to world packs.
- **Movement** (#118, #120). Both views use the session position. A regression compares
  the eye and miniature at fixed-point precision after a free step and a grid return,
  including replay and save restoration. Tests cover obstacles, occupancy, unknown floor,
  rejection while the GM decides, combat, room entry and reconciliation.
- **World and interface** (#120). The reference comparison covered the tabletop portal,
  eye height, continuous door crossings, view changes, keyboard fallback and panel layout
  from 760 to 1440 pixels. Captures and detailed comparisons stay local. Physical mouse
  capture and sustained play on other machines remain unverified.
- **Travel** (#122, #245). The surface and cellar now have separate maps. Return trips
  through the hatch and stairs, closed routes, companion placement, a player remaining
  behind and pre-split saves have regression coverage. The deployed client was checked
  in both directions. This opens outdoor routes without adding interiors.
- **Dice** (#121). Changing perspective before a throw keeps the prompt. Changing during
  a throw ends its presentation. Reconnection preserves one committed result. The
  separate desktop lab passed 106 mouse throws and its simultaneous roll checks.
- **Integration** (#123). The Ratcatcher and Old Crypt regressions remain part of CI.
  See [desktop measurements](PERFORMANCE_BUDGET.md#desktop-acceptance-2026-12-30)
  for frame timing, render counts and limits of the samples. The historic Enter VR
  emulator check and headset measurements remain unverified under the VR hold.

## Desktop checkpoint, 2026-12-22

The [official playtest](https://vonduzenstudios-create.github.io/Beyond-The-Board/)
runs The Ratcatcher with a free scripted GM. On `229c21c` (#113), one recorded Chromium
session covered the hall, character choice, Aldric's captioned opening, tabletop and first
person, a door opening and closing, a room question, an NPC conversation, accepting a job,
stairs, initiative, an attack, damage, the encounter ending and onward travel. The run used
manual dice. Keep the recording and screenshots local. See [the repeatable check](TESTING.md#hosted-test-build-github-pages).

### Order of work

1. **#95, desktop slice, verified.** The recorded run covers desktop mechanics only.
   The Pages exception (#106, ADR 0034) and Aldric-only opening (#110) supersede the
   original delivery instructions. Recheck post-combat travel through an occupied passage
   when movement changes (#115).
2. **#76, desktop dice.** The tabletop playtest builds on the full set (#88) and simultaneous
   throws (#102). #114 added the optional **Throw on glass** action at the table.
   Keep Roll and manual entry available. Mouse pickup stays in the lab. First-person throws
   are available on suitable projected floor (#121).
3. **#71, Aldric on Haiku, recorded.** Preserve the original ledger, round start,
   owner-approved local limits and fixed character. Keep the record private. The
   timing prerequisite is complete. Broader Phase 3 acceptance remains separate.
4. **#67 and #68.** Aldric’s character reference and private advice are implemented.
   The Training Yard exercises the four level 5 choices under ADR 0033. Keep the
   existing campaign defaults and the level 3 slice choices.
5. **#77, desktop planning.** The [phase 4 plan](PHASE_4_DESKTOP_PLAN.md#4-proposed-tasks)
   lists the seven work packages and their dependencies. All seven received owner
   approval on 2026-12-30. The separate live evaluation (#72) and tier B (#73) stay held.

## Phase overview

**Future human GM support** (approved direction, see `PROJECT_VISION.md` Appendix A). Keep the
current AI GM demo and its acceptance criteria unchanged. Revisit private copilot suggestions and
human approval when planning phase 8. Review GM permissions, private information and disconnects
with multiplayer in phase 12. These are design checkpoints. Implementation remains unscheduled.

| Phase | Scope                                                                                               | Status                           |
| ----- | --------------------------------------------------------------------------------------------------- | -------------------------------- |
| 1     | Foundation: monorepo, tooling, CI, docs, core, protocol, session, content schemas, five GM profiles | **done**                         |
| 2     | First playable tabletop                                                                             | **done** (headset unverified)    |
| 3     | Text-only AI GM slice with Aldric on live Haiku, server and cost limits                             | **in progress** (owner playtest) |
| 4     | Desktop: miniatures, movement, first person, travel between locations                               | **desktop checked** (#123)       |
| 5     | Physical dice                                                                                       | planned                          |
| 6     | Rules engine core, effect system, four characters                                                   | planned                          |
| 7     | Encounters, initiative, enemy tactics, interaction system, six more characters                      | planned                          |
| 8     | Full GM: all consequence types, memory, companions, tuning                                          | planned                          |
| 9     | Voice                                                                                               | planned                          |
| 10    | Traditions (demonstration adventure, formerly The Hollow Bell)                                      | planned                          |
| 11    | Polish, audio, accessibility, optimization                                                          | planned                          |
| 12    | Multiplayer networking                                                                              | planned                          |
| 13    | Store packaging                                                                                     | planned                          |

First playable slice (2026-12-16, task #95, approved by the owner): one milestone covering the
whole desktop flow from arrival at the table to a mock combat. Implemented: world packs (ADR
0034), so the hall, table and the pilot module's places from Codex's private references render in the
game, the welcome, character then GM choice (ADR 0033), the GM's portal introduction,
walk mode, dialogue and mock combat (ADR 0035). See the recorded run above.

The desktop work in #77 builds on the private world and interface references.
Free movement outside combat, grid movement during combat, a freeze during GM decisions,
first-person dice and travel between maps are implemented. See the desktop checks above.

Deferred VR work (owner, 2026-12-16): new VR engineering, controller work, VR first person and
throwing, the early Quest packaging smoke test (formerly in phase 4) and headset testing. Not
scheduled; no desktop phase depends on it.

Doors on the tabletop and the door preview (2026-12-16, task #90, a playtest aid): the board draws
the doors and features in the player's view (frame, banded panel, threshold; closed and locked look
alike; open leaves a gap; broken lies on the floor). No wall is drawn through a visible doorway, a
concealed door stays plain wall until found, and a door swings only once the session has changed it
and the figure walking up has arrived, away from that figure. Pointing at a door names it and a
click toggles it as a target, like its chip. `door-preview.html` runs the game offline with the
mock GM on a neutral fixture. **Implemented** on the existing cut-away walls with temporary
geometry. First person now uses the world pack where available (#120). Choosing,
approaching and opening the intended door is task #86.

Mock combat for the first playable slice (2026-12-16, task #95, part S4, part of phase 7
brought forward): one authored fight at a time with Initiative, turns, movement by Speed, the
Attack action through the roll prompt, damage and Hit Points (the C5b record), authored retreat
and an end that can set adventure state; foes and companions act automatically. **Implemented**,
see ADR 0035 and `docs/RULES_COVERAGE.md`. Death saves, conditions, spells, reactions and other
actions stay in phase 7, which is otherwise unchanged.

Interim voice for playtesting (2026-12-15, owner request): the browser reads narration, character
dialogue and room introductions with the device's own voices, a distinct voice per Game Master and
character, with a settings panel, skip, replay and interrupt. Client only, no cost; **implemented**,
see ADR 0022. This is not phase 9: no provider voices, speech input or cost tracking.

Physical dice prototype D1 (2026-12-15, owner request, brought forward from phase 5): a
development-only page with one d20 that lands on a supplied result by pre-simulation and rotational
symmetry, with automated checks and desktop measurements. See ADR 0025. Phase 5 itself stays
planned and in its place in the sequence.

Desktop dice throwing D2 (2026-12-15, owner request). In play, drag a covered
cup from Throw on glass and release for a drop or flick (#392). Picking up
a visible 3D die from the felt remains in the dice lab. See ADR 0026.

Dice D3 (2026-12-16, owner approval, task #76), in the dice lab: part A, the rest of the set (d4,
d6, d8, d10, d12 and the percentile tens die), landing any supplied result by the same symmetry
method, with the d4 read at its top point. Part B adds simultaneous throws, including two d20s
with Advantage or Disadvantage, ties and the percentile pair. See the D3 addenda to ADR 0025.
The desktop playtest uses those shapes and throws for groups of up to four physical dice
on the octagon. The session supplies the faces before any dice appear.

Character mechanics C1 to C5 (2026-12-16, owner request, part of phase 6 brought forward): a
parallel rules track toward character sheets. C1a, one shared derivation of ability, skill, tool
and saving throw bonuses, Passive Perception and Initiative used by check resolution, the GM
context and the desktop card, with no change in behaviour: **implemented**, see ADR 0028. C1b,
an optional character section (one class and its level, Expertise) with a level-derived
proficiency bonus, class saving throws, fixed Hit Points and Hit Point Dice: **implemented**, test
fixtures only. C2a, reusable item definitions (the 12 SRD armours and the Shield), starting
equipment and derived Armor Class with training, Dexterity limits and armour penalties as data:
**implemented**, see ADR 0029. C2b, SRD adventuring gear and equipment packs, starting
quantities and coins, exact currency conversion, carried weight and standard carrying capacity by
size: **implemented**, test fixtures only. C2c, armour penalties (untrained armour, Stealth) applied by the session to ability checks, with
every source of Advantage and Disadvantage listed on the roll: **implemented**;
weapons, tools and ammunition arrive with the systems that read them. C3 (species, backgrounds,
feats, class features, resources, spellcasting foundations; ADR 0031) is approved as C3a to C3g,
with C3h optional (now done). C3a, SRD backgrounds and Origin feats as content, base ability scores plus
background increases with their parts, every proficiency and language with its source, validated
choices, tool variants and the Alert Initiative bonus: **implemented**, test fixtures only. C3b, the
nine SRD species with validated choices, size and Speed checks, Dwarven Toughness, Powerful Build,
Skillful, Keen Senses and Versatile: **implemented**, test fixtures only. C3c, the SRD weapons,
ammunition, tools and foci as items, class weapon proficiencies and derived attack numbers:
**implemented**, calculated only. C3d, the class feature framework with the SRD Fighter, Rogue,
Champion and Thief through level 5 (skills, Expertise, Thieves' Cant, Fighting Style and General
feats with prerequisites, Weapon Mastery choices, subclasses; higher levels flagged, not
rejected): **implemented**, test fixtures only. C3e, the Cleric (Life Domain) and Wizard (Evoker)
features other than spells through level 5, Divine Order training and the Thaumaturge bonus,
Scholar, and the Wizard's spellbook item: **implemented**, test fixtures only. C3f, uses by level
and rest recovery for Second Wind, Action Surge, Channel Divinity and Arcane Recovery (definitions,
no counters): **implemented**. C3g, spellcasting foundations: 155 SRD spell definitions (Cleric and
Wizard levels 0 to 3, Druid 0 and 1), validated cantrips, prepared spells and Wizard spellbook,
always-prepared and extra cantrips, Magic Initiate and Evocation Savant spells, slots by level and
spell save DC and attack modifier from the final scores (no casting): **implemented**, test
fixtures only. C3h, check-time features: check resolution applies the Thaumaturge bonus and
Remarkable Athlete's Advantage on Strength (Athletics) from the build, as labelled modifiers and
Advantage sources: **implemented**. C4, the four level-five demonstration characters (Champion
Fighter, Thief Rogue, Life Domain Cleric, Evoker Wizard) as content built from SRD options and
checked against hand-calculated values, are selectable in the development scenario.
The C5 plan was reviewed on PR 49. C5a, a read-only character sheet in the play
panel built only from the existing derivations (final statistics with their parts, proficiencies
and sources, attacks, equipment and load, every feature with its automation status, resource and
spell slot maxima, spells): **implemented**; plain layout, visual design stays with the UI track.
C5a+, a development-only character gallery page (`characters.html`) showing every built public
character: **implemented**. C5b, current Hit Points, spell slots and limited uses that players
record and correct themselves (honor system, owner decision C5-2), validated by the session
against the derived limits, saved, replayed and shown to the table (ADR 0032, protocol 15),
is **implemented**. C5c gives Aldric read-only character information. Requests for sheet advice
use private delivery. C5d uses the slice’s per-slot eligibility and pre-game choice command
(#95 step S3, ADR 0033). Saves keep each player’s choice. The Old Crypt keeps Wren and
The Ratcatcher defaults to Tamsin with four level 3 options. The four level 5 choices are
approved for future Traditions integration.
Phase 6 itself stays planned and in its place in the sequence.

Independent audit of phases 1 and 2 (2026-12-15): GO for phase 3 with conditions; see
`docs/audits/2026-12-15-phase-1-2-architecture-audit.md`.

## Phase 3 prerequisites and order (owner-approved 2026-12-15)

The owner approved the audit's findings. Each audit finding is scheduled here; nothing below is
implemented unless it says so.

| Finding         | What                                                                                                                               | When                                                                               | Status                                           |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------ |
| F1, F2, F3, F10 | Persisted issuer-scoped command ledger with result replay; GM issuer; atomic batches                                               | Before phase 3                                                                     | **Implemented** in PR 3 (ADR 0018)               |
| F4              | Asynchronous adjudication: GM attention, shared action queue, revisions, preconditions                                             | ADR now; session side first in phase 3, before orchestrator code                   | Session side **implemented**                     |
| F5, F6          | Server commit journal, acknowledge after durable commit, recovery, invariant check, spend ledger                                   | ADR now; built with the phase 3 server foundation, before any paid call            | **Implemented** (durable spend ledger in step 4) |
| Owner review    | Player-initiated rolls (virtual and manual entry), presentation stage, journal position, long-term idempotency, AI execution paths | Phase 3                                                                            | Session side **implemented**                     |
| F7              | Per-recipient event projection                                                                                                     | Early phase 3, before the first command that moves or changes a non-party creature | **Implemented**                                  |
| F8              | Knowledge holders (party and character)                                                                                            | Early phase 3, before the first discovery or private-narration consequence         | **Implemented**                                  |
| F9              | Several locations per player in the projection                                                                                     | Phase 4. Phase 3 AI context is keyed to the acting character and its location      | **Implemented** (#117, ADR 0036)                 |
| F11             | Rejections must not reveal hidden blockers                                                                                         | With line of sight (rules engine, phase 6 or 7)                                    | Planned                                          |
| F12             | Missing tests                                                                                                                      | With each fix; the list of tests still missing is in `docs/TESTING.md`             | Mostly done (PR 3, phase 3 step 1)               |

Phase 3 order of work:

1. **Done (session side).** Session side of ADR 0016: command classes, GM attention, shared action queue, adjudication
   records, entity and presence revisions, preconditions, lifecycle with the separate roll stage
   and the presentation stage, participation windows, system issuer for timeouts, automatic rolls
   and disconnects, the adjudication watermark; ADR 0019 roll input (`resolveRoll`, Roll button and
   manual dice entry with keyboard input); scenarios S1 to S23 as tests, with a scripted mock
   orchestrator. Knowledge holders (F8) and per-recipient event projection (F7) land here too, before
   any consequence that needs them. The client UI and S21 and S22 followed in step 3.
2. **Done.** `apps/server` with WebSocket transport, the commit journal, recovery and `checkInvariants`
   (ADR 0017), with kill-and-recover tests. `pnpm game-server` hosts one session; the client still
   plays locally until its WebSocket transport lands.
3. **Done (mock GM and local play).** `packages/gm`: context retrieval keyed to the acting character, committed checks, separate
   adjudication and narration contexts, streamed narration with pacing and host skip, the mock
   provider, execution paths A to E behind the same commands, the spend ledger with reservations,
   unknown outcomes and all limits. Plus the local play UI (action entry with suggested kind and
   target, clarification answers, Roll button and manual dice entry, streamed narration log,
   objective, journal, character card, host skip, New game) and `pnpm bench:gm`.
4. **Implemented; live playtesting started 2026-12-15.** The Claude provider for Haiku 5.5 and Sonnet 5.5
   on the server (ADR 0021): prices required in configuration, reservations bounding the whole
   request, a durable server-wide spend ledger, streamed narration, per-request tokens, cost, time
   to first token and total time, a free preflight, the client's WebSocket transport with a model
   picker and spend display, `pnpm play` / `pnpm play:live`, and the live benchmark behind
   `--live --confirm-spend` with an offline cost estimate. Setup: `docs/LIVE_AI_SETUP.md`.
   The owner authorized USD 10 and signed in on their PC (2026-12-15). The first Haiku playtest
   found integration bugs (fixed in PR 9: refused requests retried unbilled, model preconditions
   validated) and gameplay issues (fixed next: a `talk` intent and conversation-aware suggestion,
   the recent conversation in GM contexts, NPC replies as direct speech, no dice or trust for
   routine talk; see `docs/AI_GM_SPEC.md`, "Conversation and intent labels"). A second Haiku
   playtest found more (a found door treated as open, the GM losing track of the room, room
   questions sent to the NPC, rolls hidden, retries blaming the player); fixed next, protocol
   version 6 (`docs/AI_GM_SPEC.md`, "Grounding, authored interactions and retries").
   The current playtest scope is Aldric on live Haiku only.
5. **In progress (ADR 0024, accepted 2026-12-15): first authored module, text only.** The pilot
   module The Ratcatcher becomes the phase 3 playtest scenario; the Old Crypt stays as the
   automated regression scenario and technical reference (owner, 2026-12-15). Generic engine work
   in ADR 0024 order, one independently reviewed PR each, every one tested on neutral fixtures:
   - R1 the module format ADR and `docs/ADVENTURE_AUTHORING.md` (**done**, PR 16);
   - R2 declared state, conditions, several objectives and endings (**done**, PR 18; protocol 8);
   - R3 authored interactions, tool checks, concealed features and containers (**done**, PR 20;
     protocol 9);
   - R4a NPC knowledge, `tell`, and possessions read from the ownership record in every context
     (**done**, PR 23; protocol 10);
   - R4b room-scoped GM context with a budget, the cached adventure primer, the `contextRichness`
     setting, conditional room lines, room GM notes and `searchFinds`, `authoringGap` reporting
     and server diagnostics, plus four live playtest corrections (dialogue presentation, ownership
     in prose, keys settle locks, disclosure) (**done**, PR 25; protocol unchanged). Disclosure
     conditions for NPC topics (`about`, `shareWhen`, `guarded`) are **implemented** (task #74,
     merged in PR 83; protocol unchanged);
   - R4b corrections from live play: requests made in dialogue (purpose is the aim, not the
     delivery), null read as an absent optional field, unreadable-answer diagnostics, a key
     holder's lock outside the room in context, one clarification when every answer is invalid
     (**implemented**, awaiting independent review; protocol unchanged);
   - R5 disguised creatures: a placement `disguise` seen through by an ordinary secret; every
     player-facing surface uses the disguise until then (**done**, PR 36; protocol 11);
   - R6 escort, an engine category for willing NPCs that also covers a simplified solo companion
     (permanent companions stay in phase 8): `escort` and `end-escort` under every GM, placement
     `escort` settings (`willingWhen`, `restrainedWhen`), following by legal steps along known
     ways, left behind when blocked, interactions that start an escort for the actor
     (**done**, PR 39; protocol 12);
   - R7 the module layout and loader (split files), handouts in the journal once their secret is
     known, the server's private content root (`--content-private`, or `content-private/`), no adventure content read by the
     client (titles in `server-info`, miniatures in creature views), the adventure picker under
     New game, and `pnpm check:bundle` (**done**, PR 43; protocol 13). Task #87 (playtest
     corrections): a handout's text opens on first reveal, each viewer's journal lists a secret
     once, narration does not repeat a clue an NPC just said, and exits are plain sentences
     (**done**, task #87; no protocol change);
   - R8 the module content (manuscript v1.1) and walkthrough tests, kept in the private content
     repository (**done**; merged into this repository under `content-private/` on 2026-12-17,
     ADR 0024 §6 amendment). Engine side: the level 3 test character
     Tamsin Reed (`content/creatures/test-rogue.json`, public template; **done**, PR 46) and three
     fixes the module's review found (protocol 14):
     lore `foundOn` an object needs access to it (never through a shut container), reach and
     discovery follow custody, and NPC departure (`departsWhen`) that persists (**done**, PR 50;
     the module is merged in the private repository). Engine PR A, from the playtest readiness
     review: an escorted NPC is its leader's ally for movement (SRD 5.2.1 p. 14), the same in the
     client preview and session validation; mechanism rulings use the aimed object, or one that
     the words name, within reach; the mock GM repeats a heard topic with no check or event
     (**implemented**, awaiting independent review; the private engine pin is not yet moved);
   - R9 the probe set comparing `full` and `lean` context on identical mechanics, a separate
     evaluation from the playtests; it also measures the prompt simplification, the lighter
     check answers (tier A merged in PR 33; tier B proposed in ADR 0030) and the compact answer format experiment, per
     `docs/GM_EVALUATION_PLAN.md`. For the context arm the offline preparation is
     **implemented** (issue #72: probe sets, paired runner, scoring, blind rubric, cost estimate,
     `pnpm eval:gm`); #72 stays on hold. Only live Haiku with Aldric can supply GM evidence.

   Scope (owner decision D4): one player with a new level 3 test character (thieves' tools, no
   darkvision; Wren stays with the Old Crypt), no combat (violence is ruled as a bounded
   complication), no in-game clock, one flattened location, handouts as text. Deferred: combat and
   encounter balance (phases 6 and 7), the clock (needs an ADR), movement between locations
   (phase 4), companion tactics (phase 8), 3D rooms, multiplayer rows (phase 12). No paid calls
   are planned; any live run needs a new authorization.

Phase 5 adds physical virtual dice as another way to make a virtual roll; manual entry stays.

No paid API usage until the owner authorizes it; no test or CI run can spend.

### Phase 3 acceptance (owner scope amended 2026-12-23)

The owner plays **The Ratcatcher** with Aldric on live Haiku for #71. Use the
fixed character and a recorded build. Check that the player can pursue the objective in
several ways, type actions, receive rulings, roll when warranted and continue in the
changed world. Record only verified Aldric-on-Haiku turns as GM evidence. No additional
profiles, model comparisons or scripted playthroughs are acceptance requirements.

The separate context evaluation (#72) stays on hold. The Old Crypt remains a technical
fixture for testing the engine. No automated test may spend credits.

Not in phase 3: the full character system, combat, an in-game clock, more environments, movement
between locations, permanent companions.

Old Crypt status: **playable with the mock GM** in local play (`pnpm dev`) and with live models
through the server (`pnpm play:live`); verified end to end in a browser (2026-12-15).

---

## Completion report: first playable milestone (2026-12-15)

### 1. What was implemented

- **Workspace and tooling:** pnpm monorepo, strict TypeScript, ESLint (type-aware),
  dependency-cruiser boundary rules, Prettier, Vitest, Vite, a GitHub Actions workflow, and one
  `pnpm check` command for all of it.
- **Headless core:** `core` (ids, seeded RNG, fixed-point units at 120 per foot, terminology),
  `rules` (sizes, grid movement, campaign settings, ruling categories, provenance tags), `spatial`
  (maps with edge walls, doorways and secret doors, A\* pathfinding, region visibility,
  occupancy), `content` (Zod schemas and cross-reference validation), `protocol` (commands, events,
  player views, wire messages).
- **Authoritative session:** commands `SelectGameMaster`, `ChangeCampaignSettings`,
  `MoveCharacter`; events with audiences; pure reducers; per-player projections; idempotent command
  ids; save and restore with validation; a session host that speaks the protocol.
- **Content:** five full GM profiles (Magnus default, Seraphina, Aldric, Grimble, Morvane) with
  traits, settings, voice notes, sample dialogue, procedural avatars and example rulings for two
  comparison scenarios; the Old Crypt test map (8 regions including a secret vault); a test
  adventurer and a placeholder enemy.
- **3D scene:** procedural tavern with a flickering hearth, gaming table, enchanted GM chair with
  runes in the GM's colour, seated GM avatar built from profile data, board with instanced floors
  and walls, miniatures with faction bases, contextual grid, hover and path preview.
- **Desktop:** GM selection screen, slim HUD, help panel, tooltips, notices, perf overlay, orbit
  camera, click to select and move, keyboard board controls (rotate, zoom, slide, reset).
- **WebXR:** Enter VR when supported, seated pose at the foot of the table, controller detection
  and logging, controller rays, trigger to select or move, squeeze to cancel, in-VR perf panel.
- **Docs:** README, ARCHITECTURE, GAME_DESIGN, ROADMAP, RULES_COVERAGE, AI_GM_SPEC, GM_PROFILES,
  MULTIPLAYER, PERFORMANCE_BUDGET, ASSET_LICENSES, TESTING, and 15 ADRs. PROJECT_VISION.md keeps
  the original vision with GM terminology and an appendix of approved amendments.

### 2. How to run it

```sh
pnpm install
pnpm dev      # open http://localhost:5173
```

Choose a GM, click the adventurer, click a floor cell. The Help button in the HUD lists the keys.
`pnpm build` produces a static site in `apps/client/dist` that can be served from any folder.

### 3. How to test on Meta Quest

Not yet done on hardware. Steps and a checklist are in `docs/TESTING.md`: enable developer mode,
`pnpm dev`, `adb reverse tcp:5173 tcp:5173`, open `http://localhost:5173` in the Quest Browser,
Enter VR. The emulator path (`?xr-emulator`) was verified in headless Chromium: the session starts
and both Quest 3 controllers connect.

### 4. Current architecture

See `docs/ARCHITECTURE.md`. In short: the client wires rendering, input and UI to a `GameClient`
that talks protocol messages to a session host. In this milestone the host runs in the browser
(`apps/client/src/local/`, the only module allowed to import the session); from phase 3 it runs on
a server. Six headless packages hold all game logic; boundaries are enforced in lint.

### 5. Test results

- `pnpm check` passes: typecheck (11 projects), ESLint, boundaries (132 modules, 381
  dependencies, no violations), Prettier, content validation (5 GMs, 2 scenarios, 2 creatures,
  1 adventure), **81 tests in 13 files**, production build.
- Boundary rules verified by planting forbidden imports (a Node built-in in `rules`, session in the
  client outside `local/`, a test fixture in `src/`, an undeclared npm package in `core`); each
  was rejected.
- Browser smoke test (Playwright, headless Chromium): GM selection, playing as Magnus, moving the
  hero to the corridor (authoritative position updated, guard room revealed), perf overlay, board
  rotation and zoom. No console errors.
- WebXR emulator test: session started, two tracked-pointer controllers connected.
- GitHub Actions ran `pnpm check` on the pushed branch and passed.
- Build: 212 kB app JS and 574 kB three.js chunk (68 kB and 142 kB gzipped). Desktop scene: 17
  draw calls, about 10,600 triangles, 0 textures.

### 6. Known limitations

- No headset testing yet; nothing about comfort, scale or frame rate on Quest is known.
- In VR the GM can't be chosen and the board can't be rotated, zoomed or moved.
- Visibility is by room, not line of sight. (Doors have since become objects with states, ADR
  0023, and are drawn on the board, task #90.) No difficult terrain, elevation or speed limit per turn.
- Several Tiny creatures can't share a cell. The size-difference exception for moving through
  hostile creatures is missing.
- Local mode bundles all content, secrets included, into the client. Map width and height reach
  clients even before the whole map is revealed.
- Campaign settings can be changed by command but have no editing UI yet.
- Grid movement and size rules still need a final check against the official SRD 5.2.1 text.

### 7. Remaining architectural risks

1. **Content secrecy split.** Public and secret content must be separated at build time before any
   build leaves the development team. The schema split is not designed in detail yet.
2. **Line of sight** will replace region visibility and touches knowledge, projection and
   rendering. The audience and projection model should hold, but it is untested at that grain.
3. **Quest performance and scale** are unmeasured. Current numbers are small, but dice physics,
   many miniatures and first person are where budgets will be tested.
4. **AI latency and cost** are unknown until the phase 3 benchmark. The two-call design
   (adjudicate, then narrate) doubles round trips on creative actions.
5. **Dice without relabelling** (choosing initial orientation from a pre-simulation) works on
   desktop (D1 prototype: 0 mismatches in 10,000 throws, ADR 0025) and is unmeasured on Quest.
6. **Save growth.** Saves carry the full event log; long campaigns will need checkpoints and log
   compaction.
7. **Toolchain pin.** TypeScript is held at 6.0.3 until typescript-eslint supports newer versions.

### 8. Original milestone recommendation (historical)

1. Owner runs the headset checklist in `docs/TESTING.md` (about 15 minutes) and a fresh Claude
   session audits the repository against the vision, as planned.
2. Then **phase 3, text-only AI GM slice** (owner's guidance: Opus 5.5 high): `apps/server` with
   WebSocket transport and the same session host; `packages/gm` with context retrieval, committed
   checks, separate adjudication and narration contexts, mock provider by default, Anthropic
   provider behind owner-supplied credentials, configurable spending limits; plain (non-3D) rolls;
   live Aldric on Haiku only with the owner's authorization.

## Items and ownership (recommendation, 2026-12-16)

The project vision gives every character an inventory and equipment, owned by the server. What
exists now (ADR 0023, ADR 0024 R4a): one ownership record for authored items, objects' `carriedBy`
and key holders, changed only by `custody` consequences, read by every GM and narration context
and remembered by the party as handovers. Player characters, NPCs and monsters already share it.
Missing, with where each belongs:

- **Phase 6, rules engine core:** item definitions in content (SRD 5.2.1 equipment with weight,
  cost and properties), item instances with ids and quantities (coins, arrows), equipped slots and
  attunement, encumbrance, and a character's starting equipment. Instances extend the record above
  rather than replace it: an authored object becomes one kind of instance.
- **Phase 7, encounters:** loot on defeated creatures, dropping and picking up in combat, ammunition
  use. Monsters hold items through the same record.
- **Phase 8, full GM:** trading and prices as consequences (custody plus coins), gifts and
  rewards with NPC memory, companions' own inventories.
- **Phase 11, polish:** the inventory and equipment panels in the vision's interface list.

Approved 2026-12-16: the optional `npc.carrying` field, and unseen NPC possessions kept to
authorized adjudication contexts. Left for later, as recorded here. Decisions for the owner when
phase 6 is planned: whether item instances replace `carriedBy` and
`keys` in saves (with a migration) or sit beside them; whether keys become ordinary items; and how
much of an NPC's unseen inventory a GM context may list.
