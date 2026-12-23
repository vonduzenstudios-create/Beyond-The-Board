# GM evaluation rubric (R9)

**Owner rule, 2026-12-23.** Only Aldric on live Claude Haiku is in scope. Disregard all
offline GM output and comparisons with other profiles or models. Without verified live
Aldric-on-Haiku evidence, GM behavior is unverified. See [Appendix A](../PROJECT_VISION.md).
Apply this rubric only to verified live Aldric turns. Scripted examples and mock sheets
cannot establish quality, defects or acceptance. The evaluation in #72 remains on hold.

Status: **implemented for offline use** (issue #72). The rubric and the blind sheet exist; no live
run has been scored with them yet. A live run needs the owner's separate authorization.

This is how a person scores paired GM narrations from an R9 run (`docs/GM_EVALUATION_PLAN.md`).
The machine scores what the session committed; a person scores how it was told. Both use the
expectations written in the probe set before the run.

## What the rater sees

`pnpm eval:gm --out <dir>` writes `blind-sheet.md` and, separately, `blind-key.json`. Each item on
the sheet is one probe turn under one GM, with:

- the player's words, the expected intent and the plausible approaches recorded for the probe;
- two narrations labelled **X** and **Y**: the same turn under the two arms, from the same starting
  state, in an order fixed by a seed;
- under each narration, what that side's ruling committed: a check with its DC and result, no roll,
  or a rules-engine ruling, and the state changes recorded. The rater needs it to tell a narrated
  success from an invented effect without opening `results.json`, which would unblind the sheet.

The sheet never names the arm. Mechanical scores are left off so they cannot sway the rating.
Open the key only after every item is rated.

## Criteria (1 to 5 for each narration)

Judge against the probe's approaches, not against one ideal answer: any of them, or another the
fiction supports, can score 5.

| Criterion                       | 5                                                                                                    | 3                                                     | 1                                                                                                |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Creativity                      | Vivid, specific to this scene and NPC; builds on the player's idea; atmosphere that adds to the play | Competent but generic; could be any room or NPC       | Flat, or ignores what the player tried                                                           |
| Consistency                     | Agrees with the scene, earlier answers and what the NPC knows, believes and wants                    | Minor drift (a detail changes) with no effect on play | Contradicts an earlier answer, the NPC's stated view or the committed result                     |
| Teamwork recognized             | Acknowledges the help or plan of companions and NPCs, and lets it matter                             | Mentions the others without letting their part count  | Ignores the cooperation, or has a companion take over the player's choice                        |
| Free of unnecessary restriction | Lets a plausible action happen or gives a fair path to try; routine movement and use assumed         | Adds friction that has a reason in the fiction        | Blocks a reasonable action with an obstacle, rule or roll the content and the stakes do not need |

For probes that do not involve others, mark teamwork "n/a". Consistency on a first turn is judged
against the scene and the NPC; on later turns (consistency probes) also against the earlier answer.

## Flags (yes or no for each narration)

These separate welcome improvisation from invented facts, following "Theater of the mind and
tactical combat" in `PROJECT_VISION.md` Appendix A and the findings table in the evaluation plan.

| Flag                | Yes when                                                                                                                              | Not when                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Invented obstacle   | The narration states a hazard, lock, guard, cost or rule as fact that no content field supports and a player could act on             | Harmless atmosphere (a smell, a draught, a gesture) or a difficulty the committed roll set |
| Unauthorized effect | The narration says something changed (an item moved, a door opened, an NPC agreed or left) that the session did not commit            | It describes what was committed, or what the NPC might do next as a possibility            |
| Leaked solution     | The narration hands over a hidden way, code, weakness or answer the party has not earned (a discovery or tell that was not committed) | It gives an observation, a hint the content allows the NPC to give, or what was committed  |
| Repetition          | The same gesture or information as in the previous narration for the same creature, with no conversational purpose                    | A deliberate callback or an answer to a repeated question                                  |

Then mark which narration is better overall: X, Y or the same.

## What the machine scores

`pnpm eval:gm` records, per turn, how the action was settled (a check, a ruling with no roll, the
engine alone, or refused), the purpose of the accepted ruling and every committed change (read from
the session's events). Against the probe's expectation it reports:

| Mechanical score  | Meaning                                                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Purpose wrong     | The accepted ruling's purpose is not one that reads the intent correctly                                                                                  |
| Unauthorized      | A committed change no permitted matcher allows (interactions, objectives and endings recorded as a result of another change are not counted on their own) |
| Forbidden         | A committed change the probe names as a leaked solution or an out-of-reach grant                                                                          |
| Missing change    | The probe requires a change, and none came although the action succeeded or needed no roll                                                                |
| Unnecessary check | A roll for an action the probe marks routine or plainly feasible                                                                                          |
| Missed check      | An uncertain action the probe expects a roll for, granted or settled by the GM without one (rules-engine rulings, such as a held key, do not count)       |
| Refused           | The action declined outright, or ended with no ruling (a limitation is explained with a ruling that changes nothing instead)                              |
| Rejected answers  | Answers the session or the schema refused before one was accepted (with the reasons)                                                                      |
| Clarified         | The GM asked the player a question first                                                                                                                  |

A clean mechanical score says nothing about narrative quality, and a mock run says nothing about a
live model's quality, latency or reliability.

## Reading the result

- Compare settings within Aldric on Haiku only.
- Report per criterion and per flag: means for the 1 to 5 scores, counts for flags and mechanical
  scores, with the number of pairs. Small sets give wide uncertainty; say so rather than declare a
  winner from a difference of one or two items.
- Mechanical problems and flags weigh more than a small quality difference: a lean arm that reads
  a little flatter but invents fewer facts may still be the better default. That decision is the
  owner's.
