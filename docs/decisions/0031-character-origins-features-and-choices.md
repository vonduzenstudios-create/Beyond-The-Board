# ADR 0031: Character origins, features and choices

Status: **Accepted** (owner, 2026-12-16, after independent review of the C3 plan). Implemented for
C3a: backgrounds, Origin feats, ability increases, sourced skill and tool proficiencies,
languages and the Alert Initiative bonus (`packages/content/src/origins.ts`,
`packages/content/src/build.ts`, `packages/rules/src/ability-scores.ts`). Implemented for C3b: the
nine SRD species with their choices and trait statuses (§10). Implemented for C3c: weapons,
ammunition, tools and foci as items with derived attack numbers (§11). Implemented for C3d: the
class feature framework with the Fighter, Rogue, Champion and Thief through level 5 and the
General and Fighting Style feats they take (§12). Implemented for C3e: the Cleric, Life Domain,
Wizard and Evoker features other than spells through level 5 and the Wizard's spellbook (§13).
Implemented for C3f: resource definitions for Second Wind, Action Surge, Channel Divinity and
Arcane Recovery (§14). Implemented for C3g: spell definitions and spellcasting foundations (§15).
Date: 2026-12-16

## Context

C1 and C2 derive a character's numbers from authored data: ability scores, flat proficiency
lists, a class and its level, equipment (ADR 0028, ADR 0029). C3 adds where those numbers come
from in the SRD 5.2.1: a background, a species, feats, class features and a subclass, each giving
fixed benefits and asking for choices. The C4 characters (four level-five characters) need them,
and a future character creator will need the same model. ADR 0010 plans a data-driven effect
system for phase 6; it does not exist yet.

## Decision

1. **A character is base data plus sourced grants, resolved in level order.** Definitions
   (backgrounds, feats; later species, classes, subclasses) are reusable content. Each one grants
   fixed benefits and declares choice points. The character section names the definitions it
   takes and records only its answers, in `choices`, keyed by where the definition is taken plus
   the choice's id (`background.ability-scores`, `background.tool`, `background.feat.<choice>`,
   `origin.languages`; later `fighter.4.feat`). Ids carry the class and level, so multiclassing
   and a choice made at a given level need no new shape. This is the static first slice of ADR
   0010's effect system: phase 6 extends it rather than replacing it.
2. **Authored abilities are base scores.** For a character with origins (a `background`, later a
   species), `abilities` are the scores as generated, before any increase: the only authored
   copy. Final scores are derived, base then each increase in order, each capped where its source
   says (20; 30 for Epic Boons). An increase that would pass the cap is rejected, never clipped.
   `creatureStatistics(template, catalog)` returns final scores, so check resolution, the GM
   context, the desktop card, Hit Points, carrying capacity and Armor Class all read the same
   numbers. A template with origins and no catalog throws rather than silently using base scores,
   and so does a build with any problem (unknown background or feat, invalid answer): the error
   names the template and its build problems. `characterBuild` still collects the diagnostics.
   Templates without origins (stat blocks, Wren, C1b and C2 fixtures) are unchanged.
3. **Every proficiency has a source.** A character with origins takes skills, tools and languages
   only from its definitions and answers; its flat `skillProficiencies`, `toolProficiencies` and
   `expertise` must be empty. Each grant keeps its source (label, provenance, the answer key if
   chosen) for breakdowns. Overlapping fixed grants are kept with every source and count once:
   the proficiency bonus never stacks (ADR 0028 §4). A _chosen_ proficiency that another source
   already gives is rejected, because the choice would be wasted. SRD 5.2.1 has no replacement
   rule for duplicates, so this is an `implementation` rule.
