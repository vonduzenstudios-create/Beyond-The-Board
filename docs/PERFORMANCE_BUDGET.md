# Performance budget

Targets are for Meta Quest 3 and 3S in the Quest Browser. **No headset measurements exist yet.**
The first milestone used software rendering (SwiftShader). The December 30 desktop
sample used a hardware GPU. The provisional targets below remain headset targets.

## Targets (provisional)

| Metric          | Quest 3 / 3S target                       | Notes                                        |
| --------------- | ----------------------------------------- | -------------------------------------------- |
| Frame rate      | 72 Hz minimum, no dropped-frame spikes    | 90 Hz where the scene allows                 |
| CPU frame time  | under 8 ms (main thread, scene and logic) | Measured by `PerfMonitor` as `cpuMs`         |
| Draw calls      | under 100 for the tavern scene            | Merged static geometry, instanced map pieces |
| Triangles       | under 150k visible                        |                                              |
| Textures        | as few as possible                        | Vertex colours instead of a palette texture  |
| Shader programs | under 15                                  |                                              |

## Desktop resolution

The desktop renderer caps device pixel ratio at 2 before applying the
player's resolution preference. At 50% each dimension halves, so the 3D
canvas draws a quarter as many pixels. This leaves draw calls and geometry
unchanged. Record the setting when comparing runs. The pixel count alone
does not predict a frame rate. The default remains 100%.

## Desktop dice planning

