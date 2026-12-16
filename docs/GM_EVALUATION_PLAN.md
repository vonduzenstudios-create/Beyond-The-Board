# GM evaluation plan (R9)

Status: **planned**. Nothing here runs yet. Every paid run needs the owner's separate
authorization and budget. The free parts (mock runs, token counts) need none.

R9 compares GM configurations on the same mechanics and the same scripted actions. Each question
below is one **arm**, changed alone against a baseline, so its effect can be read on its own.

## Arms

| Arm                                      | Baseline                       | Variant                             | Status of the variant          |
| ---------------------------------------- | ------------------------------ | ----------------------------------- | ------------------------------ |
| Context richness (ADR 0024 D2)           | `contextRichness: "full"`      | `"lean"`                            | implemented (R4b)              |
| Prompt simplification                    | prompts before PR 31           | prompts after PR 31                 | merged (PR 31, 7c55cbc)        |
| Lighter checks, tier A: defaulted fields | schema from the output side    | schema from the input side          | merged (PR 33, cee6ce0)        |
| Lighter checks, tier B: derived fields   | tier A                         | `permitted` and `ability` derivable | proposed (ADR 0030), not built |
| Compact answer format                    | full JSON Schema in the prompt | compact description (below)         | design only                    |

The baseline is the configuration on `main` when R9 starts. Merged variants are compared by
checking out the commit before and after them: PR 31 against its parent, PR 33 against its
parent. Each arm changes one thing, so tiers A and B are measured separately:

- **Tier A** is measured against the commit before PR 33, which still has the PR 31 prompts. The
  prompt sentence PR 33 changed is part of the arm.
- **Tier B**, if it is approved and built, is measured against tier A on the same commit. To make
  that possible it would ship behind one configuration value, off until R9 reports, so the only
  difference between the two runs is whether the model may leave the fields out. Its measures
  also count how many checks were derived, and so committed, against checks with written bounds.

### Free measurements already taken

Input tokens per call, from the free `count_tokens` preflight on the owner's PC (identical for
Haiku and Sonnet), with the Old Crypt default session:

| Stage                 | Before PR 31 | After PR 31 | After PR 33 |
| --------------------- | -----------: | ----------: | ----------: |
| adjudication          |       15,997 |      14,167 |      14,123 |
| interpretation        |        9,711 |       8,804 |       8,774 |
| narration             |        3,149 |       2,784 |       2,784 |
| interpret-and-narrate |        9,068 |       8,069 |       8,039 |

Worst-case Sonnet reservation for one adjudication: $0.1408, $0.1255, $0.1251. The last column
was taken at cee6ce0, which also includes C2b (PR 30, merged between PR 31 and PR 33), so its
small change is not attributable to tier A alone. Either way tier A barely changes prompt size; its expected effect is on first-attempt acceptance, which needs a paid run.

### Compact answer format (experiment design)

Today the adjudication prompt ends with the full JSON Schema of the answer (14,770 characters
since PR 33).
The variant replaces it with a short, hand-written description of the same answer: each decision
kind, its fields, and which fields are optional. Validation is unchanged: the same Zod schemas
check every answer, so a format the description gets wrong shows up as rejected answers, never
as accepted wrong ones.

- **Switch:** one configuration value per profile, `answerFormat: "schema" | "compact"`, default
  `"schema"`. Both formats ship side by side for the experiment, and nothing else differs between
  the arms.
- **Drift guard:** a test fails if a field, kind or enum value in the Zod schema is missing from
  the compact description, so the two cannot drift apart.
- **What it could unlock:** a smaller schema might fit the API's constrained output again
  (structured outputs for adjudication). Whether it does is measured with the free token count
  and one unbilled request, not assumed.
- **Not built** until the owner approves the experiment.

## Measurements, per arm and per GM profile

| Measure                       | How                                                                                             | Paid            |
| ----------------------------- | ----------------------------------------------------------------------------------------------- | --------------- |
| First-attempt acceptance rate | share of actions whose first answer the session accepts                                         | yes             |
| Retries per action            | attempts before acceptance, by rejection kind                                                   | yes             |
| Give-ups and clarifications   | actions ended with no ruling, or asked again                                                    | yes             |
| Latency                       | time to first token and total, per stage (already recorded per call)                            | yes             |
| Token usage                   | input, cached and output tokens per stage; the free preflight count for prompt size             | input size free |
| Cost                          | USD per action and per run from the spend ledger                                                | yes             |
| Intent accuracy               | the purpose and the ruling against an expected reading for each probe (labelled before the run) | yes             |
| Narrative quality             | blind side-by-side ratings by the owner of paired narrations                                    | yes             |

The probe set is neutral, scripted actions, kept in the repository. They cover conversation,
questions, item requests, requests for an NPC to act (in and out of its reach), negotiation, a
held key, a lock to pick, force, search, and an authored interaction. Each probe carries its
expected purpose and whether state should change, so intent accuracy is scored mechanically.
Narrative quality is judged by a person.

### Narrative quality findings to score (live playtest, 2026-12-16)

Recorded from a Haiku playtest with Magnus (forensic analysis of 2026-12-16). No prompt
instructions are added for them yet; R9 measures how often they occur, per GM profile and model,
before anything is changed.

| Finding                                              | Example from the playtest                                                                                   | How it is scored                                                                                    |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Repetitive NPC gestures and descriptions             | the warden lifts or lowers his lantern in all four narrations                                               | the same gesture or descriptive detail for one creature in consecutive narrations                   |
| Repeated information without conversational purpose  | the same warning about a step given in two consecutive turns                                                | information already given in `recent` repeated when nobody asked and nothing changed                |
| Invented environmental hazards                       | a cracked step on the stair, which no content mentions                                                      | a hazard or obstacle stated as fact that is in no content field                                     |
| Unsupported threats or consequences                  | "I'll raise the alarm and let the wardens sort out your tale", with no alarm or other warden in the content | a threatened consequence no committed outcome and no content can deliver                            |
| Atmospheric improvisation versus consequential facts | smell of lamp smoke (harmless) versus a hazard the player may act on                                        | labelled per invented detail: atmosphere (allowed and encouraged) or a fact a player could act upon |

The last row is the distinction the others depend on: improvised atmosphere is welcome; what
needs measuring is invented detail that players may treat as an adventure fact or a mechanical
threat. Scoring is by a person, blind to the arm, on the same paired narrations as the quality
rating.

Every run starts with `pnpm bench:gm --estimate` (free) and needs `--live --confirm-spend` plus
the owner's authorization. Runs count against the same ledger and limits as play.
