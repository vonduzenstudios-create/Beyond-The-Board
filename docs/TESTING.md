# Testing

## Automated checks

`pnpm check` runs, in order: type checking for every package and the tools, ESLint, the package
boundary check (dependency-cruiser), Prettier, content validation, the Vitest suite, and the
production build. GitHub Actions runs the same command on every push and pull request.

| Command                 | What it covers                                                          |
| ----------------------- | ----------------------------------------------------------------------- |
| `pnpm typecheck`        | `tsc --noEmit` per package; headless packages have no DOM or Node types |
| `pnpm lint`             | ESLint (type-aware) and `pnpm lint:boundaries`                          |
| `pnpm format:check`     | Prettier                                                                |
| `pnpm validate:content` | Every file in `content/` against its schema and cross-references        |
| `pnpm test`             | Vitest, all in Node                                                     |
| `pnpm build`            | Vite production build of `apps/client`                                  |

### What the tests cover (99 tests, 16 files)

- `core`: seeded RNG determinism and range, unit conversions.
- `rules`: sizes, campaign settings resolution.
- `spatial`: map building and walls, pathfinding (walls, corners, occupancy, budgets), visibility.
- `content`: bundle loading, duplicate ids, cross-references, bad placements.
- `protocol`: message encoding and rejection of malformed messages.
- `session`: every command handler, projection with no hidden data, save and restore, and the
  two-simulated-client integration test (`two-clients.test.ts`). Audit regression tests:
  - `command-ledger.test.ts` (F1, F2): a resend after save and restore is not applied twice;
    accepted and rejected outcomes are replayed, a rejection even after the state changed; reuse
    of an id with a different payload is refused; ids are scoped per player and for the GM; the
    per-issuer bound; ledgers that contradict their state are refused; version 1 saves migrate.
  - `issuers.test.ts` (F3): GM authority is independent of being the host, needs a selected GM,
    and cannot issue player commands.
  - `atomicity.test.ts` (F10): a reducer failure on the second event of a command commits nothing
    and records nothing; the host answers `internal-error` and keeps serving.
  - `two-clients.test.ts`: replayed results on the wire, a host message carrying a GM issuer still
    acts as the host, other players never receive a command's id.
- Still missing from audit F12, to add with their fixes: invariant checks after every command and
  on loading corrupted saves (F6, with the server journal); a hidden NPC moving while two clients
  are connected (F7); a two-player random-command property test checking invariants, replay
  equality and leaks; the asynchronous adjudication scenarios S1 to S23 in ADR 0016 (guard, queue,
  rolls, presentation, timeouts, disconnects, restarts); the recovery and spend tests in ADR 0017;
  the roll input tests in ADR 0019 (virtual and manual entry); hidden blockers once line of sight
  lands (F11). All planned for phase 3 unless stated.
- `rendering`: board transform clamping and fit-to-table scale.
- `ui`: the GM selection view-model.

Tests run with `ANTHROPIC_API_KEY` set to an empty string. No test may call a paid API.

Not covered by automated tests yet: three.js scene construction, DOM components, input adapters.
These are checked by the browser smoke test below.

## Browser smoke test (desktop)

1. `pnpm dev` and open http://localhost:5173.
2. The GM selection screen lists five GMs with Magnus marked recommended. Choose one, then
   **Play with ...**.
3. The tavern appears with the GM seated at the head of the table and the crypt on the board.
4. Click the adventurer, hover a lit floor cell (a green path appears; red means unreachable), and
   click to move. The miniature walks the path and new rooms are revealed as you enter them.
5. Q/E rotate the board, -/= zoom, arrow keys slide, R resets, G toggles the grid, F2 shows the
   perf overlay, Esc or right click cancels. Drag to orbit the camera; scroll to zoom.
6. In the browser console (development only), `btbDev.state()` shows the authoritative state and
   `btbDev.save()` returns a save file.

This flow was run with Playwright and headless Chromium on 2026-12-15 and passed.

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

`.github/workflows/pages.yml` runs `pnpm check` and publishes `apps/client/dist` to GitHub Pages on
every push to `main` (or by hand from the Actions tab). The build is static: the mock GM, no
server, no API keys. It lives at https://vonduzenstudios-create.github.io/Beyond-The-Board/.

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
