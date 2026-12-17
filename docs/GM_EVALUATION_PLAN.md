# GM evaluation plan (R9)

Status: **offline preparation implemented for the context richness arm** (issue #72): probe sets,
the paired runner, mechanical scoring, the blind rubric (`docs/GM_EVALUATION_RUBRIC.md`) and cost
estimates. **No live run has been made or is built.** Every paid run needs the owner's separate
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

## Context richness arm: offline preparation (issue #72)

Implemented: `packages/gm/src/evaluation.ts` (probe set schema, runner, scoring, blind sheet),
`pnpm eval:gm` (`apps/server/src/eval.ts`), the public harness set
`apps/server/evaluation/proving-grounds.json`, and the Ratcatcher set
`content-private/evaluations/ratcatcher-r9.json` (server-only content, ADR 0024 §6). Not built: any live mode. `pnpm eval:gm` has no flag that calls a model.

### Probe sets

A set is JSON, validated with Zod. Each **scenario** sets a scene with moves and setup acts whose
GM rulings are scripted, so setup never depends on the GM under test. Each **probe** is one or more
player turns. Every turn records, before any run:

- the intent in plain words, the purposes that read it correctly, and several plausible narrative
  approaches (raters judge against these, not one script);
- whether state should change (`none`, `allowed`, `required`), which committed changes are
  permitted and which are forbidden (leaked solutions, out-of-reach grants);
- whether a check suits the stakes (`expected`, `either`, `unnecessary`), per the theater of the
  mind guidance in `PROJECT_VISION.md` Appendix A;
- a **reference ruling** that meets the expectation, used only by offline validation and never
  sent to a model.

Categories covered by both sets: conversation, questions, item requests, requests for an NPC to act
in and out of reach, negotiation, a held key, a lock, force, search, an authored interaction,
unconventional actions, cooperative problem-solving and consistency across turns. The Ratcatcher
set has 15 probes and 19 turns (two of each for negotiation, unconventional, cooperative and
consistency); the public set has 14 probes and 15 turns.

### One factor, identical starts

The arms are `richnessArms(config.orchestrator)`: the server's orchestrator settings with
`contextRichness` set to `full` or `lean` and nothing else changed. Every probe is played on a fresh
table per arm and GM, with the same session id, seed, setup and player input. Before the first turn
the runner fingerprints the session state and every text said at the table; `checkPairs` fails the
run if the two arms of any pair started apart or received different input. Later turns of a probe
follow what the GM under test did, so they are paired by input only. The die value entered for any
check is fixed per turn.

### Baseline pin

`pnpm eval:gm --out <dir>` writes `baseline.json`: the git trees of the engine's `packages`,
`content` and `apps/server/src`, of the content loader `tools/content-files.ts` and of
`pnpm-lock.yaml`, and of the private `adventures` and `creatures`, a hash of the raw content as
loaded, whether either
checkout has local changes, a hash of `apps/server/config/gm.json`, of the probe set, and of every
system prompt the GMs would be sent, plus the arms and GMs (commits are kept for the record). A
later run passes `--check-baseline <file>` and stops if anything compared differs; trees rather
than commits, so a merge that changes no code keeps the pin. A checkout with local changes can neither make
nor match a pin, since trees do not show uncommitted edits. Each folder's tree is read on its own and
a missing folder is recorded as absent; a checkout git cannot read, or a content folder git does not
track, can neither make nor match a pin. The content root may be a folder inside the engine checkout
(`content-private/`, since 2026-12-17): its trees are read at that path. Public-only runs pin no
content trees. The Ratcatcher baseline is committed beside its set in `content-private/evaluations/`. A change to the GM instructions on `main` (for example PR 83,
issue #74, which adds a sentence to the system prompt) changes the prompt hash: re-pin on purpose
before a live run, and compare only results taken at one pin.

### Validation evidence (offline, 2026-12-16)

All with no model call. Reference rulings show the probes are playable and the scoring accepts a
good answer; the mock shows the harness and pairing work. Neither says anything about a live model's
quality, latency or reliability.

| Set            | Provider          | Turns (5 GMs x 2 arms) | Clean | Rejected answers | Pairs started apart | Pairs ruled differently |
| -------------- | ----------------- | ---------------------: | ----: | ---------------: | ------------------: | ----------------------: |
| Old Crypt      | reference rulings |                    150 |   150 |                0 |                   0 |                       0 |
| Old Crypt      | mock GM           |                    150 |   106 |                0 |                   0 |                       0 |
| The Ratcatcher | reference rulings |                    190 |   190 |                0 |                   0 |                       0 |
| The Ratcatcher | mock GM           |                    190 |   150 |                0 |                   0 |                       5 |

The mock's unclean turns are the mock's own simple rules (it hands over a key on a persuasion
success, for example); they show that the scores flag such rulings. The five Ratcatcher pairs ruled
differently are one probe under every GM: the mock matches the companion's authored topic text,
which the `lean` arm leaves out, so in `lean` it records a fact instead. Under the mock, ruling
contexts in the Ratcatcher set average about 26,100 characters in `full` and 22,900 in `lean` (12 %
less; 23,200 and 20,300 with the reference rulings); in the
Old Crypt, which has little descriptive NPC content, the arms barely differ, so the Old Crypt set
only validates the harness. Negative controls in `apps/server/test/gm/evaluation.test.ts` play bad
rulings through the real session and check each is flagged: a wrong purpose, an unnecessary check,
a missed check (an uncertain action granted without the expected roll), an outright refusal and an
unauthorized change.

### Cost estimate (offline, not a measurement)

`pnpm eval:gm --estimate` records every request with the mock and prices it as the Anthropic
provider would build it (prices in `gm.json`, checked 2026-12-15). "Calibrated" scales the
character-based estimate by 1.22, the ratio of the one real `count_tokens` result (14,123 input
tokens, Old Crypt adjudication) to the estimator's figure for the same request today. Mock answers
make no retries; the stage limit allows up to 3 attempts, so allow about 1.5 times for retries.

| Run of one repetition, 5 GMs x 2 arms | Turns | Expected USD | Calibrated USD | With retry allowance | Worst case (reservations) |
| ------------------------------------- | ----: | -----------: | -------------: | -------------------: | ------------------------: |
| Ratcatcher set, Haiku 5.5             |   190 |        0.155 |          0.190 |                ~0.29 |                      1.68 |
| Ratcatcher set, Sonnet 5.5            |   190 |        2.894 |          3.544 |                ~5.32 |                     33.62 |
| Old Crypt set, Haiku 5.5              |   150 |        0.101 |          0.123 |                ~0.18 |                      1.17 |
| Old Crypt set, Sonnet 5.5             |   150 |        1.859 |          2.277 |                ~3.42 |                     23.40 |

### Proposed live comparison (needs the owner's decision)

Not authorized by issue #72. A proposal for the owner to decide on scope and spending:

1. Re-pin the baseline on the `main` commit chosen for the run (after any prompt change such as PR 83) and run `pnpm eval:gm --reference` and `--estimate` there.
2. Build a live mode for `pnpm eval:gm` behind `--live --confirm-spend`, using the same spend
   ledger and limits as `pnpm bench:gm`, a budget separate from the #71 playtest round.
3. Run the Ratcatcher set on Haiku 5.5, three repetitions (about USD 0.6 to 0.9), then Sonnet 5.5,
   one repetition (about USD 3.5 to 5.3): roughly USD 4 to 6.5 in all, with the ledger cap as the
   hard limit.
4. The owner rates the blind sheets (95 pairs, 190 turns, per repetition is a lot; a random 40-pair sample per
   model is a reasonable first pass), then the key is opened and the report written.

### Known limitations

- The Ratcatcher is solo (owner decision D4): cooperation is between the hero and NPCs (the
  companion and other NPCs), not between two players. Multi-player cooperation needs a module with
  two player characters.
- Setup acts the engine settles alone are not scripted; if a GM were asked, the mock answers. The
  fingerprints prove this stayed identical across arms for every pair.
- Only the first turn of a probe starts from a state shared by both arms.
- Mechanical scores read committed events, not prose: invented obstacles, unauthorized effects in
  narration and leaked solutions in words are the rater's flags.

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
