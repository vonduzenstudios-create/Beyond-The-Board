# Testing

**Owner rule, 2026-12-23.** Only Aldric on live Claude Haiku is in scope. Disregard all
offline GM output and comparisons with other profiles or models. Without verified live
Aldric-on-Haiku evidence, GM behavior is unverified. See [Appendix A](../PROJECT_VISION.md).
Automated checks cover software behavior only. A scripted client can verify controls,
rendering, transport and state transitions. Never report its GM replies as findings.

## Automated checks

`pnpm check` runs, in order: type checking for every package and the tools, ESLint, the package
boundary check (dependency-cruiser), Prettier, content validation, the Vitest suite, the
production build, and the client-build guard. GitHub Actions runs the same command on every push and pull request.

| Command                 | What it covers                                                           |
| ----------------------- | ------------------------------------------------------------------------ |
| `pnpm typecheck`        | `tsc --noEmit` per package; headless packages have no DOM or Node types  |
| `pnpm lint`             | ESLint (type-aware) and `pnpm lint:boundaries`                           |
| `pnpm format:check`     | Prettier                                                                 |
| `pnpm validate:content` | `content/` (and `content-private/` if present) against schemas and refs  |
| `pnpm test`             | Vitest, all in Node                                                      |
| `pnpm test:content`     | `content-private/tests`: the server-only modules' walkthroughs (mock GM) |
| `pnpm build`            | Vite production build of `apps/client`                                   |
| `pnpm check:bundle`     | No private content in the build (ADR 0024 §6): canary and private texts  |

### What the tests cover

- `core`: seeded RNG determinism and range, unit conversions.
- `rules`: sizes, campaign settings resolution, dice (`dice.test.ts`: advantage 8 and 17 with +5
  is 22, disadvantage, mixed and percentile terms, identical results whatever the dice source, no
  automatic natural 20 or 1, manual entry validation, ability modifiers, consequence bounds).
- `dice` (prototype, ADR 0025): d20 geometry and numbering (opposite faces sum to 21, balanced
  vertices), the 60 symmetry rotations, isotropic inertia, 600 planned throws (30 per result)
  each read back from the drawn orientation with independent maths, flat rest inside the tray,
  forced timeouts and a cocked pose handled by the guided settle, sliced pre-simulation, and the
  search strategy.
- `dice` full set (D3 part A, ADR 0025 addendum, `dice-set.test.ts`): for the d4, d6, d8, d10,
  d12, d20 and percentile tens die: flat convex faces at one distance from the centre, counter-
  clockwise winding, Euler's formula, size, each value once, opposite sums, the 12/24/24/10/60/60
  symmetry rotations and every face reachable from every face; reading a d4 at its top point
  (the same number upright on all three visible faces); d10 and tens die printing; every
  percentile result 1 to 100 split and read back (00 and 0 is 100); 25 physics throws per result
  per die read back from the drawn orientation with independent maths (d4 from the number at the
  highest point), flat inside the tray; a forced timeout for every result of every die, where the
  guided settle must lay the die flat on a face (a d4 on its resting face, never its point).
- `dice` group throws (D3 part B, `group.test.ts`): two d20s for every tie and 80 random pairs,
  the percentile pair for every result 1 to 100, and a d4 with a d6 for every pair; each die read
  back from its drawn orientation, flat inside the tray, and the dice never overlapping (their
  inscribed spheres stay apart at every step); dice start apart, from their thrown poses. Forced
  timeouts (two d20s stopped one above the other, and thrown d20 and percentile pairs) check the
  joint guided settle: every die flat at its true height showing its result, the dice ending
  clear of each other and never overlapping on the way. `apps/client` `group-roll.test.ts`:
  Advantage keeps the higher and Disadvantage the lower for every pair (through the rules
  package), ties count either die, percentile 00 and 0 is 100, and the pairs a Run check throws
  cover every kept result, ties and both sides.
- `dice` gestures (D2, ADR 0026): release velocity in 16 directions, jitter smoothing, still and
  sparse input, stopped flicks; gentle drops, flick strength and roll direction, absurd speeds
  capped and the release kept inside the tray; the same gesture gives the same path for any result;
  480 gesture throws over all 20 results. `apps/client` `pointer-throw.test.ts`: grabbing only the
  die with the main button, camera events stopped only on a grab, capture, release samples,
  the grab offset (a still grab moves nothing), other pointers ignored, coalesced and out-of-order
  events, history limit, and every cancellation. `cup.test.ts`: the cup drops straight over the
  die and is ready for release only once covered at the release point. `tray-projection.test.ts`:
  a finite, smooth pointer mapping over the camera's whole permitted range.