4. **Choice points are validated, not trusted.** Every choice point the character's definitions
   declare must be answered exactly once with the right count and kind; answers to choice points
   that do not exist are errors; a choice a definition fixes (Magic Initiate's list for Acolyte)
   may not be answered again; non-repeatable feats may not be taken twice and Magic Initiate only
   with a different list. Prerequisites are checked at the level the feat is taken once feats can
   be taken after level 1 (C3d). The validator reports problems with their answer keys; the
   content bundle rejects any.
5. **How far each benefit is automated is explicit.** Each benefit carries `automation`:
   `applied` (used in play now), `calculated` (derived and shown, not yet read by a game system),
   `described` (text the GM rules on) or `unavailable` (needs a missing system, which it names).
   Only `applied` and `calculated` benefits may carry grants or use mechanical choices (ability
   increases, skill or tool proficiencies); the schema rejects the contradiction. Every mechanical
   choice must be used by an applied or calculated benefit, so leaving `uses` out cannot bypass this.
   The names come from `MISSING_SYSTEMS`; when a system is built its id is removed, so every
   benefit that named it fails validation until its status is revised. Player-facing wording and
   presentation belong to C5 and the character sheet design track; GM use of described benefits is
   decided in C5.
6. **Definitions carry a short summary, a precise reference and the full text.** SRD content keeps
   its rules text verbatim (CC-BY 4.0, attributed in `docs/RULES_COVERAGE.md`) with the SRD page,
   so text and mechanics cannot drift.
7. **Contributions stay the one input to derived totals.** `Contribution` moved from `armor.ts` to
   `rules/src/contributions.ts` now that non-armour sources produce it. C3a adds `initiative`
   (Alert's Proficiency Bonus); later targets are added only when a source needs them.
8. **Tool variants are separate proficiencies.** Each Gaming Set and Musical Instrument variant
   "requires a separate proficiency" (SRD 5.2.1 p. 93). A background's fixed tool must be one
   variant (a category is offered through the choose form). Characters choose a variant; checks keep
   naming the generic tool, which a proficiency in any of its variants satisfies. The check schema,
   the protocol and the GM prompt are unchanged.
9. **Definitions are not mutable state.** Choices that can change in play (prepared spells, Weapon
   Mastery, Fighting Style on level-up) are initial conditions like starting equipment; once play
   can change them, a session record will be authoritative. Runtime Hit Points and resource
   counters remain C5.
10. **Species (C3b) are definitions like backgrounds.** A species (`content/species/`) lists its
    sizes, Speed, choice points and traits; each trait is a benefit with an automation status and
    may start at a character level (Draconic Flight, Large Form: 5). `character.species` needs a
    background. The template's `size` and `speedFeet` stay authored, because the board and the
    projection read them, and the build checks them against the species: a size it allows (the
    Human and Tiefling choice of Small or Medium is the template's `size`) and its Speed after
    traits (Wood Elf: 35 feet). New choice kinds: `skill` (Skillful, Keen Senses) and `feat`
    (Versatile, whose feat takes its answers under `species.versatile.<choice>`; a feat cannot ask
    for a feat). An `option` may grant (Wood Elf's Speed); such a choice must be used by an applied
    or calculated trait, like every mechanical choice. New grants and contributions:
    `hit-point-maximum` (Dwarven Toughness, 1 per level) and `carrying-size` (Powerful Build).
    Darkvision is calculated from the longest applicable grant (#317). Drow use
    their lineage range. The character sheet reports the winning source with
    its provenance. This calculation leaves region discovery, lighting and
    familiar senses unchanged. See [SRD 5.2.1 pp. 84–86](https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf#page=84).
    Trance and Naturally Stealthy were initially described. Resistances, save Advantage,
    breath, flight, lineage spells, Luck and Heroic Inspiration are `unavailable` and name the
    systems they need. A choice is asked from the lowest level of the benefits that use it: below
    that level an answer (or an answer for the feat it would give) is rejected as premature, and
    nothing it would grant applies. Option ids are unique within a choice. The Speed part names
    its source (the species, or the trait and option that set it, with their provenance) in the
    defenses breakdown; the template's `speedFeet` is still checked against it.
11. **Weapons, ammunition, tools and spellcasting foci are item kinds (C3c, ADR 0029).** Weapon
    columns live in `rules/src/weapons.ts` (`WeaponSpecSchema`); properties are fields, not
    strings. Weapon proficiency is a category, a category limited to weapons with Finesse or
    Light, or one weapon; classes carry theirs in `CLASS_CORE`, from the initial class as for
    armour training. `weaponAttack` derives the attack bonus and damage modifier with labelled
    parts, and Heavy's Disadvantage as an edge; it is `calculated`, read by no game system until
    attacks exist. Finesse lets the player choose Strength or Dexterity (p. 89); until a player
    can choose, the higher is shown, Strength on a tie: an `implementation` default, like the
    highest Armor Class (ADR 0029). The modifier arithmetic is the SRD's. Packs count as their
    contents here too. A tool item is one proficiency (a variant for Gaming Sets and Musical
    Instruments). A focus records its type and how it is used; a staff names its Quarterstaff.
    Ammunition is the bundle as sold, because single pieces would not have exact weights.
12. **Class and subclass features are definitions too (C3d).** A class definition
    (`content/classes/`) adds the class's skill choice, fixed tools and its features by level to
    the core traits in `rules/src/classes.ts`; a subclass (`content/subclasses/`) names its class.
    Features are benefits with a required `level` and an automation status, defined through
    `featuresThroughLevel`. Answers are keyed `<class>.<choice>` (`fighter.skills`,
    `rogue.expertise`); a feat or subclass chosen there takes its own answers under the same key
    (`fighter.feat-4.increase`). A class and its subclass are resolved together one level at a
    time: at each level the class's choices, grants and features, then the subclass's (chosen at
    its class level; a subclass feature below that level is rejected, in the bundle and in the
    build, so nothing a subclass grants is backdated), so features come in level order and a feat's prerequisite sees exactly
    what came before: its level is the level of the feature that gives it, its
    ability minimum reads the scores with the increases so far, and the Fighting Style feature is
    any class feature that gives a Fighting Style feat (p. 87). A feat choice without a category
    takes any feat the character qualifies for (Ability Score Improvement feature). New choice
    kinds: `expertise` (in a skill the character is proficient in, from any source, by the level
    the Expertise is gained: every source of that level or earlier qualifies whatever its order,
    and the level is carried through a feat taken by a class feature; pp. 61, 182), `language` (Standard or either table), `weapon-mastery`
    (weapon definition ids, different across every such choice, limited to proficient weapons
    when the feature says so) and `subclass`. New grants and contributions: a language, a tool
    proficiency, `armor-class` with `requires.armor` (Defense), `advantage` on Initiative or on a
    kind of check (Remarkable Athlete), `climb-speed` (Second-Story Work) and `weapon-attack` for
    Ranged weapons (Archery). Advantage, the Climb Speed and Archery were `calculated`: no game
    system read them yet (check-time features: C3h, §16). Levels 1 to 20 stay valid (owner
    amendment): a class without a definition gives its core traits only, and levels past
    `featuresThroughLevel` add a coverage note to the build, never a problem. Weapon Mastery
    choices are recorded and validated while the feature is `unavailable`, like spell choices,
    so they need no new shape when attacks arrive. `MISSING_SYSTEMS` gains `resources` (limited
    uses: definitions in C3f, counters in C5) and `post-roll-changes` (Tactical Mind).

13. **Cleric and Wizard features other than spells (C3e).** The Cleric (Life Domain) and Wizard
    (Evoker) use the class model of §12 unchanged. Spellcasting, Ritual Adept, Arcane Recovery,
    Memorize Spell, Channel Divinity and the subclass features are `unavailable` (spellcasting,
    resources, rests): no cantrip or spell choices are asked before spell definitions exist (C3g).
    A benefit may name the option it belongs to (`when`: an option of an `option` choice it
    uses): it is listed and applied only when that option is chosen, so each Divine Order shows
    its own features with their own statuses, and the one choice is answered once. Such a
    benefit may use only that option choice: choices are asked whatever option is chosen, so a
    choice that only an unchosen option needed would still be asked and grant. Conditional
    dependent choices are not supported yet.
    Features can now grant weapon proficiency and armour training (Protector Divine Order:
    Martial weapons, Heavy armor); `characterWeaponProficiencies` and `characterArmorTraining`
    add them to the initial class's core traits, so Armor Class, attacks, Weapon Mastery choices
    and the armour penalties the session applies to checks all read the same training. A
    `check-bonus` grant gives a bonus to checks of one ability with some skills equal to another
    ability's modifier with a minimum (Thaumaturge); it reads the final scores, after every
    increase, and check resolution reads it from C3h (§16). An
    `expertise` choice may list the skills it allows (Scholar). The Wizard's spellbook is a focus
    item of type `spellbook` (3 lb, p. 78); the SRD gives it no price, so an item's `costCp` may be
    `null`, written out so that a forgotten price is still an error.

14. **Resources are definitions on the class (C3f).** A class lists the limited-use resources of
    its features: the feature by name, uses by class level as breakpoints (from the feature's
    level, values never decreasing), what a Short Rest and a Long Rest restore (`none`, `one`
    expended use, `all`), an optional second value by level (Arcane Recovery's combined slot
    levels), and the SRD page. The feature must be exactly one feature of the class that every
    character of the class has: a feature with `when` (one option's) or a name shared by several
    features is rejected, because the build grants a resource by class level alone; conditional
    resources are not supported yet. Breakpoints stop at `featuresThroughLevel`: above it the build
    gives no number for the resource and adds a coverage note, so levels 1 to 20 stay valid and
    nothing is extrapolated. The build reports each resource the character has at its class
    level with its source and provenance. There are no counters, no spending and no rests: those
    are session state (C5), so `resources` stays in `MISSING_SYSTEMS` and the features that
    spend uses stay `unavailable`. Features that spend another feature's uses (Tactical Mind,
    Preserve Life) name it in their text; linking them is left to the counters.

15. **Spells are definitions; what a character has is resolved by the build (C3g).** A spell
    definition (`content/spells`, `packages/content/src/spell.ts`) holds the entries of its
    description as data (level, school, the classes whose lists include it, Casting Time with the
    Ritual tag, range, components with the Material text, Duration with Concentration), a short
    summary, the page and the verbatim description. A class's list is every spell whose
    `classes` names it: the SRD names a spell's lists in its description ("Class Spell Lists",
    p. 105), so the description wins where a class's table disagrees (Phantasmal Force is
    missing from the Wizard table; Flaming Sphere is Conjuration in its description, Evocation in
    the tables). C3g defines what the content needs: Cleric and Wizard spells of levels 0 to 3
    (the spells the two classes can have through level 5) and Druid cantrips and level 1 spells
    (Magic Initiate), 155 spells.
    A class's Spellcasting feature is data on the class (`spellcasting`): the feature by name
    (one feature every character of the class has, as for resources), the spellcasting ability,
    and by class level the Cantrips, Prepared Spells and slot columns of its table, through
    `featuresThroughLevel`; with `spellbook` (Wizard), the book's first level 1 spells and the
    spells added each level. The character answers `<class>.cantrips`, `<class>.prepared` and
    `<class>.spellbook` with spell ids. The build checks the counts at the class level (cantrips
    plus extra cantrips), that each spell is defined and on the class's list, that cantrips are
    level 0 and prepared and spellbook spells level 1 up to the highest slot level, that a
    Wizard prepares only spells in the book, and that the book could have been written level by
    level (each level's two spells of a level with slots then: for each spell level, the spells
    of that level or higher are no more than the spells added at class levels with such slots).
    Grants add to the Spellcasting feature of the class being taken: `always-prepared` spells
    (Life Domain Spells), which do not count against the number prepared and may not be chosen
    again (an implementation rule, like redundant proficiencies), and `extra-cantrips`
    (Thaumaturge). Only class and subclass features may give them.
    A definition's `spell` choice names its list (fixed, or an option choice whose option ids are
    classes), an exact level or a highest level, an optional school, and either the `ability`
    choice that is the spells' spellcasting ability (Magic Initiate: the source's own cantrips and
    always-prepared level 1 spell) or `into: spellbook` (Evocation Savant, subclasses only). The
    build reports spellcasting by source: the class or the place a feat was taken, the list, the
    cantrips, the prepared spells (chosen, then always prepared), the spellbook, the slots at the
    class level, and the spell save DC (8 + modifier + Proficiency Bonus) and spell attack
    modifier (modifier + Proficiency Bonus, p. 106) from the final scores, with labelled parts
    (`spellcastingNumbers` in `packages/rules/src/spells.ts`).
    Above `featuresThroughLevel` the spells are not checked: a coverage note, and an answer to
    `<class>.cantrips`, `prepared` or `spellbook` is a problem, as for any choice of levels not
    defined yet. Nothing is cast: slots are not spent, spells have no effects, cantrips do not
    scale, and lists change only by editing the character (replacing spells on a rest or a level
    needs C5). So `spellcasting` stays in `MISSING_SYSTEMS` and the class Spellcasting features stay
    `unavailable`; a feature whose whole effect is which spells the character has (Life Domain
    Spells, Evocation Savant, the Thaumaturge cantrip, Magic Initiate's Two Cantrips) is
    `calculated`.

16. **Check resolution reads features that change one kind of check (C3h).** The session's one
    check resolution path (`checkModifiers` and `checkAdvantage` in
    `packages/session/src/adjudication/resolution.ts`) reads the actor's build contributions
    through `templateBuild`, the same build its statistics come from, with two rules functions:
    `checkBonusModifiers` adds each `check-bonus` as a labelled part of the modifier
    (Thaumaturge), and `checkAdvantageEdges` adds each Advantage on an ability check as a labelled
    edge beside the GM's ruling, Inspired, tool and skill, Help and the armour penalties
    (Remarkable Athlete). Both apply only to a check of the named ability with the named skill
    ("Intelligence (Arcana)", pp. 8-9): an Intelligence check without a skill, or a Wisdom
    (Arcana) check, is another kind of check. The bonus is computed once, from the final scores,
    when the build is made, so an increase reaches it exactly once. Advantage sources never stack
    and cancel against Disadvantage through `edgeOf` (p. 8). This uses the existing edges path
    (C2c); the physical dice track has no gameplay integration and is untouched. A benefit that
    check resolution reads is `applied`; Remarkable Athlete's Advantage on Initiative is a
    separate benefit and stays `calculated` until Initiative is rolled in play. Characters without
    origins (Wren, stat blocks) have no contributions, so their checks are unchanged. Nothing new
    reaches the protocol: a bonus is one more modifier and an Advantage one more edge. Feature
    names have no length limit, so generated labels are shortened to the schema limits (80 code
    points for a modifier, 120 for an edge) with `boundedLabel`, as for armour (C2c). Every source
    is listed, never dropped, so the build rejects more than fits: at most
    `CHECK_FEATURE_BONUSES_MAX` (5) feature bonuses to one kind of check, the 8 modifiers less the
    ability, one proficiency and the GM's situational modifier, and at most
    `CHECK_FEATURE_ADVANTAGES_MAX` (5) feature sources of Advantage, the 12 edges less the seven
    other kinds of source. A `check-bonus` grant lists each skill once.

## Feature status on the live character sheet (#311)

The status convention in §5 still applies. The earlier implementation notes
in §§12–16 describe the first release of those systems. Current combat reads
the Fighter and Rogue mastery choices to resolve Graze, Nick, Push, Sap, Slow,
Topple and Vex. The Attacks
section distinguishes a trained property that needs manual handling from
one resolved by the session.

### Weapon Mastery at Long Rest (#496)

Single-class Fighters and Rogues can practice with different weapon types
when they finish a Long Rest (SRD pp. 48 and 62). The controller chooses
eligible, distinct types from the item catalog. The host validates the
full list, counting newly trained types independently of order. A Fighter
can replace one, including the fourth pick. A Rogue can replace either or
both with proficient types. Training never supplies equipment.

For the neutral single-class builds (#529), a Barbarian can replace one
melee type. Keep two choices in the original key and one in the level-four
key from that level onward. Ranger and Paladin can replace either or both
choices. The same item and eligibility checks protect restored lists. No
change to the command or save format. See SRD 5.2.1 pp. 29, 54 and 58–59.

Protocol 63 stores the optional list on RestChanged and the character.
The controller sees the choices in Rest and on the sheet. The public
announcement omits them. Combat builds use the same class keys as the
sheet. Changing character clears the list. An older save without edits
uses the original choices.

Cleric and Wizard Spellcasting, Disciple of Life and Potent Cantrip apply to
[supported spells](../RULES_COVERAGE.md). Players can review eligible prepared
spells on a Long Rest. Typed `spell-feature` grants select class preparation
and the two subclass effects independently of their display names. The sheet distinguishes maximum uses from the current
balance in the tracker. Completing a rest recovers eligible resources. Other
features, including Preserve Life, retain their own status.

Arcane Recovery (#312) uses the existing class budget, resource counter and
Short Rest window. The controller chooses a displayed combination of expended
slots. One RecoveryChanged event records the resulting resource balances and
a readable action. A player may also decline. This extends the Recover action
and its event vocabulary, so hosts and clients use protocol 33 together. Older
saves use the same resource records.

Memorize Spell (#315) attaches one optional swap to finishing recovery. The
host checks both spell IDs against the current Wizard choices. The reducer
uses the existing preparation record. Closing the recovery window in the same
event prevents a second swap. Protocol 34 ensures older hosts cannot silently
discard the choice. Wizard preparation includes book spells that have no
automated casting rule, explicitly labeled in both rest panels. Both rest events
show the changed preparation list only to the character's controller, matching
the snapshot. The rest announcement remains visible to the party.

### One replacement at a Long Rest (#542)

Protocol 71 adds the Ranger and Paladin preparation keys. Their projected
Rest options allow one replacement (SRD 5.2.1 pp. 54, 58). Compare sets
with the current list so changing order spends nothing. Resolve spell
and weapon choices together when the Long Rest completes. Keep the
draft local and the committed choices with the controlling player.
Restoration checks the saved choices against the class build. It does
not impose a one-change limit relative to the starting build, since a
character may have finished multiple Long Rests.

## Consequences

- No change to protocol, saves, session state, events or the GM prompt for existing content. Wren
  and the adventures have no origins; their numbers, the regression snapshots and the GM context
  are unchanged.
- The content bundle gains `backgrounds` and `feats`. Functions that read final statistics take
  the content catalog (`characterDefenses`, `characterLoad`, `startingEquipmentProblems` take it
  instead of the item map; `creatureStatistics`, `characterHitPoints` and the desktop card accept
  it).
- The content bundle gains `species` (C3b). Species add no languages: SRD 5.2.1 gives languages
  only through the origin step (p. 20).
- Acolyte and Sage characters were rejected until spell definitions existed; since C3g their
  Magic Initiate spells are validated like any other answer.
- The content bundle gains `spells` (C3g). A Cleric or Wizard character through level 5 must now
  answer its spells; the client bundle carries the 155 spell definitions.
- The content bundle gains `classes` and `subclasses` (C3d). `creatureStatistics` takes Expertise
  from the build, and `characterDefenses` and `characterWeaponAttacks` read the build's
  contributions (Defense, Second-Story Work, Archery). A template with a background but no
  class definition is unchanged apart from a coverage note.
- Background equipment packages are not modelled: a level-five character's starting equipment is
  the GM's call (SRD 5.2.1 p. 24) and stays authored per character (ADR 0029).
