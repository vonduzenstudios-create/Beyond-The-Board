# Rules coverage

Every mechanic the game uses is listed here with its provenance and its status. Provenance values
come from `packages/rules/src/provenance.ts`:

| Tag              | Meaning                                                           |
| ---------------- | ----------------------------------------------------------------- |
| `srd-5.2.1`      | System Reference Document 5.2.1 rule as written                   |
| `srd-optional`   | Optional or variant rule from the SRD, enabled by a setting       |
| `campaign`       | Specific to an adventure or campaign                              |
| `gm-ruling`      | A ruling made by a GM during play, recorded with reason and scope |
| `homebrew`       | Original rule or content, clearly labelled                        |
| `rule-of-cool`   | A bounded creative ruling under the Rule of Cool system           |
| `implementation` | A simplification the software makes; must be listed below         |

Status: **implemented** (code and tests exist), **partial**, **planned**.

## Implemented in the first milestone

| Mechanic                                                                                          | Provenance       | Status      | Where / notes                                                                                                                          |
| ------------------------------------------------------------------------------------------------- | ---------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Creature sizes and space (Tiny to Gargantuan)                                                     | `srd-5.2.1`      | implemented | `rules/src/sizes.ts`. Table values need a final check against the official SRD 5.2.1 PDF.                                              |
| Grid movement: 5 ft per square, diagonals 5 ft                                                    | `srd-5.2.1`      | implemented | `rules/src/movement.ts`, `spatial/src/movement.ts`. Wording to be verified against the SRD 5.2.1 text.                                 |
| No diagonal step across a wall corner                                                             | `srd-5.2.1`      | implemented | Same files. To verify: whether SRD 5.2.1 keeps this as a core grid rule or a variant.                                                  |
| Move through an ally's space, can't end there                                                     | `srd-5.2.1`      | implemented | `rules/src/movement.ts`, `spatial/src/occupancy.ts`.                                                                                   |
| Can't move through a hostile creature's space                                                     | `srd-5.2.1`      | partial     | Size-difference exception (two sizes larger or smaller) not implemented. Neutral creatures are treated as blocking (`implementation`). |
| Tiny creatures occupy one whole cell                                                              | `implementation` | implemented | Several Tiny creatures can't share a cell yet.                                                                                         |
| Region-level visibility                                                                           | `implementation` | implemented | Stand-in for line of sight, light and vision: you see your region and regions through open doorways.                                   |
| Campaign settings (leniency, difficulty, tone, verbosity, lethality, transparency, DC visibility) | `campaign`       | implemented | `rules/src/campaign-settings.ts`. Stored and changeable by the host; nothing reads them mechanically yet.                              |
| Ruling categories (closed vocabulary)                                                             | `rule-of-cool`   | partial     | `rules/src/ruling-categories.ts`. Constrains GM profile data; no rulings are executed yet.                                             |

## Implemented in phase 3 step 1 (session side of adjudication)

