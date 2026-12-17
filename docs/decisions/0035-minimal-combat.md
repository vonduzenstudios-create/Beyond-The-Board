# ADR 0035: Minimal combat for the first playable slice

Status: **Accepted** (owner goal for the first playable slice, task #95, approved by Matthew on
2026-12-16 23:34Z: "have a mock combat"). Implemented for slice part S4: one authored fight with
Initiative, turns, movement, the Attack action, damage and Hit Points, enemy tactics and an end.
Date: 2026-12-16

## Context

The first playable slice ends its quest's opening with a small fight: the hero and the escorted
companion against two giant rats in an adventure's cellar. The engine had positions, paths,
manual and virtual dice (ADR 0019), derived attack numbers (C3c), Armor Class (C2a) and a record
of Hit Points spent (C5b, ADR 0032), but nothing to start a fight, order turns, limit movement,
roll an attack or deal damage. The full combat system (phase 7: reactions, conditions, spells,
cover, death saves) is far larger. The slice needs a fight that is correct as far as it goes,
validated by the session like every other consequence, and honest about what it leaves out.

## Decision

1. **Encounters are authored.** An adventure lists `encounters`: id, name, location, foes (placed
   entity ids, one encounter each), an optional `retreat` rule (`whenDownAtLeastPercent`,
   `toRegion`), optional `onEnd` (declared state to set for chosen outcomes, only along allowed
   transitions), GM notes and provenance. The bundle checks every reference. Combatants are the
   foes plus every standing creature with combat numbers in the location on the party's side:
   party characters and NPCs escorted by one of them.
2. **Combat numbers come from one place.** `combatProfile(template, catalog)` in `content`: a
   built character derives AC, Hit Point maximum, Initiative, Speed and weapon attacks from its
   character section (C1 to C3); any other creature needs a `combat` stat block (AC, Hit Points,
   Initiative, attacks with bonus, reach or range, average damage, pack Advantage), with
   values as written. A template may not have both.
3. **Session-owned, command → validation → events → reducer.** New commands: `StartEncounter`
   (a player for their own character, or the GM), `CombatAttack`, `CombatDash`, `EndTurn`,
   `RollCombat`, `EndEncounter` (host or GM: ends it as `stopped`) and the system's
   `AutoRollCombat`. Attacking a foe outside a fight starts that foe's encounter (aggression rolls
   Initiative). Events record every roll with its dice and modifiers, so replay reproduces the
   fight without the RNG. State keeps one `encounter` record and the list of ended ones; an ended
   encounter never restarts.
4. **The session waits only on players.** Player-controlled creatures roll their own Initiative,
   attacks and damage through the existing roll prompt (virtual or manual dice, ADR 0019), with a
   deadline after which the system rolls virtually. Every other combatant (foes, the escorted
   companion) acts automatically in the same batch with the session's RNG: approach the nearest
   opponent by a legal path within its Speed, attack with its first usable attack, average damage
   for stat blocks. The GM issues no combat commands beyond starting and stopping; it narrates
   from the events.
5. **Hit Points are the C5b record.** Damage raises `expended.hitPointsLost` up to the maximum; a
   creature at 0 is down (derived, not stored), lies on its side, and is passable but cannot be a
   stopping place. Players still correct their own Hit Points by hand (ADR 0032).
6. **Retreat and end.** With the retreat rule, once that share of the foes is down the standing
   ones move toward the region on their turns and leave the board (`CombatantFled` then the
   existing `NpcDeparted`); cornered, they fight. The fight ends as `victory` (no foe standing or
   left), `foes-fled` (some fled), `defeat` (no party combatant standing) or `stopped`.
7. **Secrets stay on the server.** Foes' Hit Points and AC never reach a player; players see a
   health word (unhurt, hurt, bloodied, down). Party combatants show numbers.
8. **Protocol 17.** New commands, events, a `not-your-turn` rejection, transcript items and an
   `encounter` view.

## What is implemented, with provenance

SRD 5.2.1 as written: Initiative as a Dexterity check (p. 13), highest first, rounds; one action
and Speed per turn, Dash doubling movement (p. 9); the Attack action: d20 + bonus against AC, a
natural 20 always hits and is a Critical Hit, a natural 1 always misses (pp. 7, 14 to 16); reach
and adjacency for melee, normal and long range with Disadvantage beyond normal range and when a
Hostile creature is within 5 feet of a ranged attacker (p. 15); damage dice plus modifiers,
doubled dice on a Critical Hit, never below 0 (p. 16); Bloodied (p. 16); a creature at 0 Hit
Points is down (p. 17). Campaign or homebrew, labelled on the content: stat blocks, pack
Advantage, the retreat rule and `onEnd`. `implementation`: Initiative ties broken by Dexterity,
then the party, then id (the SRD leaves ties to the GM and players); stat blocks deal average
damage; automated combatants' simple tactics.

## Not implemented (left out on purpose)

Death saving throws and stabilising (a down character simply stays down), conditions,
spells and cantrips in combat, reactions and opportunity attacks, bonus actions and two-weapon
fighting, other actions (Disengage, Dodge, Help, Hide, Ready, Search, Use an Object, grapple and
shove), cover and line of sight, surprise, Sneak Attack and other class features, weapon mastery,
ammunition counts, thrown weapons, difficult terrain, healing, and NPC abilities beyond one attack
(the companion's heal and damage reduction in the Ratcatcher). The phase 7 combat system replaces
the automated tactics with GM-directed turns.

## Consequences

- One fight per encounter, one encounter at a time; a module opts in per fight.
- Ordinary movement outside a fight is unchanged; inside one, a move is refused when it is not
  your turn or costs more than your movement left.
- Escorts do not follow while a fight is under way; they fight instead.
- An authored departure (`departsWhen`) of a combatant waits until the fight is over, then
  happens in the batch that ends it.
