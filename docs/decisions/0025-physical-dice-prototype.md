# ADR 0025: Physical dice prototype: pre-simulated throws matched by rotational symmetry

Status: **Proposed** (D1, awaiting owner review). Implemented as a development-only prototype
(`packages/dice`, `apps/client/dice-lab.html`). Not wired into play: the Roll button and manual
entry (ADR 0019) are unchanged, and phase 5 is still planned.
Date: 2026-12-15

## Context

Phase 5 needs visible 3D dice that land on a result the session already decided. The roadmap names
"dice without relabelling" as an unproven risk. The owner asked (D1) to retire it early with one
d20, in isolation from gameplay.

Older proposals that conflict with the approved amendments (PROJECT_VISION Appendix A), and how this
ADR resolves them:

| Earlier text                                                                   | Amendment or rule                                                                | This ADR                                                                                                  |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Review 6.8 step 4 and X8: "re-maps the die's face labels" after simulating     | No visible relabelling; match through rotational symmetry or initial orientation | Labels are fixed in the geometry. Only the starting orientation is chosen                                 |
| Review 6.2 table: `rendering` may import Rapier                                | Packages earn their place; boundaries change only with an ADR                    | Rapier lives in a new headless `dice` package; `rendering` stays three.js only                            |
| ADR 0011: no shadows                                                           | Owner asked for shadows in the prototype                                         | The dice lab page uses one shadow map; the game renderer is untouched. Integration decides (budget below) |
| Review 6.8 step 3: the server generates the result when the throw is submitted | Unchanged (ADR 0019)                                                             | The lab stands in for the session; the dice package only ever receives a result                           |

## Decision

### 1. A headless `dice` package

`packages/dice` (`@btb/dice`) imports only `@dimforge/rapier3d-compat` 0.21.0 (Apache-2.0,
WebAssembly inlined, so it loads in browsers, workers and Node without bundler plugins). It has no
three.js, DOM, Node APIs or game state, so it runs in Vitest, a Node benchmark and later a Web
Worker. It holds:

- `DieShape`: vertices, faces, outward normals, printed numbers, sizes and the shape's symmetry
  rotations. One description drives the collider, the mesh and face detection.
- `createD20()`: a regular icosahedron, 20 mm face to face. Opposite faces sum to 21 and the five
  faces around every vertex sum to 52 or 53 (a balanced layout).
- `DiceTable`: a Rapier world with a felt tray, walls and invisible containment.
- `simulateThrow`: simulates one throw to rest at 120 Hz with CCD, recording the pose every step,
  and classifies the rest as `flat`, `cocked`, `timeout` or `out-of-bounds`. It is a generator that
  yields every 12 steps, so callers can spread it across frames.
- `planRoll`: turns (authoritative result, throw) into a `RollPlan`: the recorded trajectory, one
  symmetry rotation, the method used and every attempt.

Rapier stays cosmetic and client-side. Nothing in the package decides or changes a result; it
refuses to return a plan whose drawn die would show anything other than the target.

### 2. How the result is matched

1. Simulate the throw from its release pose to rest, recording every step.
2. Read which face of the body is up.
3. Pick the symmetry rotation `g` of the die (one of 60) that carries the target's face onto that
   face, and draw the die at `body · g` throughout playback.

Because the die is symmetric under `g` (same collider, isotropic inertia, tested), drawing it at
`body · g` is exactly the same physical throw started from a different, equally valid orientation.
The numbers never change during a throw; the choice is made before the die is shown. Every result
is reachable from every landing, so one simulation is enough.

Playback uses the recording, not a second simulation. Re-simulating from the rotated start reaches
the same face only 86% of the time because of float rounding in a chaotic system. The recording
(about 100 poses, 2.9 kB) is therefore also the right format for spectators later.

**The rule this rests on.** A die that is visible or held before release must never change
orientation discontinuously at release (PROJECT_VISION section 12 and Appendix A: no visible
relabelling). The symmetry strategy is valid only when the die is first seen at its first recorded
pose: in the lab it is hidden from the moment Throw is pressed until playback shows that pose. How
a die the player holds in VR satisfies the rule is **not decided here; it is deferred to phase 5**.

**Search strategy (experimental, not a solution for held dice).** `strategy: 'search'` simulates
the throw and then slightly nudged variations (speed within 4%, spin within 8%, start tilt within 3
degrees) until one lands on the target by itself, with no rotation. It needs about 22 simulations on
average and 65 at p95. After 200 it falls back to a rotation (0.35% of rolls), and its nudges change
the release pose slightly, so on its own it does not meet the rule above for a held die. It is kept
as a measured option for the phase 5 decision, not as the answer.

