# Beyond the Board · Hearth 11 playtest readiness

**Private working sheet · 16 December 2026 · Contains spoilers**  
Keep this sheet, the full scenes and the rehearsal builds out of public client bundles and blind test packets.

## What can run today

| Session | Readiness | Next step |
| --- | --- | --- |
| Internal art walkthrough | Ready on desktop | Check landmarks and the return trip with a fresh pair of eyes. |
| R8 AI GM comparison | Independent of Hearth | Finish the existing private review and run the accepted module with the mock GM before any separately authorized live comparison. |
| Combined 3D playtest | Integration pending | Prove one complete journey in the game client before dressing all the remaining interactions. |
| Quest 3 / 3S | Unmeasured on device | Reduce scene cost and measure on hardware. |

R8 uses one logical location. Hearth has a continuous surface scene and a separate underground scene. The player can see a descent without changing how the engine stores the adventure. The current module begins inside the Copper Hen and covers the immediate street and yard. Treat the wider village as a private visual rehearsal until its playable bounds are agreed. A village prologue would be an adventure decision.

## First acceptance run

**Suggested for desktop, after approval for integration.** Run the same route in Seat, Board and first person. Use the mock GM and a fresh save. Start in the common room as Tamsin. The standalone Glass build still uses Wren and simulated actions.

1. Speak to Mabel, accept the job and check Hilda’s position. Switch views while standing by the door. Verify that the same characters and eligible actions are available in each view.
2. Open the street door. Verify the well, flags and road line up from both sides. Walk out and back. The roof lifts on the table, the door stays open and the visit does not reset the conversation.
3. Have the game reject an unavailable interaction. The object must retain its prior appearance. Then open the hatch and descend. Check the stair landing, facing, follower and local camera.
4. Save below, reload, climb back and verify the same door, hatch, party and journal state. Reset to a fresh session and verify discovery does not carry over. Repeat with Hilda in a narrow passage.
5. From a fresh save test the alternate route. Confirm that hidden exits cannot be picked, highlighted or identified before discovery. Check the return to the yard, then the two separate passage controls from their respective sides.

**Stop the expansion if** a player can bypass an obstacle, trigger a consequence twice, receive a spoiler, or return to a different state than the session holds. Keep the existing Old Crypt regression checks green.

## Concrete differences to resolve

| Observation | Acceptance requirement |
| --- | --- |
| Hearth runs its own movement, collisions and object actions. The game already projects a player view and synchronizes its map and figures. | Treat input as a request. Drive doors, followers, revealed rooms, lights and props from confirmed state. Keep pan, zoom and tilt local. Preserve room-level interaction where the rules allow it. |
| The village is wider than the R8 street. Its continuous 3D coordinates differ from the module’s 36 × 31 grid. | Check entrance, stair and culvert endpoints individually. Do not apply a single scale and offset to the whole set. Check paths around the tables and bar in both directions. |
| The prototype rings the bells when the player crosses the line. R8 leaves this to a ruling. | Disable the local trigger in the game. Only play the appropriate visual and sound cue after the outcome is confirmed. Check the disabled and muffled cases. |
| The prototype moves the chest lid as soon as the room is shown. The module masks the chest’s identity. | Hold the movement, names and other clues until the player is entitled to see them. Check labels, picking, narration, audio and assets as well as geometry. |
| The private walkthrough contains all meshes, shortcuts and review poses. | Keep rehearsal tools out of tester builds. Supply only player-safe content. Confirm the client cannot request, inspect or infer an undiscovered passage from a prompt or hidden mesh. |
| The private R8 notes document limitations around followers, NPC departures and item access. | Retest on the actual engine revision before the session. Record unresolved cases for the engine owner. Do not fake state changes in artwork. |

## Rendering baseline

An instrumented scratch copy of Hearth 11 recorded Three.js renderer counters in offline desktop Chrome at 1440 × 900, one sample per complete frame including the room, board, rail and glass passes. Five consecutive frames matched at each stop. Counts cover submitted geometry, including triangles that can be hidden by the portal mask. They cannot predict headset frame rate.

| View | Draw calls | Triangles submitted |
| --- | ---: | ---: |
| Riverside village · Seat | 87 | 561,286 |
| Riverside village · Board | 75 | 561,962 |
| The Copper Hen · Board | 51 | 546,062 |
| The Copper Hen · Walk | 21 | 523,384 |
| Cask Cellar · Board | 33 | 235,254 |
| Workshop · Board | 32 | 199,770 |
| Strongroom · Board | 46 | 266,542 |

