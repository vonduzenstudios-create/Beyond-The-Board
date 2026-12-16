# BTB 06 · Characters and environments

**Private scene audit · 16 December 2026 · [Main at 17edaf2](https://github.com/vonduzenstudios-create/Beyond-The-Board/commit/17edaf29ba9c4751da3959b28419b378d099e79c)**

**Ready for private desktop art review.** The indoor view and street read as one place. Keep the full wall heights and the current art. The outstanding questions are whether Glass shows the character the session selected and whether Quest 3 and 3S can sustain play after the second map has loaded.

## Scope and approvals

| Status | Evidence |
| --- | --- |
| Owner-approved | Hearthcarved, octagonal viewing portal, independent personal views, static heroic stylized miniatures for now, continuous street-level interiors and yards. The door and windows belong to the town. A separate underground space can have a visible transition. |
| Current private references | BTB-Art-Direction-Guide.md · edition 31. BTB-Hearth-11.html is the walkthrough. BTB-Glass-06-Hearth-11.html pairs it with the interface. BTB-Hearth-12.html isolates rendering experiments. |
| Integrated on main | The [client scene synchronizer](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/apps/client/src/app/scene-sync.ts) reads the player view for map discovery, creatures, display figures, committed movement and GM selection. The full Hearth set, private Glass demo and experimental culling remain separate. |
| Still open | Final miniature assets, the exact tavern dressing, portal shader, camera defaults, hardware budgets and production integration. The story and playable bounds remain with Adventure. Glass owns legibility. Tabletop owns transforms and interaction. |

The [roadmap](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/docs/ROADMAP.md) keeps Phase 3 text-only. The [vision](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/PROJECT_VISION.md) sections 10–11 and 17–18 plus Appendix A require one authoritative world and headset measurement. The relevant [decisions](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/docs/decisions/README.md) are 0003–0006, 0011, 0014–0015, 0024 and 0027. Private scene payloads stay out of public bundles. Visibility for rendering cannot establish discovery or knowledge.

## Combined desktop checks

Offline Chrome 158.0.8127.108, default Glass settings. Opened the front door on foot, crossed it, changed views, inspected the scout and walked back out. The same surface frame stayed mounted. The door stayed open, the roof lifted at the table indoors and returned outside. The well, flags, paving and bridge line up through the doorway. No page errors or outgoing HTTP requests were recorded during the route.

- **Seat** gives the best sense of scale. The inn facade hides much of the interior from the front. The scout was visible at the threshold. This is an expected trade-off with full-height walls.
- **Board** gives the clearest separation between the two figures, chairs and bar. In the 1440 × 900 test the scout's screen center moved from x = 549 to x = 720 when the side panel collapsed. Both clicks opened the sheet.
- **Walk** makes the continuous street easy to recognize. Opening the sheet at the doorway and dismissing it retained the character position. The prototype still uses its own simulated character.
- **6 of 6 checks passed.** Clicked the scout at its projected center in Board and Seat with the panel expanded and collapsed, then on a tilted Board at 1440 × 900 and 1280 × 720. In each case the sheet opened. Closing it preserved the reported camera pose, character position, location and door state. This checks click alignment at known positions. It does not establish target discovery by new players.

## Measured load and rendering cost

Each page was loaded three times from local disk in a fresh browser context at 1440 × 900, pixel ratio 1. Times run from navigation to two animation callbacks after the loading screen cleared and the canvas was ready. Local caches may be warm. The sizes are raw HTML, including embedded assets. These are desktop observations only.

| Private build | Bytes | Median ready | Range |
| --- | ---: | ---: | ---: |
| Hearth 11 | 18,024,550 | 969 ms | 848–1,325 ms |
| Glass 06 with Hearth 11 | 22,350,799 | 952 ms | 917–1,215 ms |
| Hearth 12 | 10,065,094 | 721 ms | 667–796 ms |

No speed advantage can be inferred from the small difference between the first two medians. The combined page adds 4,326,249 bytes. The tavern and surface payloads match across all three builds by decoded SHA-256. The lower map matches in both walkthroughs and is absent from Hearth 12.

**Memory risk.** The combined page starts with one live WebGL context. After visiting the lower map, two 1440 × 900 WebGL drawing buffers remained allocated, one hidden, through two round trips using the private travel shortcuts. There was no third context. This is retention, not evidence of simultaneous rendering or a leak. The three unpacked binary payload lengths were 4,881,376, 22,964,152 and 21,392,995 bytes. These sizes do not measure peak memory or GPU residency.

| Hearth 12 desktop sample | Submitted triangles | Calls |
| --- | ---: | ---: |
| Seated, all effects | 561,286 | 87 |
| Seated, rim and reflections disabled | 555,416 | 84 |
| Overhead | 561,962 | 75 |
| Closed inn, all groups | 523,384 | 21 |
| Closed inn, five exterior groups hidden | 143,942 | 16 |
| Open doorway with street | 524,168 | 37 |

The earlier 13-view pixel comparison matched for the closed-inn experiment. The 72.5% reduction concerns submissions in one pose. It does not predict frame-time gains or cover leaning, open windows or moving through doors. The [provisional budget](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/docs/PERFORMANCE_BUDGET.md) sets an initial target below 150k visible triangles inside the vision's broader 100–300k range. Submissions across passes include occluded geometry. Neither number is a headset limit.

**Hardware results pending.** Use BTB-Hearth-12-Quest.zip at 72 Hz and 100% requested scale for both comparisons and the doorway. Record the actual refresh rate, eye dimensions, callback intervals and any visual changes. Try 90 Hz if stable. The full map-switch memory test belongs to a later authorized build. Hearth 12 cannot cover it. No headset FPS, GPU memory or frame-time benefit is estimated here.

## Asset provenance

The [production license log](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/docs/ASSET_LICENSES.md) describes procedural assets. The private build scripts and model notes identify the studio-built tavern, GM stand-in, octagon, village, houses, villagers, dressing and dungeon pieces. The scout and knight adapt Elf and Knight_Male from the [Quaternius Ultimate Animated Character Pack](https://quaternius.com/packs/ultimatedanimatedcharacter), marked CC0 by the creator. The earlier Wizard is part of the miniature study. The tavern GM was constructed separately. The adaptation notes cover static poses, proportions, colors, clothing, equipment and bases. The local glTF originals have embedded buffers and no image entries.

| Source under C:/Assets/Models/Characters/Quaternius/glTF/ | SHA-256 of local file |
| --- | --- |
| Elf.gltf | f1f480b79f274a20e414eaa0a2c76bd2aa40ac8e29f1178d6208af74cc69eb88 |
| Knight_Male.gltf | 7d71328d850869b2afca41cbe5436f8be19cefb6cd996afaff3e8a7b870188af |
| Wizard.gltf | baa9cd2d9f1ab3452d6e47d6efc5d4c6c8381fe16a44fc710df46bf16bc7fce8 |

Original acquisition dates remain unverified. Filesystem timestamps alone cannot establish them. Before importing any selected model, verify its original package or reacquire it from the creator, record the date, creator, URL, CC0 terms, attribution status, modifications and final repository path. These hashes identify local copies only. Keep Glass portrait provenance with UI.

## Smallest Glass integration test · proposed, unsent

**One request for Glass.** In a private mock view, bind the selected visible miniature to the matching projected sheet by entity ID. Reuse the current inn doorway and a single character whose display name differs from the Glass placeholder. The six desktop clicks already establish alignment. They cannot detect a hardwired character.

**Pass when** selecting that miniature in Board opens the projected character, closing the sheet and changing to Seat with the sidebar collapsed opens the same character again, and neither inspection changes the door, character position, personal board pose or session state. No gameplay command should be issued for inspection. Use synthetic data only. No new art, adventure content or rules are needed.
