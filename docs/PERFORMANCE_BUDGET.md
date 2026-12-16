# Performance budget

Targets are for Meta Quest 3 and 3S in the Quest Browser. **No headset measurements exist yet.**
Desktop numbers below come from headless Chromium with software rendering (SwiftShader), so their
frame rate means nothing; draw calls and triangle counts are what matter.

## Targets (provisional)

| Metric          | Quest 3 / 3S target                       | Notes                                        |
| --------------- | ----------------------------------------- | -------------------------------------------- |
| Frame rate      | 72 Hz minimum, no dropped-frame spikes    | 90 Hz where the scene allows                 |
| CPU frame time  | under 8 ms (main thread, scene and logic) | Measured by `PerfMonitor` as `cpuMs`         |
| Draw calls      | under 100 for the tavern scene            | Merged static geometry, instanced map pieces |
| Triangles       | under 150k visible                        |                                              |
| Textures        | as few as possible; currently 0           | Vertex colours instead of a palette texture  |
| Shader programs | under 15                                  |                                              |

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

- Desktop: press F2 or the Perf button. The overlay shows FPS, frame time, worst frame, CPU time,
  draw calls, triangles, geometries, textures and programs (`packages/rendering/src/perf/`).
- VR: with the overlay toggled on before entering VR, a small canvas panel near the player's seat
  shows the same numbers.
- Record each new baseline here with the date, device, browser version and scene.

## Known costs to watch

- Each miniature costs a few draw calls (body, effects, base); large encounters will need instancing
  or batching. Measure before optimizing.
- The WebXR emulator in development adds its own overhead; never measure with `?xr-emulator`.