- `spatial`: map building and walls, pathfinding (walls, corners, occupancy, budgets), visibility.
- `content`: bundle loading, duplicate ids, cross-references, bad placements, objects, secrets,
  NPC data and the objective.
- `protocol`: message encoding and rejection of malformed messages.
- `session`: every command handler, projection with no hidden data, save and restore, and the
  two-simulated-client integration test (`two-clients.test.ts`). Every session test runs
  `checkInvariants` after each command. Audit regression tests:
  - `command-ledger.test.ts` (F1, F2): a resend after save and restore is not applied twice;
    accepted and rejected outcomes are replayed, a rejection even after the state changed; reuse
    of an id with a different payload is refused; ids are scoped per player and for the GM; the
    per-issuer bound; ledgers that contradict their state are refused; older saves migrate.
  - `issuers.test.ts` (F3): GM authority is independent of being the host, needs a selected GM,
    and cannot issue player commands.
  - `atomicity.test.ts` (F10): a reducer failure on the second event of a command commits nothing
    and records nothing; the host answers `internal-error` and keeps serving.
  - `two-clients.test.ts` (F12) mixes seeded steps, grid moves, host settings and invalid
    commands. After each submission it checks both recipients, state invariants and replay,
    including the command ledger. A mid-run save and restore exercises retries of both
    accepted and rejected commands. A player cannot claim GM authority or see another
    player's command ID.
  - `adjudication.test.ts`: ADR 0016 scenarios S1 to S20 and S23 with a scripted GM. S6: in every
    phase (pending, clarifying, awaiting-roll, rolled, presenting, narrated, free) another player's
    resync is answered at once. While the GM holds attention, movement is refused immediately.
    See `step-character.test.ts` and `travel.test.ts` for the movement freeze (ADR 0016).
    The scenarios cover the guard and the queue, stale answers, free exploration,
    cancellation and replacement, assistance, the player's roll, double rolls, manual
    entry, automatic rolls on timeout and disconnect, change after the roll, presentation (host
    skip, silent clients, failed narration), timeouts, unanswered clarifications, duplicate GM
    answers, the watermark, invalid output and retries.
  - `knowledge-and-rulings.test.ts` (F8 and rulings): secret doors found by search, discoveries
    nothing could reveal, NPCs telling secrets, private lore following its character, NPC memory,
    renames, forbidden categories, attitude limits by leniency, engine preconditions, path B,
    temporary effects, DC visibility, settings refused while the GM is busy.
  - `review-findings.test.ts` (independent review of PR 5): participation rulings once only,
    within committed bounds, within the window and the asking attempt, never for assistance; a
    clarification answer invalidates the attempt that asked; narration committed after a skip;
    stale notices without hidden creatures; a refused timer still fires later.
  - `host-and-durability.test.ts` (F6, F7, ADR 0017 session side): queued then final results on
    the wire, narration streamed only to its holders, disconnect grace, timers on tick, hidden NPC
    changes never reach clients, other players' queued commands hidden, replay of committed batches
    rebuilds identical state and ledger, prepared submissions refused after another commit,
    corrupted saves refused with every violation, a save in the middle of an adjudication, version
    2 saves migrate; after a restart, a player who never reconnects is rolled for once the grace
    period passes.
- `gm` (mock provider, virtual clock; no network, no keys, no cost):
  - `playtest.test.ts`: the acceptance scenario end to end. Winning the warden over (his key, then
    the vault on a second ask), winning by searching the shrine and forcing the reliquary, the five
    GMs' different voices for the same action and roll (Aldric shows the DC, Morvane never does),
    one clarification then a ruling, a locked door explained without a roll, violence declined
    except by Morvane, a friendly warden answering without a roll.
  - `orchestrator.test.ts`: execution paths A, B and C and C's fallback when a consequence did not
    apply, S21 and S22 (crash with an open reservation: unknown outcome, never resent; recorded
    response reused), S16 and S23, giving up after the attempt limit, stage timeout with a late
    answer settled, spend refusal, secrets kept out of narration contexts.
  - `spend.test.ts`: reserve, settle, release, every limit, warnings, recovery to unknown.
  - `benchmark.test.ts`: the harness runs all scenarios for all GMs and paths.
