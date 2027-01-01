# ADR 0029: Equipment definitions and Armor Class

Status: **Accepted** (owner decisions, 2026-12-16). Implemented for C2a: armour, Shields, starting
equipment and derived Armor Class (`packages/rules/src/armor.ts`, `packages/content/src/item.ts`).
Implemented for C2b: adventuring gear, equipment packs, starting quantities and coins, carried
weight and carrying capacity (`packages/rules/src/carrying.ts`). Implemented for C2c: armour
penalties on ability checks (`armorCheckEdges`, `session/src/adjudication/resolution.ts`). Runtime
item instances and armour penalties on attacks, saving throws, spellcasting and movement are
planned with those systems. Weapons, ammunition, tools and spellcasting foci are item kinds since
C3c (ADR 0031 §11).
Date: 2026-12-16

## Context

The character track (ADR 0028) needs armour and Armor Class before it can describe a full
character. The world already has one ownership system: objects carried by a creature
(`carriedBy`), keys held by creatures (`state.keys`), one `custody` consequence and one
`ItemTransferred` event, read through `session/src/possessions.ts`. Equipment must not become a
second inventory beside it.

## Decision

1. **Item definitions are reusable content.** `content/items/*.json`, validated by
   `ItemDefinitionSchema`, one entry per kind of item (Chain Mail, Shield), with provenance, weight
   and cost. A definition is never owned; it describes. C2a has the kinds `armor` and `shield`;
   other kinds arrive when something needs them.
2. **Starting equipment is initial conditions only.** A character section lists
   `equipment: [{ item, equipped }]`, references to definitions. It is read the way `keyHolders`
   seeds keys: once equipment can change in play, the session's runtime record is authoritative
   and the authored list never overwrites or duplicates it. Until then nothing in play changes
   equipment, so the authored list is the whole truth.
3. **Item instances are designed, not built.** When equipment first needs to change during play,
   `ItemRef` gains a third kind, `{ kind: 'item', instanceId }`, held in an optional state field
   defaulted from content (no save migration), moved by the existing `custody` consequence and read
   through the existing possessions API: one authoritative ownership record. Keys and locks stay as
   they are; a future physical key item references the existing lock relationship rather than
   duplicating its ownership.
4. **Carried is not equipped.** Only entries marked `equipped` give a benefit. At most one suit of
   armour and one Shield may be equipped; content with two is rejected.
5. **Armor Class is derived, never stored.** `defenses()` in `rules` takes the statistics, the
   worn equipment, the creature's training and any other contributions, and returns Armor Class,
   Speed and penalties, each total with its parts (value, label, provenance). Worn items carry their
   definition's provenance: a value the item authors (its Armor Class, Shield bonus, Stealth
   column) is attributed to the item, while a rule the SRD applies to any armour (Dexterity by
   category, training penalties, the 10-foot Strength reduction) stays `srd-5.2.1`, so homebrew
   armour is never credited to the SRD. Every total equals the sum of its parts; where Speed would
   fall below 0, an explicit `implementation` part brings it back to 0.
6. **Several base calculations, one in effect.** Unarmored (10 + Dexterity), worn armour and
   feature bases (such as Unarmored Defense) are all candidates; each states when it is eligible
   (no armour, no Shield). The highest eligible one is used by default; ties go to the first
   listed. A caller may name another eligible base. Automatic selection is an implementation
   convenience labelled `implementation`, not an SRD rule; the SRD lets the player choose. No
   selection interface is built.
7. **Contributions.** The single new input ADR 0028 §8 anticipated: a contribution names the
   statistic it changes (`armor-class-base`, `armor-class`, `speed`, `d20-tests`, `ability-check`,
   `spellcasting`) and carries its label and provenance. Equipment produces them now; class
   features, spells, conditions and magic items will produce them later through the effect system
   of ADR 0010. Only the targets a current source needs exist; this is not a general effects
   engine. (From C3a the type lives in `rules/src/contributions.ts` and gains `initiative`; ADR
   0031.)
8. **Penalties are derived once and applied where a system exists.** Untrained armour
   (Disadvantage on Strength and Dexterity D20 Tests, no spellcasting), a missed Strength
   requirement (Speed −10 feet) and Stealth Disadvantage are derived by `defenses()`. From C2c,
   ability checks apply theirs (decision 13); attacks, saving throws, spellcasting and movement
   will read the same penalties when those systems exist.

## C2b: catalog, coins, weight and capacity

