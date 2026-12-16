# GM evaluation plan (R9)

Status: **planned**. Nothing here runs yet. Every paid run needs the owner's separate
authorization and budget. The free parts (mock runs, token counts) need none.

R9 compares GM configurations on the same mechanics and the same scripted actions. Each question
below is one **arm**, changed alone against a baseline, so its effect can be read on its own.

## Arms

| Arm                              | Baseline                       | Variant                      | Status of the variant |
| -------------------------------- | ------------------------------ | ---------------------------- | --------------------- |
| Context richness (ADR 0024 D2)   | `contextRichness: "full"`      | `"lean"`                     | implemented (R4b)     |
| Prompt simplification            | prompts before PR 31           | prompts after PR 31          | in review (PR 31)     |
| Lighter check answers (ADR 0030) | full check schema              | defaulted and derived fields | proposed              |
| Compact answer format            | full JSON Schema in the prompt | compact description (below)  | design only           |

The baseline is the configuration on `main` when R9 starts. Earlier variants are compared by
checking out their commit.

### Compact answer format (experiment design)

Today the adjudication prompt ends with the full JSON Schema of the answer (14,979 characters).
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

Every run starts with `pnpm bench:gm --estimate` (free) and needs `--live --confirm-spend` plus
the owner's authorization. Runs count against the same ledger and limits as play.