| Mechanic                                                                                          | Provenance       | Status      | Where / notes                                                                                                                              |
| ------------------------------------------------------------------------------------------------- | ---------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Ability scores and modifiers, proficiency bonus, the 18 skills and their abilities                | `srd-5.2.1`      | implemented | `rules/src/abilities.ts`. Only for the test character and NPCs; the full character system is phase 6.                                      |
| Ability checks: d20 + ability modifier + proficiency if proficient, success when total ≥ DC       | `srd-5.2.1`      | implemented | `session/src/adjudication/resolution.ts`. No automatic success or failure on a natural 20 or 1.                                            |
| Advantage and disadvantage, cancelling each other                                                 | `srd-5.2.1`      | implemented | `rules/src/dice.ts` (`resolveRoll`).                                                                                                       |
| Help: advantage on the check if the helper is proficient in the skill and close enough            | `srd-5.2.1`      | partial     | Range 30 ft is an `implementation` choice until positions and actions exist (phase 7).                                                     |
| Dice requests with mixed terms, keep highest or lowest, flat modifiers                            | `srd-5.2.1`      | implemented | `rules/src/dice.ts`. Virtual (session RNG) or manual entry, one resolution (ADR 0019).                                                     |
| NPC attitudes (hostile, indifferent, friendly)                                                    | `srd-5.2.1`      | implemented | `rules/src/adjudication.ts`. Changed only by GM rulings within committed bounds.                                                           |
| How far one ruling may move an attitude (1 step at strict or balanced, 2 at cinematic or chaotic) | `campaign`       | implemented | `maxAttitudeSteps` reads `rulesLeniency`.                                                                                                  |
| Temporary effects (inspired, hindered, distracted, fleeing, knocked out)                          | `gm-ruling`      | implemented | Inspired gives advantage once, hindered disadvantage once; others gate preconditions. Not SRD conditions; the condition system is phase 6. |
| Doors and features with states (open, closed, locked, broken); closed or locked doors block       | `campaign`       | implemented | Changed only by `environment` rulings within the transition rules below; no lock-picking rules yet.                                        |
| Transitions: nothing changes a broken object; locking needs the key; no-roll unlock needs the key | `implementation` | implemented | `consequences.ts` (`transitionProblem`). A locked object is never broken without a check. ADR 0023.                                        |
| Access: same room or a 10 ft path to handle; 60 ft through open ways to be heard; remote controls | `implementation` | implemented | `session/src/access.ts`. A helper (`by`) acts for the actor if dealt with, able to reach, and friendly for no roll.                        |
| Custody of portable objects and keys, separate from object state                                  | `implementation` | implemented | `custody` consequence, `ItemTransferred`. No-roll taking from an NPC needs them friendly or knocked out. Not an inventory system.          |
| Action purpose limits effects (questions, talk and search change nothing physical)                | `implementation` | implemented | `purposeProblem` in `rules/src/adjudication.ts`. Whole proposals rejected, outcomes simulated before dice.                                 |
| No identical check after a failure until the approach, cost or circumstance changes               | `implementation` | implemented | `gm-stage.ts` (`repeatedCheckProblem`).                                                                                                    |
| Objective completion recorded once when its authored conditions hold                              | `campaign`       | implemented | `ObjectiveCompleted`; `completeWhen` may also require the object carried by the party.                                                     |
| Secret doors and lore found by search or told by an NPC who knows them                            | `campaign`       | implemented | Discovery only from the regions the adventure allows, or from a present NPC who knows it.                                                  |
| Finding a secret door is knowledge; a door object on its edge still has to be opened              | `implementation` | implemented | `session/src/knowledge.ts`. The vault beyond stays unseen and impassable until the door opens.                                             |
| Authored mechanisms (the shrine's worn square of stone) open their door with no check             | `campaign`       | implemented | `mechanism` on the object; applied by the GM's local ruling. Forcing it instead is still a ruling.                                         |
| No check to rediscover a known secret, repeat an object's state or change fixed scenery           | `implementation` | implemented | `gm-stage.ts` (`redundantCheckProblem`), `consequences.ts`. A plain search never changes the environment.                                  |
| Inspecting a secret's telltale finds it with no roll; a general search still needs a check        | `campaign`       | implemented | `revealedByInspecting` phrases in the adventure, applied by the GM's local ruling.                                                         |
| Room descriptions on first entry, after visible changes and on request                            | `campaign`       | implemented | Authored text plus object state descriptions; no roll, no model call.                                                                      |
| Exits placed from where the observer stands; a way back is named as such                          | `implementation` | implemented | `session/src/rooms.ts`. Carried objects are described with their carrier, not where they were found.                                       |
| Open-ended searches and questions show the roll total without a success or failure label          | `campaign`       | implemented | Owner's choice (log 02). Chosen by the check's purpose, not its skill; the narration tells what was learned.                               |
| Interaction ranges: 10 ft to interact, 60 ft to talk                                              | `implementation` | implemented | Distance is Chebyshev cells × 5 ft.                                                                                                        |
| DC shown to players per `dcVisibility`                                                            | `campaign`       | implemented | Always visible, always hidden, or at the GM's discretion (`revealDc` on the committed check).                                              |
| Automatic roll after `rollTimeoutSeconds` (default 120 s, 0 off) or a disconnect                  | `campaign`       | implemented | Always virtual; the result stands (ADR 0016 section 6).                                                                                    |

## Planned

| Area                                                                                    | Phase | Notes                                                                                       |
| --------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------- |
| Saving throws, contested checks, checks rolled by participants                          | 3, 6  | Degrees of success only as labelled settings.                                               |
| Speed limits per turn (a move is not yet limited by speed)                              | 7     | `findPath` already accepts a cost limit.                                                    |
| Difficult terrain, lock-picking and forcing doors, elevation, flying                    | 4, 7  | Door states exist (phase 3); difficult terrain multiplier exists, nothing uses it yet.      |
| Roll button and manual entry UI                                                         | 3     | Session side implemented; client UI with local play (phase 3 step 3).                       |
| Physical dice with authoritative results                                                | 5     | Result chosen by the session; die orientation chosen so the face lands without relabelling. |
| Effects: damage, healing, saves, conditions, areas, durations, concentration, resources | 6     | Data-driven, each with provenance.                                                          |
| Characters: classes, species, SRD 5.2.1 backgrounds, equipment, spells                  | 6, 7  | Original backstories for every prebuilt character.                                          |
| Initiative, actions, reactions, opportunity attacks, cover, line of sight               | 7     |                                                                                             |
| Rests, exhaustion, death saves                                                          | 7, 8  |                                                                                             |

## SRD attribution

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of
the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the
Creative Commons Attribution 4.0 International License, available at
https://creativecommons.org/licenses/by/4.0/legalcode.