9. **Gear and packs are definitions too.** Kind `gear` is a catalog entry (weight, cost,
   provenance) whose uses are not modelled yet. Kind `pack` lists other definitions with
   quantities. A pack is a purchase bundle, not a container: carrying one means carrying its
   contents, so the pack is never weighed or counted beside them. Packs cannot nest or list an
   item twice, and a pack's authored weight must equal its contents' (the SRD's all do), which
   catches a mistyped table row.
10. **Starting quantities and coins.** Each starting entry has a `quantity` (default 1); an
    equipped entry has quantity 1 and must be armour or a Shield. Starting `coins` per
    denomination sit beside the equipment, under the same initial-conditions rule.
11. **Exact arithmetic.** Coins are valued in Copper Pieces (integers). Weights are summed in
    hundredths of a pound, so ½ lb items, coins (50 to the pound) and a Tiny creature's
    Strength × 7.5 are exact; content weights must be whole hundredths.
12. **Load is derived with its lines.** `characterLoad()` lists every carried line (packs
    expanded, each with its own item's provenance, worn armour included, coins last) against
    standard SRD carrying capacity from Strength and size. Starting equipment over capacity is
    rejected. No encumbrance penalties: the SRD defines none beyond the drag, lift or push limit,
    and optional campaign rules wait for separate approval.

## C2c: armour penalties on ability checks

13. **The session applies them, never the GM.** When a check is committed, the session gathers
    every source of Advantage and Disadvantage: the GM's committed state, `inspired` and
    `hindered`, tool and skill proficiency, Help, and the armour penalties
    `armorCheckEdges(characterDefenses(...).penalties, check)` returns. Untrained armour applies
    to any check whose ability is Strength or Dexterity, whatever the skill or tool; the Stealth
    column to Dexterity (Stealth) only, as the SRD words it. The GM neither names nor calculates
    them, and no prompt mentions them.
14. **Sources never stack, and the sides cancel.** `edgeOf()` gives Advantage if any source
    grants it and none imposes Disadvantage, and the reverse; otherwise neither (SRD 5.2.1 p. 8).
    Armour penalties are persistent: only `inspired` and `hindered` are used up, as before.
15. **The reasons travel with the dice request.** `DiceRequest.edges` lists every source
    considered, cancelled ones included, each with its label and provenance, so the roll prompt
    can say why. The field is optional: omitted when empty and absent from requests recorded
    before C2c, so saves and the protocol version are unchanged (an older client ignores it).
    Every generated request fits its schema whatever the content: a label longer than 120
    characters shortens the name with "…" and keeps the explanation ("… without Heavy armor
    training"), and all proficient helpers share one Help source ("Help from Wren, Tam and 3
    more"), since Help gives Advantage once. The session makes at most one source of each kind
    (GM ruling, inspired, hindered, tool and skill, Help, untrained armour, Stealth): 7, within
    the schema's 12.
16. **Until equipment changes in play, the authored starting equipment is what is worn.** When
    runtime item instances arrive, the session reads its own record instead (decision 3).

## Runtime equipment (#268)

This implements the wearable part of decisions 2, 3 and 16. Each starting stack
has an instance ID scoped by character, template, ordinal and item definition.
Before the first change, old snapshots and new characters both derive these records
from starting gear. After a change the session owns that character's gear. Validate
the original identities and bundle quantities until transfers are supported.
Character replacement drops these records with the other per-character resources.

Read equipment through the possessions and gear helpers. Adventure custody still
accepts only authored keys and objects. Equipment is not offered as an adventure
item or a new GM consequence. The controller can change a single worn flag between
encounters. The session checks authority, timing, current sequence, inventory, stack
size and stacking limits. The player confirms the displayed time or action. No world
clock advances. A committed event updates the sheet and the same derivations used
for checks, spell access and combat. Only the controller receives the gear list.
Protocol 30 requires matching client and server versions.

## Ammunition expenditure (#270)

On protocol 31, a direct ammunition stack also records spent pieces and shots
in the current encounter. This preserves starting stack identity and the catalog
bundle unit. Use the same session lookup for availability, shot resolution and
the owner's projections. A search removes the spent pieces it recovers and clears
the encounter counts. Old gear without counters is full. Only the controller
sees the inventory. The spend event is server-only.

## Carried ammunition (#406)

The sheet and Gear share a single load calculation using the controller's
existing spent counters. A partial stack contributes the catalog weight in
proportion to the pieces left. Combine partial stacks of the same definition
and round to the nearest hundredth of a pound, with ties up. This is an
implementation choice. Whole bundles, contents of packs and unspent starting
equipment retain their catalog values. Recovery changes the same counters.
No save, protocol or capacity changes are needed.

## Spell supplies (#413)

The session already records spent Holy Water and incense, plus portions of
incense acquired at the table. Derive balances from these counters in
equipment order, including supplies inside a pack. Use separately acquired
incense last. This order is an implementation convention for identical
items. Only the controller receives the optional balances. Use the same
numbers for spell availability, the sheet, Gear and weight. A zero balance
leaves a pack intact and prevents using an empty loose stack. Existing saves
need no changes. Record a new portion only after the previous supply runs
out, matching the existing Spells control. There is no new source of items.

## Healer’s Kit (#421)

Protocol 50 adds a First aid choice. Stabilization, the Utilize action
in combat and one kit use resolve together. The session selects the first
nonempty stack in equipment order. Each kit in a stack starts with ten uses.
Store kitSpent alongside its stable instance identifier. Missing counters
mean a full kit. Validate the item type and maximum on restore. The kit retains
its catalog weight. The controller sees the balance, others see the first aid.

## Original consequences

- No change to protocol, saves, session state, GM context or existing adventure content. Wren and
  the adventures have no character section, so they derive no defenses.
- A new kind of content (`items`) joins the bundle; the client and the content tools load it.
- Monsters keep their stat-block Armor Class (natural armour included, SRD p. 254); deriving it is
  phase 7.
