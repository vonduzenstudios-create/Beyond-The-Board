# Game Master profiles

**Owner rule, 2026-12-23.** Only Aldric on live Claude Haiku is in scope. Disregard all
offline GM output and comparisons with other profiles or models. Without verified live
Aldric-on-Haiku evidence, GM behavior is unverified. See [Appendix A](../PROJECT_VISION.md).

Aldric the Lawgiver is the only active GM. Other files and default flags in
`content/game-masters/` are historical data. They do not define a roadmap or require
additional design, assets, voice, tuning, playtesting or comparisons.

## Existing data (historical inventory)

| GM        | Title           | Default | Leniency  | Difficulty | Tone     | DC visibility  | Strictness | Rule of Cool | Humor |
| --------- | --------------- | ------- | --------- | ---------- | -------- | -------------- | ---------- | ------------ | ----- |
| Aldric    | The Lawgiver    |         | strict    | normal     | serious  | always-visible | 95         | 15           | 30    |
| Grimble   | The Mischievous |         | chaotic   | normal     | humorous | always-visible | 20         | 95           | 95    |
| Magnus    | The Grand       | yes     | cinematic | normal     | balanced | gm-discretion  | 35         | 95           | 60    |
| Morvane   | The Merciless   |         | strict    | hard       | dark     | always-hidden  | 80         | 50           | 15    |
| Seraphina | The Storyweaver |         | balanced  | normal     | balanced | gm-discretion  | 50         | 75           | 40    |

- **Aldric, The Lawgiver.** A meticulous scholar who runs the game exactly as written, fairly and consistently.
- **Grimble, The Mischievous.** A gleeful goblin who loves ridiculous plans and makes sure every table leaves with a story.
- **Magnus, The Grand.** A charismatic traveling bard who turns every session into a heroic legend.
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

## Rules every GM follows

Profiles change tone, pacing and how generously the GM interprets creative actions. They never
change the core rules, dice or committed difficulty. See `docs/AI_GM_SPEC.md` and ADR 0009.
