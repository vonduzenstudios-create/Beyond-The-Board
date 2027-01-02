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
   left), `foes-fled` (some fled), `defeat` (no party combatant standing) or `stopped`. When only
   automated combatants are left standing and a whole round passes with nobody able to move or
   attack (a wall between them), the fight stops, unsettled (`stopped`, not recorded as ended),
   instead of turning forever; the command that led there is kept.
7. **Secrets stay on the server.** Foes' Hit Points and AC never reach a player; players see a
   health word (unhurt, hurt, bloodied, down) and the damage dealt, never a foe's running total
   or maximum (projection drops them from `DamageDealt`). Party combatants show numbers. Only foes
   the party can see join a fight; a hidden one stays out of it and of every view. A combat event
   about a foe out of sight at the time is server-only (`unseen`) and adds no transcript line,
   and the encounter view leaves such a foe and its turn out. A command naming a creature the
   party cannot see is refused exactly as if it did not exist. Someone else's move reaches a
   player only as far as the party can see it: the path is cut at the last visible cell, the
   endpoints and distance follow the cut, region ids are never sent, and a creature that has left
   the board sends nothing at all (a retreat into an unrevealed room, live or replayed).
   A hidden foe still counts: when the party beats every foe it could see while an authored foe
   of the encounter is still alive there, the fight ends for the players as usual, but the
   encounter is not recorded as ended and sets nothing (`EncounterEnded.unfinished`, server-only).
   Once that foe is found the encounter can start again, and it ends, and sets its state, once.
   The encounter is accounted over its whole authored roster: the retreat share counts every
   authored foe that is down (hidden ones included), and a foe that fled an earlier, unfinished
   fight still makes the final outcome `foes-fled` (`encountersFled`, server-only state).
8. **Choices are bound to the moment.** `RollCombat` names the prompt (`rollId`). `EndTurn`,
   `CombatDash`, an in-fight `CombatAttack` and a combatant's `MoveCharacter` or `EnterRegion`
   name the turn (`turnId`, the sequence number of its `CombatTurnStarted`, unique to one turn of
   one fight). A combatant's move off its turn (or during Initiative) is refused at once, before
   it could wait in the queue behind the GM and later run as ordinary movement; the client does
   not send it. A late or repeated submission is refused and changes nothing (no dice drawn): one
   from an earlier turn or an earlier fight, a combatant's move without a turn, and a choice that
   names a turn when no fight is under way (it never starts a new one). Ordinary movement and an
   attack that starts a fight name no turn.
9. **One ruling at a time.** A fight does not start while the GM is deciding (for the GM's own
   call too); combat choices wait while the GM decides; during a fight a character in it may
   still talk or read someone (`talk`, `insight`), but any other action for the GM is refused
   until the fight is over, and nothing goes to the GM from anywhere while a combat roll waits.
   Talking is not acting: the GM's ruling for someone in the fight applies no authored
   interaction (with or without a check) and changes only what people know, say and feel
   (`tell`, `discovery`, `npc-attitude`); anything else is refused, and the words are still
   answered.
   A move by a combatant waits behind the GM like any consequential command and is judged by the
   fight's limits when released. While the GM decides, the fight itself holds: no automated turn,
   no automatic roll at a deadline, no moving past a character a correction left at 0. Hit Point
   corrections are still taken (ADR 0032); the fight goes on from where it held after the next
   accepted command once the GM is free (`settleCombatEvents`).
10. **Down means down.** A character at 0 Hit Points cannot move, act, declare anything, help
    with someone else's check (no Help Advantage, even if they went down after offering it) or
    answer the GM's call to join in, in a fight or after it, until healed or corrected. One
    policy (`vitality.ts`: knocked out or at 0 Hit Points) also backs the engine's `conscious`
    precondition, so a ruling whose actor drops to 0 before the roll resolves ends `stale` and
    applies nothing, whether the roll is made by hand or at the deadline. The same policy ends
    an escort (`EscortEnded` reason `unconscious`) when the companion drops and refuses a new one
    while either side is down, so a downed companion never follows its leader. A creature built as a
    character outside the party has its Hit Points tracked like a stat block's. When a Hit Point correction leaves the creature
    whose turn or roll it is at 0, the fight moves on past it (its attack or damage roll lapses
    with the turn) or ends.