### 3. Failures

- **Cocked or not settled**: try a nudged variation of the same throw (up to 4 attempts). Nothing
  has been shown yet, so this is never visible as a reroll.
- **Still failing**: a guided settle tips the die from its last pose onto its nearest face and slides
  it clear of the walls in 0.4 s. Then the rotation applies as usual.
- **Out of the tray**: the tray has invisible walls and a lid, so this has not happened in testing;
  it is handled like a cocked die.
- **Rapier cannot load**: the lab says so; in the game the roll shows as the plain virtual result.

### 4. Randomness

Throw variety in the lab and tests uses a small seeded generator (`cosmeticRandom`). It never
produces a gameplay result. In play the throw will come from the player's gesture, and the result
from the session.

### 5. The dice lab

`apps/client/dice-lab.html` is a development-only page: target 1 to 20 or random, throw strength,
playback speed, pre-simulation mode, matching strategy, a close-up from above, requested and
detected faces, and a "Run check" button that plans 200 to 5,000 throws in the browser and reports
correctness and timing (guided settles and search-to-rotation fallbacks are counted separately).
Only one simulation runs in a table at a time: `DiceTable` refuses a second, and the lab locks its
throw and settings controls while a throw is prepared or a check runs, with the strategy fixed for
the whole check. Playback always starts at the first recorded pose, whatever time planning took.
The game never links to or loads it; Rapier is a separate chunk that only
this page loads. The die mesh builder lives with the page for now and moves to `rendering` at
integration (which adds `dice` to `rendering`'s allowed imports).

## Measurements (2026-12-15)

Desktop only, on the cloud development container (Intel Xeon 2.3 GHz, Node 22, headless
Chromium 158). **Nothing has been measured on a Quest.**

| Measure                                                 | Node (`pnpm bench:dice`)      | Browser (dice lab "Run check") |
| ------------------------------------------------------- | ----------------------------- | ------------------------------ |
| Throws, symmetry strategy                               | 10,000 (500 per result)       | 5,000 (250 per result)         |
| Shown face differs from the target                      | 0                             | 0                              |
| Guided settle fallback                                  | 0                             | 0                              |
| Throws needing a retry (first attempt cocked)           | 0.96%                         | 0.68%                          |
| Pre-simulation ms, p50 / p95 / max                      | 1.30 / 1.94 / 5.62 (p99 2.93) | 1.20 / 1.80 / 5.50             |
| Physics steps per roll, p50 / p95 / max                 | 103 / 120 / 320               |                                |
| Roll length s, p50 / p95 / max                          | 0.86 / 0.99 / 1.27            | 0.86 / 0.99 / 1.27             |
| Search (experimental): ms p50 / p95 / max               | 18 / 88 / 262 (2,000 throws)  | 18 / 82 / 247 (1,000 throws)   |
| Interactive throw, spread over frames: worst frame cost | n/a                           | 1.4 to 2.5 ms (budget 4 ms)    |

The guided settle was exercised by tests that force timeouts and a cocked pose; it never triggered
in normal throws.

## Consequences and risks

- **Quest cost is unknown.** If a Quest core is 3 to 5 times slower than this container, the
  symmetry strategy costs about 4 to 10 ms per roll: fine spread over frames or in a worker. The
  search strategy would cost hundreds of milliseconds at p95 and must run in a worker during the
  server round trip, with a cap before falling back. Run "Run check" in the Quest Browser to find
  out.
- **Held dice in VR (deferred to phase 5).** A held die is visible before release, so it must not
  be rotated at release. Candidates to evaluate then: a closed hand or cup that hides the die until
  release, the experimental search strategy (whose release-pose nudges and rotation fallback would
  both need answers), or something else found in headset testing.
- **Feel.** Rolls are short (under 1.3 s), as on felt. Tuning (materials, damping, tray size) is
  cosmetic and does not affect correctness.
- **Bundle size.** The compat build adds 4.3 MB (1.7 MB gzipped), only on the lab page. Production
  may prefer the non-compat build with a separate `.wasm` file.
- **Not built yet:** desktop drag and VR throwing, the session handshake, other dice types, several
  dice at once, spectator playback, impact sounds, a worker. The package is shaped for them: shapes
  are data, symmetry search is generic, planning is sliceable, and the recording is replayable.
