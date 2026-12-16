# ADR 0028: Derived character statistics

Status: **Accepted** (owner, 2026-12-16). Implemented for C1a (`packages/rules/src/statistics.ts`)
and C1b (`packages/rules/src/classes.ts`, the `character` section in `content/src/creature.ts`).
Runtime Hit Points (C5) are planned.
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
5. **Characters and stat blocks share the functions.** A template with a `character` section
   (classes with levels, Expertise) takes its proficiency bonus from its total level and its saving
   throw proficiencies from its initial class; it may not also write a `proficiencyBonus`. NPCs and
   monsters keep the values in their stat block (proficiency bonus 2 when omitted). Templates reach
   the derivations only through `creatureStatistics` (`content`), so each number has one source.
6. **Class core traits are rules constants** (owner decision): each SRD class's Hit Point Die and
   saving throws, in `rules/src/classes.ts`, like the skill table. Class features will be content
   (C3).
7. **Hit Points are fixed and derived** (owner decision): level 1 of the initial class gives the
   die's maximum, every later level the class's fixed value, each plus the current Constitution
   modifier, so a Constitution change applies to every level. Only one class is accepted for now;
   the authored list of class levels, initial class first, leaves multiclassing a later addition
   rather than a migration.
8. **Later modifiers feed parts, not a second calculator.** When the first external source exists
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