11. **Protocol 17.** New commands, events, a `not-your-turn` rejection, transcript items and an
    `encounter` view (with `turn.turnId`); `turnId` on `MoveCharacter` and `EnterRegion`.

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
damage, and a Critical Hit with an average-damage attack deals that same average (no dice to
double: an approximation, not the SRD rule); automated combatants' simple tactics (approach the
nearest opponent to a spot from which the attack really reaches, walls included, then attack).

## Not implemented (left out on purpose)

Death saving throws and stabilising (a down character simply stays down), conditions,
spells and cantrips in combat, reactions and opportunity attacks, bonus actions and two-weapon
fighting, other actions (Disengage, Dodge, Help, Hide, Ready, Search, Use an Object, grapple and
shove), cover and line of sight, surprise, Sneak Attack and other class features, weapon mastery,
ammunition counts, thrown weapons, difficult terrain, healing, and NPC abilities beyond one attack
(the companion's heal and damage reduction in the Ratcatcher). The phase 7 combat system replaces
the automated tactics with GM-directed turns.

## Player survival amendment (#261)

Protocol 29 carries death saves and first aid. This supersedes the initial exclusion of
death saves and stabilization. Keep the encounter outcome when nobody can fight, including
solo defeat. Use the existing initiative order and session dice during combat. Between
fights resolve one save per player command, or allow an ally to help, and confirm elapsed
time for stable recovery as with rests. These actions bind to the current sequence. Combat
checks the helper's authority, reach and action. The session records the outcome in the
event log. Old saves at zero HP without counters start at zero successes and failures.
See [rules coverage](../RULES_COVERAGE.md#player-death-saves-and-first-aid-261).

### Clear paths within range (#272)

When a spell or action requires both reach and an open path, the same pair
of occupied squares must satisfy both. This applies to direct and familiar
spell delivery, nearby Help, first aid and interference with a ranged attack.
The corner test is the same one used for weapons. A longer unobstructed
path still counts for an observation without a range limit. No additional
position checks apply to conversation or ordinary exploration.

## Tactical attack selection (#263)

This updates the initial approach-and-attack policy. Automated combatants use the
attacks in their profile. Prefer melee already in reach, then a clear shot within
normal range. A possible long shot is worth keeping if the better position is
out of budget. Otherwise use the cheapest legal approach. Ties use authored
attack order and target ID. For equally distant immediate attacks with the
same weapon and range band, prefer a target the attacker can see (#430).
Between equally visible targets, prefer a shot without Half Cover before
using target ID (#309). A known target beyond stairs with a clear path
can still be attacked. Use the same sight and cover tests as the roll. This is an
implementation choice, independent of GM decisions. Retreat and forced
behavior still come first.

On an immediate attack, if the same weapon, range band, distance, sight
and cover are tied and both targets are visible, compare the existing
roll modifiers (#633). Prefer Advantage, then an ordinary roll, then
Disadvantage. Opposing modifiers cancel as they do on the attack.
This comparison uses no dice or resources. Target ID still resolves
a tie or equal unseen choices. Movement plans keep their own ranking.

For an automated ranged approach (#471), consider the positions tied for
least movement cost within this turn. Prefer sight of the chosen target,
then a line without Half Cover, then the existing search order. Score
from the proposed square and keep the same movement search. Preserve
weapon order, route cost and the checks at the actual endpoint after
reactions.

The same ranking now breaks ties across targets (#477). For the same
weapon and least cost within this turn's budget, compare the two planned
firing positions before falling back to target identifier order. Leave the
selection of more expensive or out-of-budget routes unchanged.

For otherwise tied shots after moving (#674), use the immediate attack
modifier comparison from each planned firing square. Both targets must be
visible to the mover before moving and from their respective firing squares.
The choice of route to each target still uses only cost, sight and cover.
No movement, reaction, roll or resource use is simulated to break this tie.

A weapon must have a clear path within reach or range from the same pair of
footprint cells. The host checks this on planned approaches, when authorizing
an attack and after readied reactions. Checking several possible firing squares
uses one weighted path search per target and attack. No partial cover bonus,
ammunition tracking or change to exploration movement is implied.

For automatic retreat (#658), a weighted search finds the cheapest legal
anchor in the exit region. Equal costs still favor the first row and then
the lowest column. For a route longer than one step, a single A* search
to that anchor preserves the old path even when several routes tie.
The turn spends only the affordable prefix. An unreachable exit still
leaves the creature cornered. Command uses its own movement rules.

For 5 ft melee and Command Approach (#668), the same search order
applies to legal stops adjacent to the target. A pair of occupied cells
must share an open step, including the diagonal corner check. The host
still checks the actual attack after movement and reactions. Longer
reaches and firing positions keep their existing searches.

Command Flee (#670) uses a different objective. Visit the legal stops
within twice the movement budget in one weighted traversal. Maximize
the distance between the closest occupied squares of the mover and
caster. Only move if the distance increases. Equal distances favor the
first row and column, even if another stop costs less. Use the original
A* route to that destination. This movement never removes the target
from the encounter.

## Thunderwave area preview (#264)

An optional array of up to nine visible cells accompanies each projected direction.
Derive the area on the party's known map and include a creature once when any of its
squares lies in the area. Use that same calculation at cast time. The client selects
a direction and shows its footprint and any allies, then sends the existing cast
command. No targets or preview geometry supplied by a client determine who is hit.
A new view invalidates the local selection. Protocol 29 remains compatible with
clients using only the direction and target names. See the coverage table for limits.

## Cunning Strike (#409)

Protocol 48 adds the Trip choice to a direct weapon attack. The player opts
in at declaration. The host requires the level, grant, eligible Sneak Attack
and a Large or smaller target. On a hit, apply Sneak Attack once using one
fewer die, doubling the remaining dice for a critical (SRD 5.2.1 pp. 62–63).
Keep the Dexterity save DC with the committed roll. Resolve the save only
after positive damage to a target still fighting. This timing and the
declaration control are implementation choices. No effect on readied attacks.

Withdraw (#484, SRD p. 63) costs the same die. Allow exactly one
Cunning Strike on the direct attack. The player chooses it at declaration
and the host binds it to the pending damage. Require at least one legal
step's worth of Speed before offering the option. A hit dealing positive
damage can grant a single protected move to the controller on their turn.
The offer uses its event sequence and expires like Remarkable Athlete.
Recheck terrain, occupancy and half current Speed before accepting a move.
This leaves ordinary movement and the Bonus Action available. Protocol 60.

Poison (#524, SRD 5.2.1 p. 63) also trades one die. Protocol 68 adds the
choice to a direct attack and stores the Constitution save DC through the
damage roll. Check the actor's gear for the kit, loose or in a pack.
After positive damage resolve the save for a surviving target. On failure
store ten rounds of Poisoned with the attacker's ID and source. A repeat
dose from the same attacker refreshes that source. A successful end of
turn save clears that dose and leaves other sources intact. Apply the
existing Poisoned penalty once. The current roster carries no such kit.

Dwarven Resilience (#557, SRD 5.2.1 p. 84) grants Advantage through
the Dwarf's combat feature on both saves from this source. The source
does not change the ability modifier. Effects that impose Poisoned
without a save still work the same. Damage resistance stays separate.

## Lay On Hands (#415)

Protocol 49 adds a combat action for the neutral Paladin build. Offer the
controller a healing limit and Poisoned status per eligible party member.
Recompute touch and all limits when the action arrives. Commit the pool
cost, Bonus Action, healing and optional cure in one event. Restore
consciousness through the usual healing path. There is no roll or spell
slot. A Long Rest restores all points (SRD 5.2.1 pp. 53–54).

Protocol 89 (#628) uses First aid outside initiative. The controlling
player chooses a party character within touch and how many points
to spend. The session checks the current sequence, availability, range,
missing HP and points again. A single LayOnHandsUsed event pays from
the same pool and applies healing. Conditions still end with combat.

Protocol 90 (#639) lets First aid use Spare the Dying outside combat.
Only the caster’s controller receives this option. The session checks
the equipped spell, effect path, range and current survival state again.
Initiative requires the regular Magic action. Both routes record the
recovery timer with SurvivalResolved and leave HP at zero.

## Personal sight on an attack (#417)

For an otherwise legal attack, check the attacker's view of the target
and the target's view of the attacker separately (SRD 5.2.1 p. 14).
A known shot across stairs can have both Advantage and Disadvantage.
Keep both reasons on the request and roll a single d20 when they cancel.
This adds no targets, reveals no creature and leaves the separate clear
path and sight requirements on spells intact.

## Reaction sight (#418)

Check the enemy's sight immediately before each step leaving its reach.
A route that starts out of sight may enter view and then provoke normally.
A readied approach responds to movement from outside visible reach to
inside it. The distinct trigger for being attacked still uses that attack.
No new knowledge, events or costs for a missed trigger (SRD 5.2.1 pp. 185–187).

## Ranged weapon warning (#428)

A nearby enemy can interfere even when the player aims at a different
target (SRD 5.2.1 p. 15). Show this source of Disadvantage only for a
visible enemy with a known open step who qualifies under the existing
sight check. The controller sees a flag, with no creature identifiers.
The warning never disables a shot or predicts the final dice. It also
applies to ranged spell attack rolls (#440). A save, an automatic hit
or a melee spell attack does not use it. Keep the warning and Half Cover
on the final typed choice when a player names a single target.

## Remarkable Athlete (#462)

[SRD 5.2.1 p. 49](https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf#page=49).
After a controlled Champion finishes a direct critical hit on their turn,
record a free combat activity offering a move. Its event sequence identifies
the offer, including when a second critical hit occurs on the same turn.
The acting player alone receives the option and current half-Speed budget.
A new action, attack or movement expires the offer. Recalculate eligibility
and the route before committing. Use the same protected movement handler
as Tactical Shift with a distinct event marker. Keep ordinary movement,
Second Wind charges and Bonus Action available. Out-of-turn interruptions
and moving between rays of a spell remain outside this implementation.

## First step out of reach (#445)

The acting player can receive up to eight adjacent anchors with an
Opportunity Attack risk. Compute this on the party map, from visible foes
who can still spend a reaction and see the mover. Send no attacker IDs or
statistics. This describes a step out of reach only. The controller still
checks route cost and landing, and the session still resolves each ordinary
step in sequence. Do not apply the warning to Tactical Shift.

## Later steps out of reach (#500)

A route can enter and leave reach within one command. Include anonymous
departure and arrival pairs for later steps, restricted to visible threats
and known floor. Bound origins by the movement budget and the first twelve
steps. The eight adjacent exits at the actual position keep the existing
first-step field. Each additional origin can have up to eight exits.
The browser checks its chosen path in order. Ignore unaffordable routes
and protected moves. A later reveal or an actual reaction may change
the result. No preview consumes a reaction or advances the dice.

## Primal Knowledge in combat (#545)

Protocol 72 offers the controller a Strength alternative during Rage
for Hide and Acrobatics grapple escapes. The host checks the feature,
effect, action and skill before changing the ability on the existing
check. Keep skill bonuses, Guidance, armor, other edges and action costs.
The activity label records the choice. General checks remain unchanged.

## Berserker Frenzy (#534)

Protocol 70 records the number of Frenzy dice on AttackRolled after
Shield. A Reckless Attack effect marked with Rage as its source
records the timing of the declaration. Recheck the feature, active
Rage, attack ability, current turn and previous use on a hit. Record
use on the turn so it survives restoration and expires on turn change.
An Unarmed Strike with Frenzy requests dice alongside its normal flat
modifiers. Weapon damage adds Frenzy after any Savage Attacker sets.
Keep one damage type and apply defenses to the total. SRD 5.2.1 p. 30.

## Barbarian Rage (#531)

Protocol 69 adds a Bonus Action to enter or extend Rage in combat.
Project the available action and remaining charges only to the controller.
Keep the entry round fixed on the effect. Its value records the latest
round of extension. Remove Rage when the next turn ends without renewal,
or after 100 rounds. A miss and a successful enemy save both count.
Automatic extension uses no action and cannot occur on a foe's turn.

Recheck equipped armor and charges before entry. Armor changes are already
unavailable in a fight. End the actor's concentration, block spellcasting
including automatic Shield, and remove Rage on paralysis or going down.
Keep the Strength damage modifier separate from weapon dice and a Light
attack's ability modifier. Use the ordinary damage defenses and roll edges.
See SRD 5.2.1 pp. 28–29. This is a neutral build through level five.

## Reaction use in initiative (#514)

Project a spent marker only for a controlled, fighting party character.
Read the reaction effect by its source. A readied attack targets the
opponent, while Shield and Uncanny Dodge target the reactor. Consume no
resources in the preview. Leave timing to the existing initiative expiry
and validation to the host. Familiars keep their separate status.

## Cleave on a direct attack (#561)

SRD 5.2.1 p. 90. Protocol 74 carries an optional second target on the
first attack and damage requests. The controller sees eligible pairs of
visible opponents. Verify the choice at declaration and check again
before making the second swing. A miss ends the sequence. A hit can
lead into Cleave even when the target resists all damage or falls.
Only the host creates the follow-up attack request. That request uses
the turn's one Cleave without spending an action, Bonus Action or
another attack from Extra Attack. It cannot chain. Recalculate the
attack against the new target. Leave the positive ability bonus out
of damage. Rage and Great Weapon Fighting apply normally. Off-turn
and automatic attacks are separate work.

## Push on a direct attack (#517)

SRD 5.2.1 p. 90. A trained player chooses a maximum of 5 or 10 feet
for the next direct attack. A hit after Shield moves the target before
the damage roll. Check size and grid alignment between the nearest occupied
squares. A row, column or diagonal gives an exact direction. Leave oblique
shots as ordinary attacks. Do not project the destination or obstacles.
Forced movement stops at the first invalid step and ends separated grapples.
It consumes no movement, triggers no Opportunity Attack and changes no
damage rules. Automatic attackers and reactions receive no new choice.

## Weapon reach feedback (#266)

For the active controller, each weapon can carry optional reach problems against
visible, standing foes. Compute these hints with the same reach and footprint rules as
an attack, using only the party's projected map. Keep the distinction between a range
limit and a blocked path. The session still validates each submitted attack against
the current authoritative state. This does not implement partial cover or modify
free-form declarations.

## Long-range attack hints (#408)

Keep the nearest footprint distance on the board. For a ranged weapon,
the **Long range** hint uses the nearest unobstructed line in the party's
known map, just as the attack roll uses the current map. A nearer square
behind a corner cannot supply normal range. Send only the visible target
identifiers to the player acting. This optional hint is a source of
Disadvantage (SRD 5.2.1 p. 15). The roll resolves any cancellation.

## Half Cover from intervening combatants and marked terrain (#302, #470)

The [SRD, p. 15](https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf#page=15) grants a single +2 to Armor Class
for Half Cover. For ranged weapon and ranged spell attack rolls, apply that
bonus before deciding if Shield can prevent a hit. The event and log disclose
the benefit without exposing a foe's AC. Weapon and ranged spell attack options indicate which visible
targets have cover. They remain valid targets.

The following board convention is an implementation decision. Use the same
center line and wall checks as reach. A visible upright combatant between the
attacker and target covers the shot. Omit creatures that are hidden, unseen,
prone, fled, knocked out or down. An open alternative in the same range band
avoids cover. Prefer normal range whenever available so a long shot cannot
supply a clear line to a normal attack. A blocked or out-of-range line never
counts. The preview uses the party map and the server resolves the current
shot against the actual map. No intervening creature identifiers travel with
the hint. An author can mark a low obstacle with a floor coordinate in
`halfCover`. Test intervening squares on that same line, excluding both
endpoints. Reuse the single bonus when another combatant or more terrain
covers the same shot. This also applies to the Dexterity saves already
using creature cover. Only revealed marks reach the board or its previews.
The markings have no effect on movement, discovery, line of sight or the
walls. Automatic height inference and melee reach remain separate.

### Three-Quarters Cover (#479)

A separate `threeQuartersCover` cell grants +5 when crossed. Keep the
strongest bonus on each open line (SRD p. 15). Compare all open lines in
the best available range band, using the lowest bonus for a target with
multiple squares. An area spell compares only the squares reached by the
spell. Keep the selected tiers with the pending roll. Target lists and
the attack record carry the applicable tier without blocker identity or
enemy AC. The tactical tie break prefers the lower cover bonus after
comparing sight. A shield with a second inner outline distinguishes this
tier independently of color. Protocol 59 retains old Half Cover data.

### Shield of Faith (#564)

Protocol 75 adds an encounter effect from a Bonus Action. Keep one
concentration record per caster for up to 100 rounds. Count the +2 AC
once and show one condition even when several casters maintain it.
Losing one caster's concentration leaves other sources in place.
Use the same Armor Class helper for initiative, attacks and the
Shield reaction. The sheet still shows equipment and base defenses.

### Drop Prone (#579)

Protocol 80 accepts a voluntary drop through CombatAction. Validate
current Speed rather than remaining movement. The usual activity event
adds Prone to the actor, so crawling, standing and attack modifiers
are shared with a failed Trip defense. A drop never moves the miniature.

### Escape check previews (#587)

Protocol 81 adds the Athletics and Acrobatics dice requests to the
acting controller's turn while an escape action is available. Include
Strength (Acrobatics) when Primal Knowledge permits it. Each preview
uses the same combat check builder as resolution, without a roll,
a DC, or an action commitment. The session rebuilds the check when
it validates the submitted action.

### Font of Inspiration (#590)

Protocol 82 shows available exchange levels to the controller. The Rest
panel uses Recover with a single slot. In initiative, CombatAction binds
the exchange to the current turn and view sequence. Both handlers rebuild
the available levels. One RecoveryChanged event records the resulting
balances together. Other players see the exchange in the log without
the resource snapshot. This is not a spell cast, so action, bonus action
and spellcasting restrictions remain unchanged.

### Font of Magic (#619)

Protocol 86 adds a Sorcerer exchange to the existing recovery path.
Under SRD 5.2.1 p. 66, spending a spell slot for Sorcery Points costs
no action. The session offers the controller each available level with
its capped gain. Recheck both pools at the submitted sequence, spend
the entire slot, and restore at most the missing points. Leave the
Short Rest feature and spellcasting allowance alone. No client command
sets the gain. Share the result text and keep balances controller-only.

### Restrained (#621)

Protocol 87 extends host corrections to Restrained (SRD 5.2.1 p. 187).
Keep the unspent walking balance during a mid-turn correction and
project zero until removal. When the turn began with zero, re-evaluate
Speed after removal with other restrictions intact. Handle attack
edges and Dexterity saves normally. No effect on consciousness or
concentration. Use only for a table ruling within an encounter.

### Bane (#623)

Protocol 88 records a final d4 penalty on attack and saving throw requests
and the corresponding combat dice. Keep physical faces positive. Apply
the sign only to the term's contribution and the displayed expression.
Preserve the kept d20, including for natural 1 and 20. The last d4
follows Bless when both effects apply. No penalty on checks or damage.

SRD 5.2.1 p. 112. Check visibility, group, range and slot before spending.
Drop prior concentration before the new Charisma saves. Each failed
target receives one effect for ten rounds, with no end-of-turn save.
Separate casters keep separate durations but impose only one penalty.

### Concentration time (#574)

Protocol 79 adds a display name and remaining rounds for the current
caster's controller. Use the original effect round, including on a
repeated Spiritual Weapon attack. Take one effect from a group casting
and resolve Hold Person by its recorded spell source. Keep the public
condition label, casting commands, saves and expiration checks intact.

### Longstrider (#604)

SRD 5.2.1 p. 145. A prepared caster can spend an action and one slot
to touch up to one party member per slot level. The caster may use a
familiar's Reaction for a single delivery. A group must be within the
caster's own reach. The spell requires no concentration. Overlapping
effects give a single 10 ft increase to combat Speed. Immobilization
still takes precedence. Add only the increase in effective Speed to the
caster's remaining movement on the current turn. Later turns and Dash
use current Speed. End the effect after 600 rounds or with the encounter.
The current spellbooks and free exploration pace are unchanged.

### Mirror Image (#607)

SRD 5.2.1 p. 150. A prepared caster targets themselves. Store three
duplicates in one non-concentration effect for ten rounds. Recasting
replaces the count and duration. Check after Shield and before on-hit
features. Use session dice for one d6 per remaining image. Any result
of at least 3 diverts the attack and removes a single image. Commit
the faces and count on AttackRolled with that attack's audience.
The intended target takes no damage from a diverted hit, including
Graze and Potent Cantrip. Damage without an attack roll ignores the images.

A Blinded attacker ignores the duplicates. No current attacker profile
models Blindsight or Truesight. A bat familiar cannot attack. Include both
exceptions when introducing attackers with those senses.

### Protection from Poison (#571)

Protocol 78. Use one combat activity to clear all Poisoned sources on
the target and apply a non-concentration ward. The effect lasts for
600 rounds or until combat ends. It grants a single Resistance through
the typed damage calculation. Only saves to avoid or end Poisoned benefit.
Cunning Strike marks those saves on application and at turn end. A new
Poisoned effect without a save can still take hold.

### Protection from Energy (#566)

Protocol 76. Reuse the party Touch routes, including familiar delivery,
and the damage type picker with the five choices from the spell.
Keep the effect distinct from the Resistance cantrip, which rolls a d4.
A ward contributes a resistance to the damage calculation after flat
reductions. The most recent overlapping ward applies. Keep each caster's
concentration record so an earlier ward can resume. The duration ends
after 600 rounds, on losing concentration or at encounter end.

### Innate Sorcery (#570)

Protocol 77. The trusted class grant and use counter gate activation.
Spend one Bonus Action for ten rounds. Keep concentration and Sorcery
Points independent. Only spells cast from the Sorcerer source receive
the attack edge and DC bonus. Pass the same source into later rays,
single saves and area saves. Keep the base spellcasting numbers intact.
This is exercised with the neutral Sorcerer definition.

### Mass Healing Word (#547)

Protocol 73 uses the existing spell group picker, distinct-target
limit and caster sight check. Lock the chosen party members in the
pending roll. Apply one CombatHealing to the first recipient and one
free recovery activity per remaining recipient in the same batch.
This follows Prayer of Healing's one-roll convention. The first
target's HP cap never reduces the total available to another target.
Keep party healing, including downed allies, consistent with Healing Word.

### Inflict Wounds (#510)

SRD 5.2.1 p. 143. Use the existing Touch path for a single foe.
After validating reach and cost, record one Constitution save and
lock its result into the pending damage roll. Use the paid slot for
the die count and preserve the original faces through save and replay.
A successful save halves the total before damage defenses. This spell
does not use an attack roll, a Dexterity save or Potent Cantrip.

### Shatter (#490)

Use the same bounded center picker and known lines as Fireball. Measure
a 10 ft radius and do not push creatures or apply Dexterity cover. Resolve
one shared Thunder roll and a Constitution save per creature, including
allies and the caster. Constructs roll with Disadvantage. Nonmagical object
damage needs object durability and is outside this implementation.

### Fireball (#396)

Apply the sphere in [SRD pp. 131, 188](https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf#page=131)
as a circle through the centers of grid squares, including its own center.
Use the normal range and line of effect for reaching a center. Then measure
a 20 ft radius by straight-line distance from that point and check the known
floor, walls and creature cover from there. Include the caster and allies.
Each affected combatant makes a separate Dexterity save before defenses.

To bound preview size, only visible combatants’ anchor squares are offered.
This is an implementation limit. Empty centers, vertical areas and scenery
ignition remain future work.

### Lightning Bolt (#390)

Use the board’s five-foot steps for the line in
[SRD pp. 144, 184](https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf#page=144).
Offer the eight compass directions and exclude the origin. The first twenty
steps along that direction form a one-square-wide line on known open ground.
Keep the clear path requirement and creature cover checks from Burning Hands.
Targets make separate Dexterity saves against the shared lightning roll.
The slots and actual targets come from the host.

### Burning Hands and Dexterity saves (#372)

The [SRD pp. 114 and 179](https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf#page=114)
give the cone its width and Half Cover a +2 Dexterity save bonus. The four
cardinal previews include square centers on the boundary. At distances of
one, two and three squares this covers one, three and three squares before
walls. The caster's square is outside the cone. Check each visible target
once and use its clearest affected square. Lock cover before the shared roll
so a creature going down during damage does not change another save.
Sacred Flame ignores Half Cover (p. 159).

## Consequences

- One fight per encounter, one encounter at a time; a module opts in per fight.
- Ordinary movement outside a fight is unchanged; inside one, a move is refused when it is not
  your turn or costs more than your movement left.
- Escorts do not follow while a fight is under way; they fight instead.
- An authored departure (`departsWhen`) of a combatant waits until the fight is over, then
  happens in the batch that ends it.

## First contact in the desktop playtest

An encounter may specify approach cells and the adventure state in which they
matter. Movement stops at the first eligible cell. The session uses only the
traversed path for position, distance, room entry, discovery, followers and
progress. Initiative then uses the existing visible, active foes and the ordinary
turn rules. The unused path is discarded. An approach with no eligible encounter
remains ordinary movement. Both legs of a stair move use the same turn budget.

## Combat spellcasting and actions (#144)

A player can now cast the prepared spells in the [coverage table](../RULES_COVERAGE.md#combat-casting-and-actions-144-adr-0035), Dodge, Disengage or Help an ally attack. Cunning Action also allows a bonus Dash or Disengage. This supersedes the earlier exclusions for those actions. Protocol 19 requires a matching host and client.

The Spellbook and direct player declarations send the same turn-bound command. Only the controlling player receives the casting options. The session checks the character build, turn, resources, visible target and geometry before committing the cost. A failed save or a missed attack does not refund a slot. Pending rolls preserve the paid level, casting source and remaining rays. Timed effects belong to this encounter. Spell use and healing update the existing resource ledger. Manual corrections remain available under ADR 0032.

The game checks each step out of a visible foe’s melee reach. A foe may attack once before its next turn. Disengage protects the mover for this turn. A hit that drops the mover stops the path. Player reactions, split targets, unlisted spells and actions remain outside this implementation.

## Class actions, tactical choices and spells (#146)

Protocol 20 adds optional combat state and new actions. Use the same build for the host and client. This supersedes the earlier exclusions for the entries in [Combat extensions](../RULES_COVERAGE.md#combat-extensions-146-adr-0035).

The session computes the legal targets, including the effects of Steady Aim, from the current encounter. The player and Aldric receive only visible choices. The session rechecks declarations and clicks at the bound turn before a cost is committed. A miss leaves Sneak Attack available. The turn stores its use by attacker, so a readied attack on another turn gets a fresh check. A reaction never takes the acting creature’s action.

A spell with several targets pays once after the entire selection is validated. Pending rolls store the assignment. Each saving throw advances the same journaled random sequence. Concentration and short effects expire by initiative or at encounter end. Aid and Mage Armor also affect later encounters on the same character. The campaign has no world clock to expire eight-hour effects yet.

## Turn-bound rulings and combat choices (#148)

Protocol 21 requires matching builds. The [coverage table](../RULES_COVERAGE.md#tactical-actions-and-prepared-spells-148-adr-0035) supersedes the earlier exclusions for these actions.

The normal CombatAction handler checks control, turn, visibility, casting source and action availability. Search, Study, Influence, Utilize and four utility cantrips can then reserve the turn through the existing adjudication flow. The session records the validated choice on IntentDeclared. Free speech cannot set that field. Only Utilize can additionally request an environment change, restricted to its selected reachable object. No ruling can perform a scripted interaction in combat. A committed check pays once even if its result is interpreted later. Declining, cancelling before commitment and stale rulings preserve the action.

The server also supplies current Speed separately from movement remaining, selects eligible cures, tracks Holy Water and the prepared Magic Initiate ward, and validates the cost and trail of a dragged target before taking reactions. Prepared spells with longer casting times explain that requirement in the Spellbook.

## Condition corrections and spells between fights (#150)

Protocol 22 requires a matching host and client. The [coverage table](../RULES_COVERAGE.md#conditions-and-extended-casting-150-adr-0035) supersedes the earlier exclusions for the listed effects.

The host can correct a visible combatant’s condition during an open turn. Corrections use the existing combat action event. The session rechecks the target, turn, authority and absence of a pending roll or ruling. Conditions use the existing encounter effect list.

Extended casting is a separate two-step declaration between fights. The session validates the current view sequence, actor, preparation, targets and resources. A completion command names the original casting event. The table confirms elapsed time as it confirms manual dice. An interruption invalidates the pending casting. Only a validated completion can spend a slot or component, advance the journaled healing roll, update tracked resources or replace a familiar. These commands neither advance the adventure nor grant control of another creature.

## Long Rests and familiars (#152)

Protocol 23 requires the same host and client build. [Coverage and limits](../RULES_COVERAGE.md#long-rests-familiar-turns-and-spell-conditions-152-adr-0035) supersede previous exclusions for tracked rest recovery, preparation, familiar movement and conditions delivered by spells.

The table confirms fictional time and acquired components. Commands bind to the controlling player and current sequence. The session derives eligible preparations, recovery, spell costs, movement and initiative. A familiar is a dynamic spirit with a non-attacking SRD profile and a link to its summoner. It occupies floor without gaining player authority, advancing objectives or expanding party knowledge. Its initiative record survives disappearance only through encounter cleanup. Condition saves use the session RNG. Aldric gets the player's visible spell outcomes from this encounter, including repeat saves, to answer questions without resolving them a second time.

## Familiar movement past allies (#426)

A familiar can cross a visible party member or willing escort to reach
open ground (SRD 5.2.1 p. 14, ADR 0024). The compass lists the first free
landing beyond up to four allied squares separately. A single arrow still
means five feet. In initiative the offer includes the cost of every square,
including difficult ground under an ally. Outside combat it shows distance.
The session rechecks occupancy, explored terrain, budget and link distance
along the entire straight path. Protocol 52 carries these extra choices
only on the controller's companion view. No new scouting or initiative rights.

## Familiar senses, Touch delivery and recovery (#170)

Protocol 24 pairs the new commands, events and projections. [Rules and current limits](../RULES_COVERAGE.md#shared-senses-touch-and-recovery-170-adr-0035) supersede the earlier exclusions. The session derives the summoner's sensory and targeting options from public knowledge and the spirit's location. Only the summoner receives the link. Looking around cannot change the actor of a movement or interaction. A single validated cast commits both costs. Turn effects record the two separate deadlines.

Recovery is per character. The table confirms fictional time and the host records environmental Exhaustion. The session derives die pools from the build, records each result and applies penalties to the tests where they belong. The player can stop after each roll. A failed or outdated command cannot spend a die or a slot. Projected facts support questions to Aldric without another roll or write.
