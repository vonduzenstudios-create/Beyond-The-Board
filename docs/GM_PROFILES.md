# Game Master profiles

Five GM profiles ship as data in `content/game-masters/`, validated by `GameMasterProfileSchema`
(`packages/content/src/game-master.ts`). A profile is pure data: no code, no prompts that bypass
the engine. Adding a GM means adding a JSON file; `pnpm validate:content` checks it.

Status: the profiles, the selection screen and the seated avatar are **implemented**. GM behaviour
(rulings and narration driven by the profile) is **planned** for phase 3; until then the example
dialogue and rulings shown on the selection screen are prewritten in the profile files.

## The five GMs

| GM        | Title           | Default | Leniency  | Difficulty | Tone     | DC visibility  | Strictness | Rule of Cool | Humor |
| --------- | --------------- | ------- | --------- | ---------- | -------- | -------------- | ---------- | ------------ | ----- |
| Aldric    | The Lawgiver    |         | strict    | normal     | serious  | always-visible | 95         | 15           | 30    |
| Grimble   | The Mischievous |         | chaotic   | normal     | humorous | always-visible | 20         | 95           | 95    |
| Magnus    | The Grand       | yes     | cinematic | normal     | balanced | gm-discretion  | 35         | 95           | 60    |
| Morvane   | The Merciless   |         | strict    | hard       | dark     | always-hidden  | 80         | 50           | 15    |
| Seraphina | The Storyweaver |         | balanced  | normal     | balanced | gm-discretion  | 50         | 75           | 40    |

- **Aldric, The Lawgiver.** A meticulous scholar who runs the game exactly as written, fairly and consistently.
- **Grimble, The Mischievous.** A gleeful goblin who loves ridiculous plans and makes sure every table leaves with a story.
- **Magnus, The Grand.** A charismatic traveling bard who turns every session into a heroic legend. The recommended first choice.
- **Morvane, The Merciless.** A cold, calculating skeletal noble who runs a dangerous world that rewards careful players.
- **Seraphina, The Storyweaver.** An empathetic elven storyteller who builds the game around your characters' journeys.

## Profile fields

| Field                                                                                                                                         | Purpose                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `name`, `title`, `archetype`, `isDefault`                                                                                               | Identity. Exactly one profile is the default (Magnus).                                                                                                           |
| `summary`, `personality`, `narrativeStyle`, `recommendedFor`, `temperament`, `attitudeTowardPlayers`, `preferredPacing`, `dialogueMannerisms` | Descriptions shown on the selection screen and, later, assembled into the GM's prompt.                                                                           |
| `successInterpretation`, `failureInterpretation`, `campaignIntroduction`                                                                      | How the GM frames outcomes and opens a campaign.                                                                                                                 |
| `behavior[]`                                                                                                                                  | Short behavioural rules for the prompt.                                                                                                                          |
| `traits`                                                                                                                                      | 0 to 100 indicators shown as meters: strictness, Rule of Cool, humor, improvisation, detail, drama, guidance. They describe the GM; they don't change mechanics. |
| `defaultCampaignSettings`                                                                                                                     | Starting settings. The host can override each one; overrides are stored separately and shown next to the default.                                                |
| `allowedRulingCategories`                                                                                                                     | Which consequence categories this GM may use (closed vocabulary in `rules/src/ruling-categories.ts`).                                                            |
| `voice`                                                                                                                                       | `voiceRef` for a future TTS voice and a description. No TTS yet.                                                                                                 |
| `presentation`                                                                                                                                | Portrait and avatar ids plus a procedural `figure` (build, height, outfit, palette, accessories, effects) used for the seated avatar and chair runes.            |
| `exampleDialogue`                                                                                                                             | At least two sample lines for the selection screen.                                                                                                              |
| `exampleRulings`                                                                                                                              | One prewritten ruling per comparison scenario, so players can compare GMs on the same situation.                                                                 |

## Comparison scenarios

`content/game-masters/scenarios/` holds situations every profile answers: _The skeleton in disguise_
and _The chandelier swing_. All five profiles cover both scenarios; the validator checks that each example ruling names a
real scenario.
Phase 3 runs the same scenarios through the live AI to test whether the five GMs actually play
differently (owner decision Q3).

## Rules every GM follows

Profiles change tone, pacing and how generously the GM interprets creative actions. They never
change the core rules, dice or committed difficulty. See `docs/AI_GM_SPEC.md` and ADR 0009.
