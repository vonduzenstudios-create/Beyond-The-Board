# Game design

The full product intent is `PROJECT_VISION.md` (with approved amendments in its Appendix A). This
file is the short version, with what exists today marked.

## The pitch

A virtual tabletop RPG played in VR (Meta Quest 3 and 3S) or on desktop. Players sit at a table in
a tavern with an AI Game Master whose personality, style and interpretation of the rules they choose.
The engine owns every mechanical outcome; the GM handles what a human GM would: judging creative
actions, setting checks, improvising consequences and narrating. The core promise is that players
can try things no developer scripted.

## Pillars

1. **Creative freedom with fair rules.** Any action can be attempted. The GM decides whether it
   needs a check and commits the stakes before the dice are thrown (ADR 0009).
2. **GMs that feel different.** Five profiles that change tone, pacing, leniency and how creative
   ideas are rewarded, without changing core rules (`docs/GM_PROFILES.md`).
3. **A real table.** Miniatures on a board you can turn and lean over, physical dice, a GM sitting
   across from you; later, first-person exploration of the same world.
4. **Play together.** Up to a small group of friends, desktop and VR mixed.

## Core loop

Choose a GM → the GM introduces the scene → players move miniatures and declare actions → routine
actions resolve by the rules engine; creative ones go to the GM, who commits a check → dice →
the GM narrates the confirmed outcome → the world remembers.

## Status

| Feature                                                    | Status                                        |
| ---------------------------------------------------------- | --------------------------------------------- |
| GM selection with traits, sample lines and example rulings | implemented (desktop)                         |
| Tavern, table, seated GM avatar from profile data          | implemented                                   |
| Board with dungeon map, walls, doorways                    | implemented                                   |
| Miniatures, select and click-to-move with path preview     | implemented                                   |
| Fog of war by room                                         | implemented (region level, not line of sight) |
| Per-player board rotate, zoom and slide                    | implemented on desktop; not yet in VR         |
| Campaign settings stored and changeable by host            | implemented (no UI to edit them yet)          |
| Enter VR, seated at the table, controller rays             | implemented, emulator-tested only             |
| AI GM adjudication and narration                           | planned, phase 3                              |
| Rolling checks: Roll button and manual entry of real dice  | planned, phase 3 (ADR 0019)                   |
| Physical dice                                              | planned, phase 5                              |
| Characters, combat, rules engine                           | planned, phases 6 and 7                       |
| First-person perspective                                   | planned, phase 4                              |
| Voice (TTS and STT)                                        | planned, phase 9                              |
| Traditions demonstration adventure (was The Hollow Bell)   | planned, phase 10                             |
| Online multiplayer                                         | planned, phase 12                             |

## Content in this milestone

- **The Old Crypt** (`content/adventures/proving-grounds/`): a 24 x 14 test map with an entry hall,
  narrow passage, guard room, collapsed shrine, stairs, sloped tunnel, flooded cellar and a sealed
  vault behind a secret door. It exists to exercise movement and visibility, not as an adventure.
- **Wren Ashford**, a test adventurer, and **restless bones**, a placeholder enemy. Both are
  labelled homebrew; neither has stats yet.
- **Tamsin Reed** (`test-rogue`, added with R8), the level 3 test character for authored text
  modules: a Criminal Human Rogue (Thief) built from SRD 5.2.1 options, with Thieves' Tools and no
  Darkvision. Not placed in the Old Crypt, which keeps Wren.
- **Four level 5 demonstration characters** (C4, `content/creatures/demo-*.json`): Nora
  Flintmantle (Dwarf Soldier, Fighter, Champion), Finn Larkspur (Halfling Criminal, Rogue, Thief),
  Ava Marsh (Human Acolyte, Cleric, Life Domain) and Eli Vale (High Elf Sage, Wizard,
  Evoker). Mechanics built and validated from SRD 5.2.1 options; names, looks and stories are
  approved by the owner (2026-12-16); appearance is provisional. Not placed in any adventure and not yet selectable in
  play (character sheet integration is C5).
- Five GM profiles: Magnus (default), Seraphina, Aldric, Grimble and Morvane.
