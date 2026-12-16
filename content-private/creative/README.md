# Private creative references • 16 December 2026

Start with [Hearth 11 and Glass 06](world/BTB-Glass-06-Hearth-11.html). Download or check out this branch and open the HTML locally. GitHub preview cannot run it. See [controls](world/Changes.md). This is a private reference build with simulated outcomes and unrevealed content. Never serve these pages, source scenes or shortcuts to players or copy them into the public engine.

## Before planning, assigning or implementing

BTB 01 checks the latest owning department notes and files against this index, the live task, approved decisions and current engine. Update the private reference when work advances. Include the relevant version, behavior to preserve, missing integration, tests and holds in the issue. Use generic descriptions publicly. The implementer should confirm which files they opened and report any access gap on the task. Resolve access before replacing existing work. Verify the integrated behavior against the reference before calling it done. An issue acknowledgment alone proves neither access nor integration.

## What to reuse

- **06 • #77 and #90** — [Art direction](world/BTB-Art-Direction-Guide.md), [scene audit](world/BTB-06-Scene-Audit.md), [readiness](world/BTB-Hearth-11-Readiness.md), world/Source and earlier Blender and GLB studies. Preserve the octagon, framing, fog, standard eye height, movement, continuous town interiors, doors, roof lift and travel to distinct maps. Try 4, F, E and W, then switch views and return. Confirm position and door continuity. Test a round trip to another map. Keep session authority, per-player visibility and discovery. Use neutral fixtures for public tests. Production integration is pending. Hearth 12 is a separate performance experiment.
- **07 • #87 and #77** — [Glass 06](world/BTB-Glass-06.html), [walkthrough](ui/BTB-Glass-06-Playtest.md), [audit](ui/BTB-07-Skills-Audit.md). The edition 02 guide is historical. Use the combined build to compare interactions, typography, focus, contrast and panel state. Match the selected miniature to its projected sheet. Mock controls do not authorize rules. Keep #87 scoped to its playtest fixes.
- **08 • #76 and #77** — Use the engine's apps/client/src/dev/dice-lab and its current issue for scope. Check the octagon with 06 and Glass controls with 07. A view change may miss the animation. Preserve the single outcome and chat entry. Never reroll, replay or require a replacement display.
- **09** — [Kokoro Voice Lab 03](voice/kokoro/README.md) for real-time generation until the owner changes direction. Use the 54 existing Aldric MP3s for the matching 18 skill prompts, three takes each. No paid one-off lines or regeneration. Adventure narration remains on hold. Keep subtitles, cancellation and speech ducking coherent. No paid calls in tests.
- **10** — [Sound Lab 01](sfx/BTB-Sound-Lab-01.html), manifest and [audit](sfx/README.txt). Enchanted Glass direction approved. 54 tabletop and 45 interface WAV candidates. Individual takes pending. Test one sound per visible event, no hidden or replayed effects.
- **11** — [Music 02](music/BTB-Music-02.html), [integration notes](music/source/README.md), [credits](music/source/apps/client/public/music/CREDITS.md) and [loop checks](music/BTB-Music-02-Check.html). Compare crossfades and speech ducking with both recorded and live voice. Combat choice provisional. Recheck seams. Do not blindly apply the historical patch.

Phase 4 is desktop only. Include travel. Use the existing eye height. A short fade is fine and optional. No new settings or VR work required. Preserve the other recorded decisions and the #71 and owner approval gates. This snapshot authorizes no implementation, spending, public redistribution or change to the fixed playtest.

Run node verify.cjs in this directory after checkout. Run rebuilds and historical lab scripts in disposable copies. They may write files and require additional dependencies.
