# ADR 0030: Lighter check answers from the GM model

Status: **Proposed** (owner supports it in principle, 2026-12-16; design for review before any
implementation). Nothing here is implemented.
Date: 2026-12-16

## Context

The live adjudications recorded on 2026-12-16 lost every model answer that asked for a check. Two
causes are already fixed: null written for an absent optional field, and a misplaced `purpose`
(PR 28). The third is that the model is asked to write more than validation needs.

- Until PR 33 the JSON Schema sent to the model (`toApiSchema`,
  `apps/server/src/gm/output-schema.ts`) was generated from the output side of the Zod schema, so
  every defaulted field was required and a `check` carried 11 required fields. PR 33 (tier A,
  merged at cee6ce0) generates it from the input side: `advantage`, `revealDc`, `interpretation`
  and `preconditions` are now optional for the model, and the prompt no longer asks for them.
  `knownBy` stays required.
- What tier A cannot remove: `permitted` must cover every outcome or the session rejects the check
  ("outside permitted"). For most checks the model writes the same consequences twice, once as
  outcomes and once as bounds. `ability` is also required even when the skill implies it.
- The adjudication schema is about 14,770 characters of prompt text, sent as prompted JSON because
  the API's constrained grammar refused it as too large (ADR 0021 notes).

Routine dialogue is not the problem: a conversational reply is a three-field
`resolve_without_roll`. Checks are.

## Decision (proposed; tier B)

The model may leave out `permitted` and, when a skill implies it, `ability`. The orchestrator
completes the answer before it validates it. The session receives exactly the complete
`CheckSpec` it receives today. Nothing in the session, protocol, journal or save format changes.

### 1. What the model is shown

Tier A is merged (PR 33). Tier B adds one prompt sentence: leave out `permitted` when the result
should apply exactly the committed outcome for each result; write it when the GM wants room to
interpret the roll (section 3).

### 2. Fields, and who supplies each

| Field                                  | Model must write                           | When left out    | Source of the value                                                   |
| -------------------------------------- | ------------------------------------------ | ---------------- | --------------------------------------------------------------------- |
| `dc`                                   | yes                                        | n/a              | the GM's ruling                                                       |
| `successText`, `failureText`           | yes                                        | n/a              | the GM's ruling                                                       |
| `outcomes.success`, `outcomes.failure` | yes                                        | n/a              | the GM's ruling (the committed stakes)                                |
| `purpose`                              | yes (adjudication)                         | n/a              | the GM's reading of the player's words                                |
| `skill`, `tool`                        | when one applies                           | absent, as today | the GM's ruling                                                       |
| `ability`                              | only if no skill, or a non-default ability | derived          | the skill's SRD 5.2.1 ability (`SKILL_ABILITIES`)                     |
| `advantage`                            | when not `none`                            | `none`           | existing Zod default (tier A)                                         |
| `situational`                          | when used                                  | absent           | existing optional                                                     |
| `revealDc`                             | only under `gm-discretion`                 | `false`          | existing default (tier A); the session decides from `dcVisibility`    |
| `interpretation`                       | never                                      | see section 3    | configuration for written bounds; always `committed` for derived ones |
| `preconditions`                        | when narrower ones matter                  | `[]`             | existing default (tier A), then normalized as today                   |
| `permitted`                            | when interpretation may vary the outcome   | derived          | one bound per outcome consequence; the check is then committed        |

### 3. Where exactness comes from

**The guarantee.** A check whose `permitted` was derived is committed: `interpretation` is
`committed`, and when the roll is confirmed the session applies exactly `check.outcomes.success`
or `check.outcomes.failure`, every field as written, in the roll's batch (`resolution.ts`, the
path B code that exists today). No interpretation answer is requested or accepted for it, so the
consequences after the roll are exactly the ones committed before it, for each result. This
guarantee comes from applying the committed list with interpretation disabled. It does **not**
come from the derived bounds.

**What the bounds themselves can express.** `ConsequenceBoundSchema` is coarser than
`ConsequenceSchema`. A derived bound admits its own consequence, but also others that differ in a
field the bound has no place for:

