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

Pressing on the resting die drops a leather dice cup straight down over it (0.12 s). The cup does
not slide while it drops, so the visible die is always under it. Once it covers the die, the die
is hidden: the cup is opaque, mouth down, with a closed top. The cup then follows the hand
(clamped inside the tray), catching up quickly if the hand moved during the drop, and leans into
the motion. Because no orientation was ever visible, any starting orientation, including the
chosen symmetry, is as valid as any other. The cup is presentation only: no collider, no effect on
the physics.

**Release continuity.** The release gesture is captured and planned the moment the button is let
go, so a quick click or flick still throws exactly as gestured. Playback, which is when the die's
new orientation first appears, starts only when the plan is ready **and** the cup covers the die
at the throw's release point. Until then the die is either visible, unmoved and unturned under the
cup, or hidden inside it. On its first playback frame the die is inside the cup (on its axis,
between mouth and top); the cup then whips up and back, away from the throw. A release before the
cup has covered the die therefore waits for the drop to finish (up to 0.12 s plus the catch-up);
that wait is included in the measured release latency.

**Pickup.** The die keeps its offset from the grab point, so pressing anywhere on it and holding
still moves nothing. The pointer is mapped to the felt (y = 0), not the 60 mm hold height: the
camera can come within 6 cm of the felt, below the hold height, where pointer rays never meet that
plane. Looking down at 30 degrees or more, the cup stays under the pointer (the ray meets the
felt). Flatter views, down to the camera's limit of 3.6 degrees, move the die linearly in the
camera's sideways and forward directions instead, since rays near the horizon meet the felt far
away or not at all (`tray-projection.ts`). The mapping depends only on the camera, which cannot
move while the die is held (a camera still coasting from an orbit is stopped at the grab, and the follow camera does not
move its target), so one
gesture always uses one mapping. The carried cup stays 36 mm clear of the walls, except that it
can always return to the spot the die was picked up from.

If the hold is interrupted (Escape, lost focus, a hidden tab, `pointercancel`, lost pointer
capture), the cup lifts straight up and the die is put down where the cup is, with exactly the
orientation it had when picked up: no throw, no new number. A pickup and put-down without moving
the mouse leaves the die exactly where it was.

### 2. The gesture shapes the path, never the result

`packages/dice/src/gesture.ts` (headless, device-independent) maps pointer samples on the tray to a
throw:

- **Release velocity**: a least-squares fit over the last 80 ms, including the release sample, so
  jitter is smoothed and a pointer that stopped before letting go gives a gentle drop. Sparse input
  widens the fit to the last three samples, never further back than 0.15 s.
- **Gentle drop** below 0.08 m/s: no push, a small random tumble.
- **Flick**: horizontal speed capped at 2.2 m/s, a slight downward push, forward roll about the
  axis perpendicular to the motion (22 rad/s per m/s, capped at 45 rad/s) plus random tumble.
- **Any direction**: samples are on the world tray, so direction is independent of the camera.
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

The lab measures release to the first frame showing the die, including any wait for the cup to
cover it. Planning is still frame-sliced (or
one-shot), and all D1 diagnostics remain.

## Measurements (2026-12-16, after the PR 21 review fixes)

Headless Chromium 158 with software rendering on the cloud development container. **Desktop GPU
browsers and Quest are not measured.**

