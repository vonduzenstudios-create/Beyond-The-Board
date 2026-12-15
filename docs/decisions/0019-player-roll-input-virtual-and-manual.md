# ADR 0019: Player roll input: virtual dice and manual entry

Status: Accepted. **Implemented** in phase 3: session side in step 1 (dice requests,
`resolveRoll`, `RollCheck` with virtual or manual input, method recorded); the Roll button, keyboard
entry with one highlighted field per die, validation before sending, the countdown to the automatic
roll and the per-player default (kept in the browser) in step 3. VR number pad and physical virtual
dice in phase 5.
Date: 2026-12-15

## Context

ADR 0016 separates committing a check from rolling it: the player is prompted and initiates the roll.
The owner then asked (2026-12-15) that whenever the game requests a player-controlled roll, the
player may instead roll real dice at home and type in the raw results. This is an intentional
honor-system feature for a cooperative game; cheating is not a concern. Both methods must feed the
same authoritative resolution, with the same rules.

## Decision

### 1. Two input methods, one pipeline

| Method           | Raw dice come from                                     | Phase 3             | Phase 5                                            |
| ---------------- | ------------------------------------------------------ | ------------------- | -------------------------------------------------- |
| **Virtual dice** | the session's RNG (server-side, never sent to clients) | Roll button         | physical virtual dice, resolving to the RNG result |
| **Manual entry** | the player's own physical dice, typed in               | number entry fields | same, plus VR number pad                           |

Both end in one pure function in `packages/rules`:
`resolveRoll(request, rawDice) → { kept, modifiers, total, outcome }`. The session either draws the
raw dice from its RNG (virtual) or takes them from the validated input (manual), then calls the same
function. Keeping highest or lowest, modifiers, totals, success and failure, and the absence of
automatic natural 20 or 1 on ability checks are identical whatever the method. Manual entry never
draws from the RNG.

### 2. The dice request

Every player-controlled roll (a committed check under ADR 0016, a GM-requested participation roll,
later attack and damage rolls) carries a **dice request**, committed before any die is rolled:

- terms: a list of `{ count, sides, keep? }` with `sides` in 4, 6, 8, 10, 12, 20 and 100 (percentile,
  entered as one value from 1 to 100), so mixed expressions such as `1d20 + 1d4` or `2d6 + 1d8`
  are one request;
- advantage or disadvantage as a term rule: `2d20 keep highest 1` or `keep lowest 1`;
- flat modifiers with their sources (ability, proficiency, situational), each labelled with its
  provenance;
- the purpose (check, save, attack, damage) and, for checks, the DC as the committed check holds it.

The request is validated with Zod and stored on the adjudication record with the committed check, so
the stakes, consequences and default outcomes are unchanged by how the dice are rolled.

### 3. Commands

`RollCheck(adjudicationId, input)`, where `input` is:

- `{ method: 'virtual' }`, or
- `{ method: 'manual', dice: [{ sides, value }] }`.

The session validates manual input against the request: exactly the requested number of dice of
each type, each value an integer from 1 to its sides (1 to 100 for percentile). Anything else is
rejected (`invalid-dice-entry`) with nothing recorded as rolled, so the player can correct and
resubmit. Accepted input commits `CheckRolled` in one batch with:
`method`, `rawDice`, `kept`, `modifiers`, `total`, `outcome`, `initiatedBy` (player or system).

All of ADR 0016 section 6 applies to both methods unchanged: only a record in `awaiting-roll` can be
rolled; a repeated command with the same id replays the original result; any later roll command is
rejected (`not-awaiting-roll`); the player cannot cancel after the check is committed; automatic
roll and disconnect handling still apply. The automatic roll on timeout or disconnect is always
virtual, because the system cannot roll the player's dice.

### 4. Choosing and switching

- **Before a result exists the player can switch freely.** The choice is made in the client and
  sent only with `RollCheck`; until then nothing is generated, so switching costs nothing and
  reveals nothing.
