# ADR 0030: Lighter check answers from the GM model

Status: **Proposed** (owner supports it in principle, 2026-12-16; design for review before any
implementation). Nothing here is implemented.
Date: 2026-12-16

## Context

The live adjudications recorded on 2026-12-16 lost every model answer that asked for a check. Two
causes are already fixed: null written for an absent optional field, and a misplaced `purpose`
(PR 28). The third remains. The model is asked to write more than validation needs.

- The JSON Schema sent to the model (`toApiSchema`, `apps/server/src/gm/output-schema.ts`) is
  generated from the output side of the Zod schema (`io: "output"`). Every field with a default
  is therefore listed as required. A `check` must carry 11 required fields: `ability`, `purpose`,
  `dc`, `advantage`, `revealDc`, `successText`, `failureText`, `permitted`, `outcomes`,
  `interpretation` and `preconditions`. `CheckSpecSchema` (`packages/rules/src/adjudication.ts`)
  already defaults `advantage`, `revealDc`, `interpretation`, `preconditions` and `purpose`.
- The adjudication prompt told the model to write `interpretation` and `preconditions` anyway.
  The orchestrator then overwrites `interpretation` from configuration and normalizes
  `preconditions` (`decisionCommand`).
- `permitted` must cover every outcome or the session rejects the check ("outside permitted").
  For most checks the model writes the same consequences twice, once as outcomes and once as
  bounds.
- The adjudication schema is 14,979 characters of prompt text. It is sent as prompted JSON
  because the API's constrained grammar refused it as too large (ADR 0021 notes).

Routine dialogue is not the problem: a conversational reply is a three-field
`resolve_without_roll`. Checks are.

## Decision (proposed)

The model may leave out what validation can default or derive. The orchestrator completes the
answer before it validates it. The session receives exactly the complete `CheckSpec` it receives
today. Nothing in the session, protocol, journal or save format changes.

### 1. What the model is shown

The sent schema is generated from the input side (`io: "input"`), so defaulted fields are
optional. The prompt stops asking for `interpretation` and `preconditions`, and says that
`permitted` may be left out when interpretation should apply exactly the outcomes.

### 2. Fields, and who supplies each

| Field                                  | Model must write                               | When left out      | Source of the value                                               |
| -------------------------------------- | ---------------------------------------------- | ------------------ | ----------------------------------------------------------------- |
| `dc`                                   | yes                                            | n/a                | the GM's ruling                                                   |
| `successText`, `failureText`           | yes                                            | n/a                | the GM's ruling                                                   |
| `outcomes.success`, `outcomes.failure` | yes                                            | n/a                | the GM's ruling (the committed stakes)                            |
| `purpose`                              | yes (adjudication)                             | n/a                | the GM's reading of the player's words                            |
| `skill`, `tool`                        | when one applies                               | absent, as today   | the GM's ruling                                                   |
| `ability`                              | only if no skill, or a non-default ability     | derived            | the skill's SRD 5.2.1 ability (`SKILL_ABILITIES`)                 |
| `advantage`                            | when not `none`                                | `none`             | existing Zod default                                              |
| `situational`                          | when used                                      | absent             | existing optional                                                 |
| `revealDc`                             | only under `gm-discretion`                     | `false`            | existing default; the session already decides from `dcVisibility` |
| `interpretation`                       | never                                          | from configuration | the orchestrator already overwrites it                            |
| `preconditions`                        | when narrower ones matter                      | `[]`               | existing default, then normalized as today                        |
| `permitted`                            | when interpretation may go beyond the outcomes | derived            | the tightest bounds covering both outcome lists                   |

Derived `permitted`: one bound per consequence in `outcomes.success` and `outcomes.failure`,
merged by category and subject. Environment becomes `{objectId, states}`, custody
`{items, recipients}`, discovery `{secretIds}`, tell `{npcId, topics}`, temporary effect
`{targetIds, effects}`, rename `{entityIds}`, set-state `{id, values}`, and facts their category.
An attitude bound's `maxSteps` is the number of steps from the NPC's current attitude to the one
named. A derived bound never covers anything not already in the outcomes. A `permitted` the
model wrote is used as written and validated as today.

No-roll answers: `consequences` defaults to `[]`. `purpose` defaults to `converse` only when
`consequences` is empty, where purpose permits nothing.

### 3. Where it happens

In `packages/gm`, next to `parseDecision` (PR 28): parse, complete, then validate with the same
schemas, then submit. The completion is pure. Its inputs are the answer and, for attitude steps
only, the NPC's current attitude in the session state the attempt was built from. Each
completed field is reported in the `provider-output` diagnostic (`normalized`), as null removal
is today.

### 4. What stays intact, and why

- **Committed stakes.** The check is complete before `CommitCheck`, as today. Outcomes and DC
  come only from the model; derivation adds no consequence. A derived `permitted` equals the
  outcomes, so interpretation can apply less than or exactly the committed outcome, never more.
  The pre-roll simulation of both outcome lists (ADR 0023) runs unchanged.
- **Validation.** The session validates the complete `CheckSpec` with the same handlers:
  purpose, access, custody, locks, bounds and authored-interaction shadowing. Nothing the
  session checks becomes optional on its side.
- **Player agency.** Purpose stays the model's explicit statement, and the custody rule (items
  move only under acquire, give or force) applies unchanged. A default purpose (`converse`)
  exists only where nothing changes. Clarification and decline are unaffected.
- **Recovery.** `gm-responses.jsonl` keeps the model's answer exactly as received. On restart the
  same answer is completed again from the same inputs, so replay is deterministic. A save made
  before this change holds full answers, which still validate.
- **Authored interactions.** `request_check` with `interactionId` is unchanged; the session
  substitutes the authored check.

### 5. Tests that must exist before it ships

- Every derivation, and that a provided field is never overwritten.
- A derived `permitted` never widens the outcomes; interpretation outside it is rejected.
- The recorded live answer shapes, plus their short forms, through the real session validation:
  the same accept or reject results as the full forms.
- A restart that replays a short recorded answer reaches the same committed check.
- Mock GM regression across all five GMs, unchanged.

## Consequences

- **Benefit:** the model writes 6 to 7 fields for a typical check instead of 11 or more, and the
  most mechanical source of rejections ("outside permitted") goes away for checks whose stakes
  are exactly their outcomes.
- **Cost:** generous personas get no room beyond the committed outcomes unless the model writes
  `permitted`. The prompt must say so. A wrong default ability is possible when a skill is used
  with an unusual ability; the model can always state it.
- **Not decided here:** a compact format description in place of the JSON Schema. It is a
  separate experiment (`docs/GM_EVALUATION_PLAN.md`), compared against the full schema on its
  own.
- **Alternatives considered:** a new dialogue decision kind (rejected: conversation is already
  short, and a new kind touches every layer); making the session accept partial checks
  (rejected: the session should keep validating one complete, committed form).