- `ui`: `play.test.ts` (guessing the kind of action and target, declaring, blocking while the GM
  considers your action, manual dice validated with the session's rule and sent raw, streamed
  narration replaced by the chronicle); GM selection.
- Benchmarks and R9 tooling are documented in `docs/GM_EVALUATION_PLAN.md`. The offline
  runner cannot evaluate Aldric. Live evaluation is on hold and tests never make paid calls.
- Still missing are tests for hidden blockers once line of sight lands (F11).
- `server` (ADR 0017 journal and recovery):
  - `journal.test.ts`: ledger-only entries read in journal position order; a torn final entry, a
    damaged last line or zero padding is discarded; a checksummed last line that fails to parse or
    fails the schema, a corrupt entry before the last, a gap, a repeat or another session's entry
    stops recovery; entries are validated on write.
  - `recovery.test.ts`: rejections between accepted commands recovered at their own journal
    positions and still answered as rejections after recovery; all batches of a submission that
    releases a queued action in one entry; snapshots and segment rotation; torn entry cut off and
    appending resumes; invariant-breaking snapshots refused with every violation; a session open in
    another process refused, a stopped process's lock taken over. Kill-and-recover at each commit point with an injected file fault:
    failure before the append (not acknowledged, not recovered, session halted); written but not
    flushed and lost (absent) or kept by the OS (present once, resend answered from the ledger);
    flushed but not acknowledged (present, resend replayed); every acknowledged command survives.
  - `server.test.ts`: WebSocket welcome, acknowledgement and per-player updates, replayed results,
    malformed and binary messages, unknown players, other paths and foreign origins refused, the
    same state after a restart, a journal write failure pausing the session without acknowledging
    or broadcasting, and a server refusing to start on a bad journal.
  - `kill.test.ts`: the real server process (`pnpm game-server`) killed with SIGKILL after
    acknowledging an accepted and a rejected command; the restarted process recovers both and
    answers resends from the ledger.
- `server` GM (ADR 0021), all against `FakeApi`, a `fetch` stand-in for the Claude API (no network,
  no credential, no cost):
  - `anthropic-provider.test.ts`: requests built from configuration (cached system blocks,
    thinking per model, structured outputs, streaming); usage, time to first token and stop
    reason; narration streamed in pieces; refusals; every API error a possibly billed outcome; the
    prompted-JSON fallback when a schema is refused; every reservation at least the request's bytes
    plus overhead at the dearest rate plus `max_tokens`, and within the per-request limit; the free
    preflight passing, and failing closed on a count above the bound or a refused credential.
  - `config.test.ts`: the checked-in configuration; missing, zero or misspelt prices and unknown
    default profiles refused; output schemas use only keywords the API accepts.
  - `spend-store.test.ts`: the durable ledger keeps reservations and settlements (with timings)
    across restarts and sessions; a crash leaves an unknown outcome counted in full; a torn final
    entry dropped, a corrupt one refused; one process at a time.
  - `server-gm.test.ts`: `server-info` on connect, model switching by the host only, unavailable
    models refused with the picker put back, New game for everyone with the old session kept.
  - `estimate.test.ts`: the offline estimate prices every recorded request below its worst case.
- `rendering`: board transform clamping and fit-to-table scale.
- `ui`: the GM selection view-model.

Tests run with `ANTHROPIC_API_KEY` set to an empty string. No test may call a paid API.

Not covered by automated tests yet: three.js scene construction, DOM components, input adapters.
These are checked by the browser smoke test below.

### Difficult terrain (#259)

GitHub runs route, floor split, projection, miniature drag, rendering and session tests.
During combat the amber hatch marks follow the tactical grid. Hover a marked square
to compare the route cost with movement remaining. Check that a detour can save movement
and that the turn budget survives reconnect. Outside a fight check the same floor with
free walking. No check requires a GM call.

### Ammunition (#270)

Use the combat and equipment suites. Check last-shot damage across a reload,
spending on misses, an unfired and a triggered readied attack, empty-quiver
buttons, the one-minute search and stale or unauthorized commands.

### Equipment changes (#268)

Neutral character tests check armor, two distinct shields, unauthorized and stale
requests, load, speed, casting, a replay from a character without stored gear,
and a round trip with runtime items. The desktop test verifies the button for
a worn piece addresses the correct instance after grouping the list.