- **No switching after a virtual result.** A virtual result is generated only when `RollCheck` with
  `method: 'virtual'` is accepted, and that same batch moves the record out of `awaiting-roll`. A
  manual entry after seeing a virtual result is therefore rejected by the state machine, not by UI
  alone.
- **Correction before confirmation.** Manual entry is a form: the player can edit values until they
  confirm. Confirmation sends `RollCheck`; once accepted, the result cannot change. A rejected entry
  (wrong count or range) changes nothing and can be corrected.
- **Personal default.** Each player has a preferred method (virtual or manual) stored in their client
  settings, and later in their player profile when accounts exist. It only preselects the method in
  the prompt; players in one party can prefer different methods. It is not session state and never
  affects resolution.
- **Time.** Manual rolling takes longer, so the automatic roll deadline (campaign setting) should
  allow for it; the phase 3 default is chosen with that in mind and is tuned in play testing.

### 5. Presentation and input

- The prompt highlights exactly which dice to roll and how many (for example "Roll 2 × d20,
  advantage: the higher counts", then "+ 1 × d4"), with one entry slot per die, labelled with its
  type.
- Desktop: number fields with keyboard entry, tab between slots, Enter to confirm. VR (with the VR UI
  panels): a number pad per slot. The same view-model drives both (ADR 0014).
- After the roll, everyone who can see the actor sees the raw dice, which were kept, the modifiers
  and the total, and whether they were rolled virtually or entered by hand. The roll history shows
  the method for every roll.
- Phase 5 physical virtual dice resolve to the RNG result as already designed (no visible
  relabelling). Manually entered rolls show no virtual dice animation, or show dice that land on the
  entered values if the dice presentation supports it; either way the entered values are what count.

### 6. Example

The GM commits a Persuasion check with advantage and +5. The request is `2d20 keep highest 1 + 5`.
The player chooses manual entry, rolls at home, enters 8 and 17, and confirms. The engine keeps 17,
adds 5, records a total of 22 with method `manual`, and resolves the check against the committed DC
exactly as it would a virtual roll of 8 and 17.

## Tests to add with the implementation (phase 3)

- `resolveRoll` gives identical results for identical raw dice whatever the method (advantage,
  disadvantage, mixed terms, percentile, flat modifiers).
- Manual entry with too few or too many dice, a wrong die type, 0, a value above the die's sides or a
  non-integer is rejected and leaves the record `awaiting-roll`; a corrected entry is accepted.
- Manual entry after a virtual result is rejected; a second manual entry after a manual result is
  rejected; a resend of the accepted command replays the original result.
- Manual entry does not advance the RNG state; virtual does.
- The automatic roll on timeout or disconnect is virtual and recorded as system-initiated, even when
  the player's preference is manual.
- `CheckRolled` records the method, and the roll history projection shows it.
- The two-client test: both players see the same raw dice, method and total.

## Consequences

- The RNG is no longer the only source of player-facing dice. Session randomness rules still hold:
  RNG state never reaches clients, and manual values are input, not randomness.
- Every future player-facing roll (attacks, saves, damage in phases 6 and 7) uses the same request
  and `resolveRoll`, so manual entry works for them without new design.

## Implementation notes (phase 3 step 1)

`packages/rules/src/dice.ts` holds `DiceRequest`, `manualDiceProblem` (exact dice in slot order,
whole numbers from 1 to the die's sides), `rollVirtualDice` and the one `resolveRoll`. The session
emits `RollRequested` with the request, then `CheckRolled` with raw dice, kept dice, total, method
and who initiated it (`player` or `system` with reason `timeout` or `disconnect`; automatic rolls
are always virtual). Only a virtual roll advances the RNG (`RngAdvanced`, server-only). Tests:
`packages/rules/test/dice.test.ts` and S8 to S12 in `packages/session/test/adjudication.test.ts`.