| Measure                                              | Value                                       |
| ---------------------------------------------------- | ------------------------------------------- |
| Browser interaction checks (`apps/client/e2e`)       | 142 of 142 passed                           |
| Mouse throws in that run, all 20 results             | 38, every one showing the requested result  |
| Die to cup axis on the first playback frame, max     | 0.000006 mm (14 frame-logged throws)        |
| Still pickup and Escape, 8 at 7 camera positions     | die not moved (0 m) and never turned        |
| Release to first frame, die already covered          | 3 to 101 ms (one software frame is ~100 ms) |
| Release to first frame, immediate click or flick     | 196 to 209 ms (the cup's 0.12 s drop first) |
| Headless gesture throws (unit test), 20 results × 24 | 480, 0 mismatches, all flat inside the tray |

Software rendering here draws a frame every 33 to 117 ms, so these latencies are mostly frame
waits; planning itself is about 2 ms (ADR 0025). Not measured on a GPU: at 60 Hz a release with
the die already covered should take one or two display frames, and an immediate click about the
cup's 0.12 s drop plus a frame or two.

## Consequences and risks

- **Feel is unverified by a person.** Speeds, spin and cup motion are first guesses tuned in a
  headless browser; the constants are in `DEFAULT_GESTURE` and `cup.ts`.
- **A very quick click or flick waits for the cup.** It is thrown exactly as gestured, but the
  die appears up to about 0.12 s later than it would without the cup. A faster drop would shorten
  this; the feel has not been judged by a person.
- **Flick tests use dispatched pointer events.** Headless software rendering delivers real mouse
  moves only about every 100 ms, too slowly to flick, so flicks in the browser check are DOM pointer
  events at 8 ms spacing through the same listeners; grabbing, gentle drops, cancelling and camera
  checks use the real mouse.
- **VR is not decided here.** A cup or closed hand is one candidate for phase 5; this ADR covers the
  desktop only.
- **Not built:** touch-specific tuning, several dice in one cup, the session handshake, sound.

## First-person presentation (#121)

Both desktop views present the player's committed virtual roll through the same dice
planner and command ID. The glass keeps its octagon. From a miniature's eye a real
20 mm d20 spans 1.2 m in the map frame. Personal board zoom never changes this ratio.
Constrain the cosmetic simulation to a clear square of projected floor ahead, inside the
current room. The rails move inward to that square. Closed edges, occupied squares,
projected fixtures, hidden floor and stair landings cannot be used. The scene's depth
buffer remains in force. There is no query for hidden geometry and no contact data
goes back to the session.

Recheck the landing after the result. For example, an earlier turn in initiative may
already have occupied it. A lost landing skips the animation. A pending roll survives
a perspective change. Once committed, leaving the view cancels preparation or playback.
Reconnect never starts an animation from the log. An ordinary Roll and manual dice
remain available even where a throw has no safe landing.

## Healing dice (#289)

The existing physical throw applies to a player's committed virtual combat healing
roll. Use the original die faces on the glass and the floor. The combat log shows
the rolled dice and modifier separately from the Hit Points restored, which can be
lower when a target is near full health. The optional dice field leaves older
transcript entries readable. The normal command id, visibility, manual input and
reconnect rules still apply.

## Dragging from the desktop roll prompt (#392)

In table view a mouse or pen can drag a covered cup directly from Throw
on glass. No die or face is visible before the session has committed the
result. The earlier visible pickup and moving 3D cup remain lab features.
A short click or keyboard activation uses the regular throw.

A CSS pixel of travel represents a millimetre across the tray. The planner
caps release speed at 1.6 m/s and leaves 65 mm inside the rails to fit a
group of up to four dice. Keep the last 32 samples in the initiating client
only. Ignore stale releases and cancel on Escape, lost capture, lost focus,
visibility or prompt changes. Changing perspective after submitting drops
the gesture and retains the command id until the matching event arrives.
The floor uses its usual safe landing.

Keep the visible cup inside the viewport, including during a flick (#528).
Limit lean to 12 degrees and return it upright after a pause. Disable
lean and transitions under reduced motion. Clamp only the presentation.
Release uses the original samples. The GitHub browser cancels a drag at
the window corner and verifies that initiative still awaits a roll.

## Watching a public roll (#394)

The recipient's projection may mark another player's virtual roll as
watchable when the audience is everyone or the party. The existing filters
for private events, hidden foes and other locations still apply. Command ids
stay personal. A viewer also needs a player-controlled actor on their current
board and an idle glass surface. The optional flag is absent from the original
record. Older clients ignore it.

Each client uses its own cosmetic trajectory for the same committed faces.
The option defaults off. It never queues a replay, interrupts a local throw
or replicates pointer input. Snapshots and focus changes discard playback.
A group of events in the same update can only trigger one throw.

## Planning a throw between frames (#537)

Resume the same group simulation at each step. The desktop client
checks elapsed time between physics slices and yields after about
4 ms of planning. The slice and final mesh work can take longer.
A short throw can finish preparation without waiting for a frame.

A separate cancellation signal belongs to each local throw or public
playback. On dismissal, a new roll, resync or change of perspective,
cancel the frame request and close the generator immediately. This
releases the simulation even when the tab stops receiving frames.
Check the floor again after planning. Only the presentation is canceled.
The committed result remains in the session.

## Savage Attacker dice (#381)

A damage throw can compare two weapon sets. Use the recorded kept faces
in order to identify the chosen set. Equal faces in both sets do not mark
both dice. Identical sets follow the session's first-set tie rule. The glass
and floor show set A in ivory and set B in crimson, with a gold ring and
a kept label on the selected dice. Additional dice stay separate.
The combat log carries the full result.

## Eight dice on the tabletop (#538)

The tabletop can now show up to eight physical dice in one group. The
standard dice still fit within the same release margin. Count a d100
as two and keep larger rolls intact for instant or manual entry. Public
viewers use the same limit. The first-person floor stays at four because
it needs a clear landing in projected space.

Draw the readout in two rows for five or more dice. Keep the original
order and use the same kept markers as the smaller throw. A critical
Savage Attacker greatsword roll gives each set its own row. Leave room
for both rows when placing the readout on the octagon.