### Initiative (#278)

Compare an ordinary roll, a trained Champion and a caster in untrained armor.
Test which die is kept, numerical bonuses, the rejection of a single die for a
two-die request and replay of an outstanding Initiative roll. Opposing sources
leave one die, with both reasons visible. Stealth penalties alone have no effect.

### Champion Improved Critical (#276)

Check an ordinary Fighter and a Champion on the same kept 19. Verify weapon
damage and replay from the pending roll, unarmed flat damage, spell exclusion,
and whether the automatic Shield reaction could prevent the hit.

### Event review (#274)

The host opens Journal and selects Event review. The desktop suite exercises
filters, older entries, a refreshed view, an empty record and the loss of host
access. Check that private and unfinished entries are absent and that no command
is submitted or draft changed.

### Corner targeting (#272)

A large target has a near corner and an open square farther away. Repeat the
Touch spell and Help action with the near corner open and blocked. The longer
path stays clear in both cases. When the corner is blocked the refusal must
leave the turn, resources and event sequence intact.

### Weapon paths (#266)

The session tests compare attack options to a refused command through a wall, separate
range from cover and keep target hints off other players' views. Desktop tests check a
blocked shot next to a clear shot in the tracker, attack list and typed declaration.
Older projections continue to work with the distance hint alone.

### Thunderwave preview (#264)

Neutral tests check the board cells, included allies, blocked paths, a fallen ally,
an empty direction and one save per target. The desktop tests separate selecting a
direction from casting. The overlay clears on board changes and does not interfere
with movement previews. Chat targeting continues to use the same direction command.

### Automated weapon choice (#263)

Neutral combat tests cover a mixed loadout, melee within reach, ties between targets,
shots beyond normal range, moving into range and choosing a legal attack square around
a wall. Spatial tests cover a shared weighted search with stopping and cost limits.

### Death saves (#261)

GitHub runs the rules, session and desktop component tests for zero HP. Check the
character's successes and failures in First aid, the cost of an adjacent ally's attempt,
and the saved result after reconnect. Test post-combat recovery separately. Confirm
elapsed time only when it has passed at the table. Tests use neutral data.

## Browser smoke test (desktop)

1. `pnpm dev` and open http://localhost:5173.
2. Use Aldric for the desktop controls check. A scripted session is no evidence of GM quality.
3. The tavern appears with the GM seated at the head of the table and the crypt on the board.
4. Click the adventurer, hover a lit floor cell (a green path appears; red means unreachable), and
   click to move. The miniature walks the path and new rooms are revealed as you enter them.
5. Q/E rotate the board, -/= zoom, arrow keys slide, R resets, G toggles the grid, F2 shows the
   perf overlay, Esc or right click cancels. Drag to orbit the camera; scroll to zoom.
6. In the browser console (development only), `btbDev.state()` shows the authoritative state and
   `btbDev.save()` returns a save file.

This flow was run with Playwright and headless Chromium on 2026-12-15 and passed.

## Character gallery (development page, C5a+)

A development-only page that shows the read-only sheet of every public character built from SRD
options (the four C4 demonstration characters and Tamsin). It is not part of the game and starts
no session.

- Locally: `pnpm dev`, then open http://localhost:5173/characters.html.
- Hosted, once merged to `main`:
  https://vonduzenstudios-create.github.io/Beyond-The-Board/characters.html.

Open a section to see its rows; hover a total (Armor Class, Hit Point maximum, Initiative, attack
bonus, spell save DC) to see its parts and their provenance. The same sheet opens in play from the
character drawer of the play panel.

## Door preview (playtest aid, task #90)

The game itself (renderer, session, offline mock Game Master) on a neutral fixture of a few rooms:
one clear door, two matching doors, a door behind fallen rubble, and a hidden door in the first
room. It never talks to the game server, holds no other adventure and spends nothing. The fixture
lives in `apps/client/src/dev/door-preview/` and is not part of the game bundle.

- Locally: `pnpm dev`, then open http://localhost:5173/door-preview.html.
- Hosted, once merged to `main`:
  https://vonduzenstudios-create.github.io/Beyond-The-Board/door-preview.html.

What to try: choose a GM, point at the oak door (it is named), click it (its chip lights up),
then type "I open the door". With the approach from task #86 the miniature walks up and the door
swings open away from it. In the next room, "open the door" between the two matching doors should
ask which; the door behind the rubble cannot be reached; searching the scuff marks by the hall's
north wall finds the hidden door, which only then appears. Rotate (Q, E), zoom and orbit freely:
the preview frames the rooms once at the start and never moves your view again.