| Category         | Bound holds                  | What the bound cannot restrict                                                                          |
| ---------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------- |
| npc-attitude     | `npcId`, `maxSteps` (1 or 2) | direction: it admits any attitude within `maxSteps` of the current one, warmer or colder; never 0 steps |
| discovery        | `secretIds`                  | `knownBy` (who learns it) and `private`                                                                 |
| environment      | `objectId`, `states`         | `by` (the helper who does it)                                                                           |
| custody          | `items`, `recipients`        | `from`; with one item and one recipient per derived bound, no crossed pair arises                       |
| temporary-effect | `targetIds`, `effects`       | `apply`: a bound admits both applying and removing the effect                                           |
| rename-entity    | `entityIds`                  | the new `name`                                                                                          |
| set-state        | `id`, `values`               | nothing beyond these                                                                                    |
| tell             | `npcId`, `topics`            | `knownBy` and `private`                                                                                 |
| fact categories  | the category only            | subjects, text, `knownBy`, `private`                                                                    |

These limits exist today for every check with written bounds; tier B does not change them. They
do not matter for a derived check, because interpretation never runs for it: the bounds are only
there so the check passes the same validation as every other check (every outcome inside
`permitted`). They would matter if a derived check ever reached interpretation, which section 4
rules out.

**How each bound is derived.** One bound per consequence in `outcomes.success` and
`outcomes.failure`, never merged across consequences; identical bounds are kept once.
Environment: `{objectId, states: [state]}`. Custody: `{items: [item], recipients: [to]}`.
Discovery: `{secretIds: [id]}`. Tell: `{npcId, topics: [topic]}`. Temporary effect:
`{targetIds: [id], effects: [effect]}`. Rename: `{entityIds: [id]}`. Set-state:
`{id, values: [value]}`. Fact: `{category}`. Attitude: `{npcId, maxSteps}` with `maxSteps` the
number of steps from the NPC's attitude in the attempt's basis to the one named.

- **Unchanged attitude.** An outcome naming the NPC's current attitude gets no bound. The session
  already refuses it as no change ("already friendly"), and the answer is retried as today.
- **Too large a change.** A change of more than 2 steps has no valid bound: nothing is derived and
  the answer is refused as today. The campaign's own limit (`maxAttitudeSteps`) still applies.
- **Too many.** `permitted` holds at most 8 bounds. If more would be needed, nothing is derived and
  the retry feedback asks for `permitted`.

### 4. Discretion, GM personalities, and the interpretation path

**When the GM should write `permitted`.** Interpretation is where a GM's personality shapes a
result (`successInterpretation`, `failureInterpretation` in `docs/GM_PROFILES.md`): a generous GM
may give more on a strong success, a harsh one less on a narrow failure. The prompt would tell the
model:

- Write `permitted` when the margin or the GM's style should choose among outcomes: how far an
  NPC's attitude moves, whether a partial success also costs something, how much of a search turns
  up, or which of several helpers acts.
- Leave it out when the stakes are fixed either way: the lock opens or stays shut, the item is
  found or not, the fact is learned or not. Then the committed outcome is the ruling, and the GM's
  personality speaks through the narration, the DC and the outcomes it chose to commit.

**Derived checks cannot enter interpretation.** The orchestrator sets `interpretation` in
`decisionCommand` from configuration today (`rollPath` `B` gives `committed`, otherwise `gm`).
Tier B changes the order: the derivation flag is computed from the raw answer (`permitted` absent)
and, when set, forces `committed` after configuration is applied. No configuration value (roll
path, GM profile, campaign settings) can turn it back to `gm`. Three layers then hold:

1. The committed `CheckSpec` in the session state carries `interpretation: "committed"`; the
   orchestrator schedules interpretation only for `record.check.interpretation === "gm"`.
