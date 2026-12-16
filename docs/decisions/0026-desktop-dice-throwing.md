# ADR 0026: Desktop dice throwing with a concealing cup

Status: **Proposed** (D2, awaiting owner review). Implemented in the development-only dice lab
(`apps/client/dice-lab.html`). Not wired into play; phase 5 is still planned.
Date: 2026-12-15

## Context

ADR 0025 lands a die on an authoritative result by choosing one of its symmetry rotations as the
starting orientation. That is only honest if nobody has seen the die's orientation before release
(PROJECT_VISION section 12 and Appendix A: no visible relabelling; a visible or held die must never
change orientation at release). The owner asked (D2) for mouse throwing that feels physical: pick
the die up, carry it, release to throw, with gentle drops and energetic flicks, while keeping the
symmetry method and not adopting the experimental search strategy.

## Decision

### 1. The die is carried in an opaque cup

Pressing on the resting die drops a leather dice cup over it (0.12 s). From then on the die is
hidden: the cup is opaque, mouth down, with a closed top. The cup follows the pointer exactly
(clamped inside the tray) and leans into the motion. On release the cup whips up and back, away
from the throw, and the die is first seen at its first recorded pose. Because no orientation was
ever visible, any starting orientation, including the chosen symmetry, is as valid as any other.
The cup is presentation only: no collider, no effect on the physics.

If the hold is interrupted (Escape, lost focus, a hidden tab, `pointercancel`, lost pointer
capture), the cup lifts straight up and the die is put down where the cup is, with exactly the
orientation it had when picked up: no throw, no new number.

### 2. The gesture shapes the path, never the result

`packages/dice/src/gesture.ts` (headless, device-independent) maps pointer samples on the tray's
hold plane to a throw:

- **Release velocity**: a least-squares fit over the last 80 ms, including the release sample, so
  jitter is smoothed and a pointer that stopped before letting go gives a gentle drop. Sparse input
  widens the fit to the last three samples, never further back than 0.15 s.
- **Gentle drop** below 0.08 m/s: no push, a small random tumble.
- **Flick**: horizontal speed capped at 2.2 m/s, a slight downward push, forward roll about the
  axis perpendicular to the motion (22 rad/s per m/s, capped at 45 rad/s) plus random tumble.
- **Any direction**: samples are on the world tray plane, so direction is independent of the
  camera.
- **Containment**: samples are not clamped (a flick past the wall keeps its speed); the release
  point is clamped 36 mm inside the walls; the tray keeps its invisible walls and lid.

The lab decides the authoritative result at the moment of release, before and independently of the
gesture (in the game the session will). `throwFromGesture` is never given the result. A test shows
that the same gesture planned for two different results produces an identical trajectory and only a
different symmetry. Retries for a cocked landing nudge the gesture's throw invisibly, as in ADR
0025; nothing is ever regenerated or rerolled.

### 3. Browser input stays out of the dice package

`apps/client/src/dev/dice-lab/pointer-throw.ts` owns pointer handling: one pointer at a time, main
button only, pointer capture, coalesced events (out-of-order ones dropped), 0.25 s of history, and
the cancellations above. Its pointerdown listener runs in the capture phase and stops the event
only when it grabs the die, so dragging empty space still orbits the camera and a grab never does.
The die can be picked up only when nothing is being prepared, rolled or checked.

### 4. Latency

The lab measures release to the first frame showing the die. Planning is still frame-sliced (or
one-shot), and all D1 diagnostics remain.

## Measurements (2026-12-15)

Headless Chromium 158 with software rendering on the cloud development container. **Desktop GPU
browsers and Quest are not measured.**

| Measure                                              | Value                                       |
| ---------------------------------------------------- | ------------------------------------------- |
| Browser interaction checks (`apps/client/e2e`)       | 60 of 60 passed                             |
| Mouse throws in that run, all 20 results             | 24, every one showing the requested result  |
| Release to first frame, p50 / max                    | 3.7 ms / 151 ms                             |
| Headless gesture throws (unit test), 20 results × 24 | 480, 0 mismatches, all flat inside the tray |

The maximum latency is one software-rendered frame (about 100 to 150 ms here); planning itself is
about 2 ms (ADR 0025). On a real GPU the wait for the next frame is at most one display frame.

## Consequences and risks

- **Feel is unverified by a person.** Speeds, spin and cup motion are first guesses tuned in a
  headless browser; the constants are in `DEFAULT_GESTURE` and `cup.ts`.
- **Flick tests use dispatched pointer events.** Headless software rendering delivers real mouse
  moves only about every 100 ms, too slowly to flick, so flicks in the browser check are DOM pointer
  events at 8 ms spacing through the same listeners; grabbing, gentle drops, cancelling and camera
  checks use the real mouse.
- **VR is not decided here.** A cup or closed hand is one candidate for phase 5; this ADR covers the
  desktop only.
- **Not built:** touch-specific tuning, several dice in one cup, the session handshake, sound.