`node apps/client/e2e/door-preview.e2e.mjs [base-url] [screenshot-folder]` drives the same route
in headless Chromium (needs Playwright; not part of `pnpm check`). It expects task #86's
approach: before that merges the walking and opening checks fail by design.

## Dice lab (development prototype, D1 to D3)

A development-only page for the physical dice prototype (ADR 0025). It is not part of the game.
The **Roll** menu picks one die, two d20s with Advantage or Disadvantage, or the percentile pair;
for one die the **Die** menu picks the d4, d6, d8, d10, d12, d20 or percentile tens die (between
rolls only). With two d20s a gold ring marks the die that counts (both on a tie).
A d4 is read at its top point; a d10's 0 is shown as "0 (10)"; the tens die is ivory.

- Locally: `pnpm dev`, then open http://localhost:5173/dice-lab.html.
- Hosted, once merged to `main`:
  https://vonduzenstudios-create.github.io/Beyond-The-Board/dice-lab.html (also opens in the Quest
  Browser, which is how to get the first headset timings).

What to try: pick a target (or Random), then click and hold the die. A cup covers it; move the
mouse to carry it and let go to throw. Hold still before letting go for a gentle drop, or flick for
an energetic throw, in any direction. Esc (or switching away) puts the die down without a throw;
dragging empty space still orbits the camera. **Throw** or Space throws a random throw. The panel shows the requested
result, the face detected on top of the drawn die, and whether they match; the close-up in the
corner shows the top face from above. Slow the playback to ¼× to watch the tumble. Switch
**Matching** to "search nudged throws (experimental)" to see throws that land on the result with
no rotation; Run check then also reports how often search fell back to a rotation.
**Run check** plans 200 to 5,000 throws in the browser and reports matches, fallbacks and
pre-simulation timing for that device.

The panel also shows how each roll was thrown (button, gentle drop, or speed in m/s, "capped" when
the flick was faster than the limit) and the time from release to the first frame showing the die.

Browser interaction check (D2): with `pnpm build` and `pnpm preview` running, `node
apps/client/e2e/dice-lab.e2e.mjs` drives the lab in headless Chromium: gentle drop, flicks in eight
directions, an extreme flick, all 20 results by mouse, a grab attempt on a rolling die, Escape and
lost focus, camera orbit on empty space, no camera movement while carrying, and the Throw button
and Space. Concealment is checked frame by frame from a per-frame log of the cup and the die
(`diceLab.startFrameLog`): immediate clicks, releases during pickup, fast flicks within one frame
and across frames, releases between animation frames and slow carries, each checking that a
visible die never moves or turns before playback, that the die is hidden once covered and on the
frame before playback, and that it first appears inside the cup. Still pickups with Escape, and
throws, are repeated at six camera positions besides the default, including the nearest zoom at 45 degrees and at
the flattest angle, and with the follow camera still converging at shallow angles. It needs Playwright (present in the cloud development environment, not a
repository dependency) and is not part of `pnpm check`. D3 adds every result of every other die
thrown with the cup, with the same frame-by-frame concealment checks, plus a Throw button roll per
die, with the Die menu locked while a roll plays. D3 part B adds two d20s with Advantage and
Disadvantage (ties included) and the percentile pair by cup and button, checking frame by frame
that the other die fades out without moving and first appears inside the cup, the kept-die
marker, and Run check for each (200 rolls, 0 mismatches, every result of the roll coming up);
the controls stay locked while a check runs, also one started mid-roll. 369 of 369 checks passed
on 2026-12-17.

