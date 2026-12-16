# ADR 0028: Derived character statistics

Status: **Accepted** for C1a (owner, 2026-12-16). Implemented: `packages/rules/src/statistics.ts`.
The authored character section (C1b) and runtime Hit Points (C5) are planned.
Date: 2026-12-16

## Context

The character mechanics track (C1 to C5) brings part of phase 6 forward without changing the
roadmap. Before it, the same ability, proficiency and skill arithmetic was written three times: in
check resolution (`session/src/adjudication/resolution.ts`), in the GM context (`gm/src/context.ts`)
and on the desktop character card (`ui/src/view-models/character.ts`). Equipment, conditions,
class features and spells will all modify these numbers later (ADR 0010).

## Decision

1. **Three layers, kept apart.** Authored data (ability scores, proficiencies, later level and
   class) lives in content. Derived statistics are pure functions in `rules` and are never stored:
   not in content, saves, events or views. Mutable runtime values (current Hit Points, spent Hit
   Point Dice, resource uses) belong to session state and arrive only when something changes them
   (C5).
2. **One derivation.** Every caller (session, GM, UI) uses `rules/src/statistics.ts`. It reads a
   structural `CreatureStatistics`, which a creature template satisfies as it is, so no schema
   changes.
3. **Totals come with their parts.** Each total is a list of `RollModifier` parts (value, label,
   provenance), the same type a dice request already carries. A breakdown, a GM context and a sheet
   show the same arithmetic.
4. **Proficiency is a level, not a flag.** `none`, `proficient` or `expertise`. A roll takes the
   single highest level among the proficiencies that apply (tool, skill), so the proficiency bonus
   is added at most once and doubled at most once (SRD 5.2.1, "The Bonus Doesn't Stack"; "Rules
   Glossary", "Expertise"). Expertise counts only in a skill the creature is proficient in.
5. **Characters and stat blocks share the functions.** Player characters will take their
   proficiency bonus from their level (`proficiencyBonusForLevel`, C1b); NPCs and monsters keep the
   one in their stat block.
6. **Later modifiers feed parts, not a second calculator.** When the first external source exists
   (armour, C2), the derivations gain one input: contributions that name the statistic they affect,
   what they do and their provenance. The data-driven effect system (ADR 0010) will produce such
   contributions; it is not built here.

## Consequences

- Existing behaviour is unchanged. Regression snapshots recorded on main before the refactor (check
  breakdowns, advantage and dice requests; GM actor summaries and the serialized adjudication
  context; the desktop card) still match, so prompts and the phase 3 benchmark are unaffected.
- Saving throw bonuses, Passive Perception and Initiative are computed but not yet used in play:
  saving throws are not adjudicated, Passive Perception does not drive discovery, and there is no
  combat. Using them changes GM behaviour and is decided with the GM track (C5).