2. The session refuses any interpretation attempt for a committed check ("This check was committed
   with outcomes per result", `gm-stage.ts`), whoever sends it.
3. After a restart, the session's journal replays the `CommitCheck` that holds `committed`; the
   configuration at restart is not consulted. If the restart falls between the model's answer and
   the commit, the recorded raw answer is completed again; the flag depends on that answer alone,
   so a configuration changed in between still yields `committed`.

**Explicitly bounded checks are unchanged.** When the model writes `permitted`, it is used as
written, `interpretation` follows configuration exactly as today, and every GM's interpretation
behaviour (paths A and C, the five profiles' interpretation styles) is untouched.

### 5. No-roll answers

Ordinary dialogue stays simple: `consequences` defaults to `[]`, and `purpose` defaults to
`converse` only when `consequences` is empty **and** there is no `interactionId`. In that case
purpose permits nothing and nothing changes.

Authored interactions are excluded from this inference. An authored no-roll interaction may be
answered with an empty `consequences` list (ADR 0024, R3: empty or exactly the authored outcomes)
while the session still applies its authored mechanical changes. A `resolve_without_roll` with an
`interactionId` therefore gets no purpose default: the model states the purpose as today, and the
session's interaction checks (a `question` never performs it; availability; repeats) run on what
the model said.

### 6. Where it happens

In `packages/gm`, next to `parseDecision` (PR 28): parse, complete, then validate with the same
schemas, then submit. The completion is pure. Its inputs are the answer and, for attitude steps
only, the NPC's attitude in the session state the attempt was built from. Each completed field is
reported in the `provider-output` diagnostic (`normalized`), as null removal is today.

### 7. What stays intact, and why

- **Committed stakes.** Outcomes and DC come only from the model; derivation adds no consequence.
  The pre-roll simulation of both outcome lists (ADR 0023) runs unchanged.
- **Alternative abilities and campaign DC visibility.** `ability` is derived only when absent, so
  an ability the GM states (Strength for Intimidation, say) is kept. `revealDc` keeps its default;
  the session shows or hides the DC from the campaign's `dcVisibility` as today.
- **Validation.** The session validates the complete `CheckSpec` with the same handlers: purpose,
  access, custody, locks, bounds and authored-interaction shadowing.
- **Player agency.** Purpose stays the model's explicit statement for checks, and the custody rule
  (items move only under acquire, give or force) applies unchanged.
- **Recovery.** `gm-responses.jsonl` keeps the model's answer exactly as received; completion is
  deterministic from it (section 4). A save made before this change holds full answers, which
  still validate.
- **Authored checks.** `request_check` with `interactionId` is unchanged; the session substitutes
  the authored check, which is already committed.

### 8. Tests that must exist before it ships

Derivation:

- Every derivation, and that a provided field (`ability`, `permitted`) is never overwritten.
- Each derived bound admits the consequence it was built from (property test over generated
  outcome lists).
- Custody pairings: two handovers with different items and recipients yield two bounds, and no
  bound admits a crossed pair (item A to recipient B).
- Unchanged attitude: no bound is derived and the session refuses the outcome as no change. A
  change of more than 2 steps, or more than 8 bounds: nothing is derived and the answer is refused
  as today.

The guarantee (exact application, through the real session):

- Property test: for generated checks with derived bounds, after a success and after a failure the
  state changes equal exactly the committed list for that result, compared field by field, and
  nothing else changes.
- Attitude direction: an outcome that makes an NPC colder applies exactly that attitude, never the
  warmer one the bound would also admit; the reverse likewise.
- Knowledge ownership and private outcomes: a discovery, tell or fact committed with `knownBy` an
  actor and `private: true` is learned only by that actor, privately, although the bound does not
  restrict either field; one committed for the party is learned by the party.
- Temporary effects: an outcome that applies an effect applies it, one that removes it removes it,
  although the bound admits both.
- Custody: each item ends with exactly the recipient its outcome named.

The interpretation path:

- A derived check is committed under every `rollPath` (A, B, C) and every GM profile; no
  interpretation request is made, and an interpretation attempt sent anyway is refused.
- Restart after commit (journal replay) and restart between answer and commit (recorded answer,
  with the configuration changed in between): both reach the same committed check.
- A check with `permitted` written by the model keeps interpretation as configured, validated as
  today, for each of the five GMs.

No-roll:

- An empty no-roll answer without `interactionId` defaults to `converse` and changes nothing.
- An authored no-roll interaction answered with empty `consequences` gets no purpose default,
  applies its authored changes, and a `question` purpose still refuses it.

Regression:

- The recorded live answer shapes and their short forms, through the real session validation: the
  same accept or reject results.
- Mock GM regression across all five GMs, unchanged.

## Consequences

- **Expected benefit (unmeasured):** after tier A, a check with fixed stakes still repeats each
  outcome as a bound and states the ability its skill implies. Tier B removes both, and with them
  the most mechanical source of rejections ("outside permitted"). R9 measures whether first-attempt
  acceptance actually improves (`docs/GM_EVALUATION_PLAN.md`).
- **Cost:** a check whose bounds are derived is committed, so a GM's interpretation style does not
  vary its result; the personality shows in the narration and in the outcomes the GM commits. The
  prompt says when to write `permitted` instead (section 4). Committed checks are already how path
  B works. A wrong default ability is possible when a skill is used with an unusual ability; the
  model can always state it.
- **Not decided here:** a compact format description in place of the JSON Schema. It is a
  separate experiment (`docs/GM_EVALUATION_PLAN.md`), compared against the full schema on its
  own.
- **Alternatives considered:** a new dialogue decision kind (rejected: conversation is already
  short, and a new kind touches every layer); making the session accept partial checks
  (rejected: the session should keep validating one complete, committed form).
