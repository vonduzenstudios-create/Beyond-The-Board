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