Open Perf before a visual throw (#693). The group planner creates a
dynamic body per physical die. It releases these bodies before playback.
The panel samples active and peak counts for one throw. Preparation
can finish between samples, so the first reading can show zero active
bodies and a positive peak.

**Dice prep** accumulates elapsed time inside the planning slices. It
includes table setup, physics, settling, face alignment and disposal.
It excludes loading, waits for the next animation frame, drawing and
playback. The idle display clears the figures on the next sample.
No roll history is stored for these measurements.

## Desktop GPU sample

With desktop Perf open, the client uses the optional WebGL 2
[elapsed time query](https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/)
for one scene draw and its dice overlay (#690). At most one query is
outstanding. At each Perf refresh, check availability and discard results
if the timer was disrupted. A later refresh can report the sample.
Closing Perf, entering XR or losing the context clears the query.

The result belongs to one sampled draw. CPU time averages updates and
render submission over the window. Do not add these values or treat the
GPU sample as frame latency, utilization or a headset measurement.
Timer fixtures check the query lifecycle and units. The GitHub browser
accepts pending and unavailable readings as well as measured samples.

## Movement and spell previews

The board marker tests (#685) measure instance buffer version changes.
Previously each preview requested another upload. Twenty repeats of
the same positions should now leave the version unchanged, even when
the overlay color changes. Moving one cell should increment it once.
Changing positions or the visible count also invalidates the bounds
used to cull or sort the overlay. These checks measure update requests
and camera visibility. Frame time and GPU cost require separate samples.

## First-person dice

Without a pending floor roll, the preview skips the walk pose and floor
search. With a roll pending it compares pose coordinates directly and
reuses the last clearance result, including blocked landings. A change
in the player view, mounted fixtures, world or physical dice count also
invalidates that result. Throw playback checks the floor separately.
The regression test counts searches. It makes no frame rate claim.

## Desktop acceptance, 2026-12-30

Measured the [official playtest](https://vonduzenstudios-create.github.io/Beyond-The-Board/)
at `85419488` (#252) on Windows with a Ryzen 7 9800X3D and GeForce RTX 5070.
One headless Chromium 160.0.8195.19 browser used hardware WebGL 2 via ANGLE D3D11,
1280 × 720 at device pixel ratio 1, reduced motion, no XR emulator. Software rendering
was disabled. Measurements used the default loaded adventure at its starting position,
with the camera stationary and no dice in flight.

Open **Perf** after entering play. Sample the seat, press **T** for overhead and **F**
for first person. Wait at least one second after each change, then record 12 overlay
refreshes per view (about 250 ms each). The table gives medians of the displayed
values except for the worst frame, which is the maximum interval across all 12 windows.
CPU measures update and render submission on the main thread. GPU time and system
utilization were not measured.

| View         | FPS | Frame (ms) | Worst (ms) | CPU (ms) | Draw calls | Triangles submitted | Geometries | Textures | Programs |
| ------------ | --- | ---------- | ---------- | -------- | ---------- | ------------------- | ---------- | -------- | -------- |
| Seated       | 60  | 16.7       | 18.2       | 0.245    | 38         | 621,286             | 41         | 1        | 9        |
| Overhead     | 60  | 16.7       | 18.4       | 0.18     | 38         | 621,286             | 41         | 1        | 9        |
| First person | 60  | 16.7       | 18.1       | 0.26     | 20         | 518,726             | 42         | 1        | 9        |

All three median intervals match a 60 Hz frame budget of 16.67 ms to the precision
of the display. Individual frames exceeded it in every view. These short samples
leave traversal, loading, sustained play, large encounters and lower-end GPUs open.

The [reference comparison](PHASE_4_DESKTOP_PLAN.md#21-prior-work-private-creative-references-checked-2026-12-16)
reported roughly 520k to 560k submitted triangles. The first-person count is near the
low end. The seated and overhead counts are about 11% above the high end. The renderer
counts submissions before occlusion, so this cannot establish compliance with the
150k visible triangle target. Profile the tabletop scene by layer before optimizing
geometry. The desktop draw and program counts are below the provisional limits.

### Five connected players

A separate loopback check used one server with its durable journal and five WebSocket
clients in a neutral open room. Each controlled one character and sent 12 short
`StepCharacter` requests at 250 ms intervals, one batch of five at a time. All 60
were accepted in a 3.00 s window (20 per second in total). Each client received all
60 movement updates. Median acknowledgement time was 52.6 ms, p95 was 84 ms
and the maximum was 85 ms. The per-player rate was four per second, below the limit
of ten (ADR 0016). This measures a fixed input rate with local storage, without a GM
provider. Real player cadence, internet latency and maximum throughput remain unknown.

## Baseline, first milestone (2026-12-15)

Tavern, table, GM avatar, crypt map with the hero and one enemy, desktop view:

| Metric         | Value                                                    |
| -------------- | -------------------------------------------------------- |
| Draw calls     | 17                                                       |
| Triangles      | about 10,600                                             |
| Geometries     | 17                                                       |
| Textures       | 0                                                        |
| Programs       | 8                                                        |
| CPU frame time | 0.5 to 0.7 ms (software)                                 |
| Production JS  | 212 kB app + 573 kB three.js chunk (68 kB + 142 kB gzip) |

Headset baseline: **not measured**. See `docs/TESTING.md` for the procedure.

## Physical dice prototype (2026-12-15, desktop only)

Pre-simulation of one d20 throw (ADR 0025), cloud development container (Intel Xeon 2.3 GHz):
p50 1.3 ms, p95 1.9 ms, max 5.6 ms in Node over 10,000 throws; p50 1.2 ms, p95 1.8 ms in headless
Chromium. Spread over frames, the worst slice of an interactive throw was 2.5 ms against a 4 ms
budget. The optional search strategy costs p50 18 ms, p95 88 ms. **Quest: not measured**; use the
dice lab's Run check in the Quest Browser. The lab page draws one shadow map, which the game does
not (ADR 0011).

Mouse throwing (D2, ADR 0026), headless Chromium with software rendering (frames every 33 to
117 ms): release to the first frame showing the die 3 to 101 ms when the cup already covered the
die, 196 to 209 ms for an immediate click or flick, which waits for the cup's 0.12 s drop so the
die is never seen to turn. Not measured on a GPU browser or Quest.

## How to measure

- On desktop, press F2 or choose **Perf**. Record the draw limit alongside measured FPS.
  The limit follows the last draw decision, including background throttling and the display
  rate during visible dice playback. The desktop panel shows raw frame intervals without
  comparing them to the provisional headset target.
- **Frame** and **Worst** measure gaps between starts of drawn frames. **CPU** averages
  update and render submission time on drawn frames only. The first frame has a CPU
  duration before there is an interval. Subsequent windows include the interval from the
  last draw in the previous window. These measurements omit GPU time and skipped ticks'
  CPU work. The GPU sample is separate.
- **Draw calls** and **Triangles** use the last draw. During dice playback
  they include both the main scene and the separate overlay (#691). The
  following scene starts a fresh count. Geometry, texture and program
  counts describe renderer resources at the sample, including resources
  that may be idle.
- **3D pixels** reports the canvas drawing buffer in pixels. **Scene objects** counts
  meshes, lines, points and sprites enabled by the visibility hierarchy, the camera's
  layer mask and the materials in the active draw range. Each object counts once,
  including instanced and multi-material meshes. Empty batches are excluded. This
  count precedes frustum culling, portal masking and occlusion. Only the open desktop
  panel samples the main scene, at the monitor's existing refresh interval.
  The separate dice overlay stays out of **Scene objects**.
- The separate VR panel retains its existing display.
- Record each new baseline here with the date, device, browser version and scene.

## Known costs to watch

- Each miniature costs a few draw calls (body, effects, base); large encounters will need instancing
  or batching. Measure before optimizing.
- The WebXR emulator in development adds its own overhead; never measure with `?xr-emulator`.
