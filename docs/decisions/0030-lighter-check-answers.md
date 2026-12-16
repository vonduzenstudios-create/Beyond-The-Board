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

## Decision (proposed; tier B)

The model may leave out what validation can default or derive. The orchestrator completes the
answer before it validates it. The session receives exactly the complete `CheckSpec` it receives
today. Nothing in the session, protocol, journal or save format changes.

### 1. What the model is shown

Tier A, approved and implemented separately (PR 33): the sent schema is generated from the input
side (`io: "input"`), so defaulted fields are optional, and the prompt no longer asks for
`interpretation` or default `advantage`, `revealDc` and `preconditions`. `knownBy` stays required
for the model. This ADR covers tier B, the fields that are derived rather than defaulted. The
prompt would say that `permitted` may be left out when the result should apply exactly the
committed outcome.

### 2. Fields, and who supplies each

| Field                                  | Model must write                           | When left out      | Source of the value                                                     |
| -------------------------------------- | ------------------------------------------ | ------------------ | ----------------------------------------------------------------------- |
| `dc`                                   | yes                                        | n/a                | the GM's ruling                                                         |
| `successText`, `failureText`           | yes                                        | n/a                | the GM's ruling                                                         |
| `outcomes.success`, `outcomes.failure` | yes                                        | n/a                | the GM's ruling (the committed stakes)                                  |
| `purpose`                              | yes (adjudication)                         | n/a                | the GM's reading of the player's words                                  |
| `skill`, `tool`                        | when one applies                           | absent, as today   | the GM's ruling                                                         |
| `ability`                              | only if no skill, or a non-default ability | derived            | the skill's SRD 5.2.1 ability (`SKILL_ABILITIES`)                       |
| `advantage`                            | when not `none`                            | `none`             | existing Zod default                                                    |
| `situational`                          | when used                                  | absent             | existing optional                                                       |
| `revealDc`                             | only under `gm-discretion`                 | `false`            | existing default; the session already decides from `dcVisibility`       |
| `interpretation`                       | never                                      | from configuration | the orchestrator overwrites it; `committed` when `permitted` is derived |
| `preconditions`                        | when narrower ones matter                  | `[]`               | existing default, then normalized as today                              |
| `permitted`                            | when interpretation may vary the outcome   | derived            | one exact bound per outcome consequence; the check is then committed    |

Derived `permitted`, the part the owner asked to see demonstrated:

1. **One bound per consequence, never merged.** Each consequence in `outcomes.success` and
   `outcomes.failure` gets its own singleton bound. Environment: `{objectId, states: [state]}`.
   Custody: `{items: [item], recipients: [to]}`. Discovery: `{secretIds: [id]}`. Tell:
   `{npcId, topics: [topic]}`. Temporary effect: `{targetIds: [id], effects: [effect]}`. Rename:
   `{entityIds: [id]}`. Set-state: `{id, values: [value]}`. An attitude bound's `maxSteps` is the
   number of steps from the NPC's current attitude to the one named. Identical bounds are kept
   once. Bounds are never merged across consequences, so two handovers (key A to the actor, key B
   to a companion) do not become a bound that would also allow key A to the companion. No
   combination of items, recipients, subjects, states or values arises that the outcomes did not
   name together.
2. **A check with derived bounds is committed.** It is sent with `interpretation: "committed"`:
   the engine applies exactly the committed outcome for the result, in the roll's batch, as on
   path B today. Interpretation is not called, so a success can never take a consequence that
   was only in the failure list, or the reverse. The derived `permitted` exists only so the
   check passes the same validation as every other check.
3. **Interpretation within authorised bounds stays available.** A GM that wants room to vary
   the result (a large margin earning more, a narrow one less) writes `permitted` itself. It is
   then used as written and validated as today, and `interpretation` follows configuration as
   now.
4. **Limits.** `permitted` holds at most 8 bounds. If the singleton bounds would exceed that,
   nothing is derived: the answer is invalid as today, and the retry feedback asks for
   `permitted`. A fact's bound is its category alone (the vocabulary has no narrower shape);
   that is harmless here because a committed check applies only the facts it committed.

Why this cannot widen the outcomes: a derived bound is built from exactly one consequence and
admits only consequences equal to it in every field the bound constrains. With interpretation
off, the session applies the committed list for the result (`check.outcomes.success` or
`.failure`), so what can happen after the roll is exactly what was committed before it. The
pre-roll simulation (ADR 0023) checks both lists as today.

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
  come only from the model; derivation adds no consequence. With derived bounds the check is
  committed, so the result applies exactly its committed outcome. The pre-roll simulation of
  both outcome lists (ADR 0023) runs unchanged.
- **Alternative abilities and campaign DC visibility.** `ability` is derived only when absent, so
  an ability the GM states (Strength for Intimidation, say) is kept. `revealDc` keeps its default
  and only matters under `gm-discretion`; the session already shows or hides the DC from the
  campaign's `dcVisibility` otherwise.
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
- Property test over generated outcome lists: every consequence a derived bound admits equals,
  in every bounded field, the one consequence it was built from; and two consequences with
  different items and recipients never yield a bound admitting a crossed pair.
- A check with derived bounds is committed and applies exactly the committed outcome per result;
  an interpretation answer is never requested for it.
- A check with a `permitted` the model wrote keeps interpretation, validated as today.
- More than 8 singleton bounds: nothing is derived and the answer is refused as today.
- An explicitly supplied ability is never replaced.
- The recorded live answer shapes, plus their short forms, through the real session validation:
  the same accept or reject results as the full forms.
- A restart that replays a short recorded answer reaches the same committed check.
- Mock GM regression across all five GMs, unchanged.

## Consequences

- **Benefit:** the model writes 6 to 7 fields for a typical check instead of 11 or more, and the
  most mechanical source of rejections ("outside permitted") goes away for checks whose stakes
  are exactly their outcomes.
- **Cost:** a check whose bounds are derived is committed, so a generous persona gets no
  flourish beyond the committed outcomes unless the model writes `permitted`. The prompt must say
  so. Committed checks are already how path B works. A wrong default ability is possible when a skill is used
  with an unusual ability; the model can always state it.
- **Not decided here:** a compact format description in place of the JSON Schema. It is a
  separate experiment (`docs/GM_EVALUATION_PLAN.md`), compared against the full schema on its
  own.
- **Alternatives considered:** a new dialogue decision kind (rejected: conversation is already
  short, and a new kind touches every layer); making the session accept partial checks
  (rejected: the session should keep validating one complete, committed form).