Handout reader check (task #87): with `pnpm build` and `pnpm preview` running, `node
apps/client/e2e/handouts.e2e.mjs` drives the development page `handouts.html` (made-up views, no
adventure content) in headless Chromium: nothing opens on a first view or on a reload with a known
handout; a first reveal brings the text into view while the focus stays in the field being typed
in, and is announced politely; Escape while typing leaves it; a reconnect or a change of scope
(a private note becoming the party's) does not reopen it; Escape inside the panel puts it away and
gives the focus back; Read reopens a known handout with the focus, and Escape returns the focus to
that button; several reveals queue with Next and Close all; on a 420 px wide screen the panel fits
above the play panel. Like the dice check it needs Playwright and is not part of `pnpm check`.

`pnpm bench:dice` runs the same check in Node (10,000 d20 throws by default; `--die d4` and so on for another die; `--throws`, `--search`,
`--resim` change the counts) and exits non-zero on any mismatch. On 2026-12-15 the lab was driven
with Playwright and headless Chromium: 5,000 throws, 0 mismatches.

## Spoken narration (manual check)

Automated tests cover speaker identification, the queue and the settings with a fake speech engine
(`apps/client/test`). Real voices need a real browser: open the game in Chrome, Edge or Safari
with an English voice installed (Edge has the best: Aria, Jenny, Guy, Christopher), choose a GM and click **Play with ...**.

1. The GM reads the Entry Hall description in their own voice (Grimble is high and quick, Morvane
   deep and slow). **Voice settings** has a voice list for the GM and for each character in the scene (choosing
   one plays a sample), speed, pitch and volume, **Only voices stored on this device**, **Preview**
   and **Reset**. Reload: the choices are kept.
2. Talk to Old Tobin ("Hello sir, who are you?"). The GM narrates in the GM's voice and Tobin's
   quoted words come in a different, lower voice. Dice lines are shown but not read.
3. **Skip** silences the narration; **Replay** says the last narration again; sending a new action
   while it speaks cuts it off. **Voice: Off** keeps the game text only.
4. On a device with no English voice installed the panel says so and play stays text.

Browsers that block speech before a click show one notice; **Replay** works after any click.
Chromium in a container has no voices, so this is checked on a real machine, not in CI.

## WebXR in an emulator

Open http://localhost:5173/?xr-emulator (development only). This installs Meta's Immersive Web
Emulation Runtime with a Quest 3 profile. Choose a GM, then **Enter VR**. Expected console lines:

```
[xr] IWER emulator installed (Meta Quest 3 profile)
[xr] immersive-vr availability: supported
[xr] session started
[xr] input connected {index: 0, handedness: left, targetRayMode: tracked-pointer, ...}
[xr] input connected {index: 1, handedness: right, targetRayMode: tracked-pointer, ...}
```

This passed in headless Chromium on 2026-12-15. It proves the code path runs; it says nothing
about real hardware, comfort or frame rate.

## Hosted test build (GitHub Pages)

The single-page desktop check in GitHub Actions uses the candidate build
on a pull request and the deployed client on main. It opens the cellar
hatch and descends through the travel controls. After checking the
difficult terrain count, it switches to first person, reads the stair
hint and turns toward the stairs. It holds W until the upper map returns,
releases the key and checks Travel again. These checks cover movement
and projected information only. They make no assessment of Aldric.

`.github/workflows/pages.yml` runs `pnpm check` and publishes `apps/client/dist` to GitHub Pages on
every push to `main` (or by hand from the Actions tab). The build is static: the mock GM, no
server, no API keys. It lives at https://vonduzenstudios-create.github.io/Beyond-The-Board/.

The root URL starts The Ratcatcher in the browser. Allow the three 3D assets to load, then
choose **Enter the hall** to start audio. Choose a character, then Aldric. Check the four
spoken lines, matching captions, glass opening and return to the seat after 12.7 seconds.

After the full opening, after skipping with Escape and with reduced motion, check the same controls.
Left drag pans the village, the wheel zooms around the pointer and horizontal right drag turns
around the pointed landmark. Drag vertically with Shift or the right button to tilt the map.
Check that the tavern and rim stay fixed even while tilting. Home levels the map. T fits the octagon beside the play panel. F walks, and F again returns to
the same table framing. R and Reset board recenter on your character. A click should still select,
a drag should never select, and typing in the action box should leave the board alone.
With Playwright installed, run `node apps/client/e2e/portal-controls.e2e.mjs <base-url> full`
and repeat with `skip` and `reduced` to check the rendered scene and camera handoff.

Check that loading shows only the title until the hall is ready. F walks with WASD, arrows
or drag turn the view. Outside combat, move the mouse immediately after F without clicking to look.
Escape frees the cursor. Shift-click selects and a plain click resumes mouse look. F or Escape with the mouse free returns to the table. Use Replay to repeat the voice. Check reduced
motion and muting. Only Aldric is enabled for this opening (#110). Use
`?adventure=proving-grounds` for the original test dungeon.
The published adventure data can be inspected in the download. The game still reveals
discoveries through the session. No separate server or credentials are needed.

For #256, after choosing a character, open **Campaign settings**. Change the check
difficulty and DC visibility. Select a custom timer and check that an empty field or
901 seconds prevents applying. Enter 35 seconds, apply and continue with Aldric.
Reopen **Change** and check all three values. Restore the defaults and cancel to
check that nothing changed. Reopen, restore and apply to remove these three overrides.
The guest, busy state, stale drafts, persistence and replay are covered by
`campaign.test.ts` and `campaign-settings.test.ts`. In `combat.test.ts`, an edit that
arrives after another player starts a fight is refused during Initiative and on a turn.
Resending that request after combat leaves settings unchanged. A fresh edit succeeds.

For #234, enter first person with F. Approach the gap between the two long tables from
either end and walk through, brushing a stool as you enter. Turn around and come back.
Stop halfway through, switch to the table and back, and check that the figure and eye
stay in the aisle. Walk diagonally against a wall, then into a closed door. You should
slide along the wall and stop at the door. This checks movement only.

For #236, walk one five-foot square in about 0.8 seconds (about 0.45 seconds
with Shift). Step on the closed hatch and check that you stay upstairs. Open
it, step off and back onto the hatch to descend. Walk onto the first stair to
return. Try a floor click on either end too. Holding a movement key through
arrival must not send you back. The session still checks the entire route,
including the far landing and space for companions. Cross-map travel is unavailable in combat.

For #238, walk around the cask stacks in the cellar, then try walking straight
into a stack and the bin. Check the east passage and the stairs. Outside, follow
the street west past the inn to the smithy and take the western crossing. Come
back over the main bridge. Check both sides of the yard. The street grid uses
`minCol` for the column of the first character in each row so the original door,
actor and stair coordinates stay fixed.

For #245, continue north across the street above the cellar. Check that the surface
and underground positions at the same coordinates have independent obstacles. Travel
through each open connection in both directions, using both walking and **Travel**.
Verify the same door state after returning and check that a blocked landing keeps
everyone on the original map. Other buildings' interiors remain scenery.

When retiring occupied floor in a published map, list the old squares in
`formerFloor` under the previous region key. On restore, a single-square figure
on one of those squares uses the nearest free square in that region. Check
that unrelated invalid positions still fail and a save on open ground stays put.

For a new scene, optional `walkFixtures` in the world pack describe visible static furniture
by revealed region. Supply a `center` and nonnegative `halfSize` in scene metres (x, z).
An optional `radius` rounds the outside of that box. Zero extents and a positive radius
give a disc. Keep an actual floor route on the session map wherever an aisle is visible.
The player centre must stay on known floor and cross legal edges. The pack only refines
clearance and the miniature's placement inside its cell.

### Desktop slice acceptance (#95)

Use the free entry at the root URL in a fresh browser context. Record one continuous session
and take screenshots at the choices, introduction, conversation, initiative and outcome.
Keep the files local. Never use a hosted invitation or a paid provider for this check.

1. Let the welcome and captioned introduction finish. Open the character sheet and return
   to the table. Switch to first person, use E twice on a nearby door and check that the
   character stays on the same side. Return to the table.
2. Send “I look around.” Expect a room description without a check. Ask “What do I see on
   the …?” using a visible door's full name. Check that the GM describes that door and its
   current state without a roll or an interaction, even after talking to someone (#125).
   Type “I walk to the bar and ask the innkeeper about the job.” Expect **Talk**, the full
   sentence and an answer. A conditional move should stay an action for the GM. A direct
   move to a known room should show **Move**. Try “What do I see here? Then I search the
   floor.” Expect **Search** and a choice before any roll. Reply **look** for the room
   or **second** for the search. Send the other request separately.
3. Read the notice, talk to the job giver, accept the job and check the objective and party.
   Open the way down, traverse separately and walk into the encounter.
4. Check initiative, turn order, a player attack, damage, an automated turn and the outcome.
   Use **Go to** on an open passage and check the current location in Travel. A downed
   creature in the first space allows passage if there is a legal stopping place beyond it
   (#115). An exact click on the occupied space must still fail. Record the revision,
   input method, errors and the outcome. Verify Pages for the merged commit before reporting.

**GM questions and combat (#128)**

After a conversation, try “GM, where should I start?” with no listener. Expect one possible
next step without a roll, movement or invented NPC reply. Address the same question to the
person by name and check that the listener is selected. For a combat rule that differs from
the board, the GM gives the checked rule and limitation together without a model call (#130).

In the free session, finish rolling Initiative. On your turn ask “Whose turn is it and what
can I do?” with no listener selected. Check the name, remaining movement and action against
the panel. Ask “Can I Dodge?” and check the reply distinguishes the
[SRD 5.2.1 combat rules and Rules Glossary](https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf)
from the [actions this build supports](decisions/0035-minimal-combat.md). Dash, then ask
“Can I still attack?” Expect the extra movement and spent action. No question should change
initiative, spend movement, pick a target, require a roll or end the turn.

The server tests use a neutral house and an offline provider. They check an NPC's follow-up,
visible objects and public leads, a single confirmed fact in a longer conversation, hidden
foes and the prompts on either side of Dash. A live profile can use a separate narration
call for a single confirmed fact. It receives the NPC's public speaking style and authorized
words. Keep motives, voice examples and private knowledge out of that field. The free
playtest still uses scripted dialogue. Automated checks never need an API key.

**Optional desktop throws (#76)**

Use the same free session for mechanical checks. Close any handout. At an initiative prompt
on foot, check that Roll and manual entry work. Face a clear stretch of known floor and
choose **Throw on floor**. Check the readout and die against the committed roll. On a
fresh prompt switch perspectives before committing and verify that the prompt survives.
Press **F** to return to the table if needed. Pan, rotate and
zoom the board, then select **Throw on glass**. The whole octagon should fit beside the panel.
Compare the top face and readout with the raw die in chat, before modifiers. Check the framing
returns. On a two-d20 attack check both values and the gold marker on the kept die. For a tie,
both match. On another throw press **F** during flight, then return. Check for one unchanged
chat entry and no replay. Repeat with **Esc**. Keep screenshots local.

`glass-roll.test.ts` checks the command match, all four roll event types, resync before and
during playback, a failed load, a late load, the kept dice and 100. `octagon.test.ts` covers the
eight walls, collisions and forced settles. `portal-controls.test.ts` checks camera restoration.

**Combat panel on short screens (#124)**

With Playwright and Chromium installed, run `node apps/client/e2e/roll-panel.e2e.mjs`.
It starts a temporary loopback server and uses neutral views. At 1280×720 and 1280×600 it
checks the bounds of the prompt before a click can scroll the buttons into view. It also
checks keyboard focus, validation, switching dice methods and following the latest result
without losing a player's place in the log. On Pages, check the countdown and both roll
buttons at normal browser zoom during the first fight.

One-time setup by the owner: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

Pages serves HTTPS, which WebXR accepts as a secure context, so a headset can open the URL directly
without USB or `adb reverse`. Development-only helpers (`?xr-emulator`, `btbDev`) are not in this
build.

## On a Meta Quest 3 or 3S (not yet done)

**Nothing below has been run on a headset.** Results go in this file and in
`docs/PERFORMANCE_BUDGET.md`.

Setup over USB (WebXR needs a secure context, and `localhost` counts as one):

1. Enable developer mode on the headset and connect it by USB. Accept the debugging prompt.
2. On the computer: `pnpm dev`, then `adb reverse tcp:5173 tcp:5173`.
3. In the Quest Browser open http://localhost:5173. Do not add `?xr-emulator`.
4. Remote debugging: open `chrome://inspect` on the computer to see the headset's console.

Checklist:

- [ ] The page loads and the GM selection screen is readable.
- [ ] **Enter VR** appears; entering VR places you seated at the foot of the table facing the GM.
- [ ] The scene's scale feels right: table height, board size, miniature size (ADR 0015).
- [ ] Console shows `[xr] input connected` for both controllers with their profiles; record them.
- [ ] Controller rays appear. Trigger on the adventurer selects it; trigger on a cell moves it.
- [ ] Squeeze cancels a selection.
- [ ] Hand tracking: note whether hands are detected (`isHand`) and whether pinch selects.
- [ ] Toggle the perf overlay on the desktop page before entering VR; record FPS, CPU ms and draw
      calls from the in-VR panel, standing still and while a miniature moves.
- [ ] Exiting VR returns to the desktop view without errors.
- [ ] Note any dropped frames, flicker, z-fighting or discomfort.

Known gaps in VR this milestone: the GM must be chosen before entering VR, and the board cannot be
rotated, zoomed or moved from inside VR.