The [provisional budget](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/main/docs/PERFORMANCE_BUDGET.md) targets fewer than 150,000 visible triangles, fewer than 100 tavern draw calls and at least 72 Hz on Quest. The town mesh alone contains 166,302 triangles. Test spatially grouped village meshes with simpler distant houses and foliage. Keep the street visible through doors and windows. Compare the same views after each change and watch draw calls as well as triangle counts. Profile the headset before setting final limits.

## Private placement checklist

The following rows were extracted from the [private R8 proposal](https://github.com/vonduzenstudios-create/Beyond-The-Board-Content/pull/1) at `34cda1c`. All 31 object records and seven placements resolve to named regions in the proposal. These are starting cells in the engine layout. Visual alignment, collision and interaction coverage still need verification. Refresh this list when the module changes. Never use it as runtime content.

| Private ID | Region or connection | Grid x, y | Initial state or check |
| --- | --- | --- | --- |
| `cellar-hatch` | Cellar stairs ↔ Common room | 10, 22 ↔ 10, 23 | closed |
| `front-door` | Common room ↔ Street | 7, 28 ↔ 7, 29 | closed |
| `west-window` | Common room ↔ Street | 4, 28 ↔ 4, 29 | closed |
| `east-window` | Common room ↔ Street | 9, 28 ↔ 9, 29 | closed |
| `brick-gap` | Cask cellar ↔ Gap in the brickwork | 13, 17 ↔ 14, 17 | open |
| `receiving-hall-north-door` | North passage ↔ Receiving hall | 19, 13 ↔ 19, 14 | closed |
| `counting-room-door` | Counting room ↔ North passage | 19, 10 ↔ 19, 11 | closed |
| `receiving-hall-east-door` | Receiving hall ↔ East passage | 22, 17 ↔ 23, 17 | closed |
| `workshop-north-door` | Strongroom passage ↔ Locksmith's workshop | 30, 13 ↔ 30, 14 | closed |
| `strongroom-door` | Strongroom ↔ Strongroom passage | 30, 11 ↔ 30, 12 | closed |
| `yard-slab` | Culvert ↔ Rear yard | 4, 20 ↔ 4, 21 | closed |
| `counting-room-panel` | Spur behind the counting room ↔ Counting room | 19, 4 ↔ 19, 5 | closed |
| `strongroom-panel` | Spur behind the strongroom ↔ Strongroom | 30, 4 ↔ 30, 5 | closed |
| `job-board` | Common room | 8, 28 | Check prop and target |
| `yard-drain` | Rear yard | 4, 21 | Check prop and target |
| `flour-bin` | Cask cellar | 13, 16 | Check prop and target |
| `edmunds-cap` | Cask cellar | 13, 17 | Check prop and target |
| `brass-scales` | Receiving hall | 17, 14 | Check prop and target |
| `bess-remains` | Receiving hall | 17, 15 | Check prop and target |
| `guild-badge` | Receiving hall | 21, 19 | Check prop and target |
| `oak-desk` | Counting room | 17, 6 | Shares cell with ledger |
| `guild-ledger` | Counting room | 17, 6 | Shares cell with desk |
| `brass-hens` | Counting room | 18, 6 | Check prop and target |
| `southwest-cabinet` | Counting room | 16, 10 | Check prop and target |
| `floor-box` | Counting room | 20, 9 | locked |
| `reserve-coins` | Counting room | 20, 9 | Check access to box |
| `iven-letter` | Counting room | 20, 9 | Check access to box |
| `warning-line` | Locksmith's workshop | 30, 14 | Gate clue on discovery |
| `workshop-pry-bar` | Locksmith's workshop | 27, 15 | Check prop and target |
| `edmunds-tool-roll` | Locksmith's workshop | 33, 19 | Use visible state |
| `strongroom-mat` | Strongroom | 30, 5 | Check prop and target |
| `hero` | Common room | 7, 28 | Tamsin Reed |
| `mabel` | Common room | 10, 25 | Check identity and facing |
| `hilda` | Common room | 7, 27 | Check following |
| `edmund` | Strongroom | 27, 7 | Check release and escort |
| `oswald` | Strongroom | 30, 8 | Check identity and facing |
| `bernard` | Strongroom | 28, 7 | Check identity and facing |
| `strongroom-chest` | Strongroom | 34, 8 | Use projected identity only |

## References

[Roadmap](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/main/docs/ROADMAP.md) · [Module privacy](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/main/docs/decisions/0024-adventure-modules.md) · [Client scene synchronization](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/main/apps/client/src/app/scene-sync.ts) · Hearth 11 · Enchanted Glass 06 with Hearth 11
