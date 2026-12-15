# Roadmap

Phases follow `docs/ARCHITECTURE_REVIEW.md` section 7, as approved on 2026-12-15.

| Phase | Scope                                                                                               | Status                                          |
| ----- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 1     | Foundation: monorepo, tooling, CI, docs, core, protocol, session, content schemas, five GM profiles | **done** (CI configured, not yet run on GitHub) |
| 2     | First playable tabletop                                                                             | **done** (headset unverified)                   |
| 3     | Text-only AI GM slice with server, mock and real providers, cost limits, Haiku vs Sonnet benchmark  | next, waiting for owner go-ahead                |
| 4     | Miniatures, movement, first person, early Quest packaging smoke test                                | planned                                         |
| 5     | Physical dice                                                                                       | planned                                         |
| 6     | Rules engine core, effect system, four characters                                                   | planned                                         |
| 7     | Encounters, initiative, enemy tactics, interaction system, six more characters                      | planned                                         |
| 8     | Full GM: all consequence types, memory, companions, tuning                                          | planned                                         |
| 9     | Voice                                                                                               | planned                                         |
| 10    | The Hollow Bell                                                                                     | planned                                         |
| 11    | Polish, audio, accessibility, optimization                                                          | planned                                         |
| 12    | Multiplayer networking                                                                              | planned                                         |
| 13    | Store packaging                                                                                     | planned                                         |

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
- Build: 212 kB app JS and 574 kB three.js chunk (68 kB and 142 kB gzipped). Desktop scene: 17
  draw calls, about 10,600 triangles, 0 textures.

### 6. Known limitations

- No headset testing yet; nothing about comfort, scale or frame rate on Quest is known.
- In VR the GM can't be chosen and the board can't be rotated, zoomed or moved.
- Visibility is by room, not line of sight. Doors are open gaps; they can't be opened, closed or
  locked. No difficult terrain, elevation or speed limit per turn.
- Several Tiny creatures can't share a cell. The size-difference exception for moving through
  hostile creatures is missing.
- Local mode bundles all content, secrets included, into the client. Map width and height reach
  clients even before the whole map is revealed.
- Campaign settings can be changed by command but have no editing UI yet.
- Grid movement and size rules still need a final check against the official SRD 5.2.1 text.
- CI is configured but has not run on GitHub yet.

### 7. Remaining architectural risks

1. **Content secrecy split.** Public and secret content must be separated at build time before any
   build leaves the development team. The schema split is not designed in detail yet.
2. **Line of sight** will replace region visibility and touches knowledge, projection and
   rendering. The audience and projection model should hold, but it is untested at that grain.
3. **Quest performance and scale** are unmeasured. Current numbers are small, but dice physics,
   many miniatures and first person are where budgets will be tested.
4. **AI latency and cost** are unknown until the phase 3 benchmark. The two-call design
   (adjudicate, then narrate) doubles round trips on creative actions.
5. **Dice without relabelling** (choosing initial orientation from a pre-simulation) is unproven on
   Quest hardware.
6. **Save growth.** Saves carry the full event log; long campaigns will need checkpoints and log
   compaction.
7. **Toolchain pin.** TypeScript is held at 6.0.3 until typescript-eslint supports newer versions.

### 8. Recommended next milestone

1. Owner runs the headset checklist in `docs/TESTING.md` (about 15 minutes) and a fresh Claude
   session audits the repository against the vision, as planned.
2. Then **phase 3, text-only AI GM slice** (owner's guidance: Opus 5.5 high): `apps/server` with
   WebSocket transport and the same session host; `packages/gm` with context retrieval, committed
   checks, separate adjudication and narration contexts, mock provider by default, Anthropic
   provider behind owner-supplied credentials, configurable spending limits; plain (non-3D) rolls;
   the Haiku versus Sonnet benchmark across all five GMs. No paid calls until the owner authorizes
   them.
