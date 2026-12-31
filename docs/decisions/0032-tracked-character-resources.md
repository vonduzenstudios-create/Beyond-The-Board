# ADR 0032: Tracked character resources (honor system)

Status: **Accepted** (owner decision C5-2, 2026-12-16: honor-system tracking alongside
automation; task #69). Implemented for C5b: current Hit Points, spell slots and limited uses of
party characters, recorded and corrected by their players.
Date: 2026-12-16

## Context

Since C3f and C3g the engine derives a character's Hit Point maximum, spell slots per level and
the uses of its limited-use resources (Second Wind, Action Surge, Channel Divinity, Arcane
Recovery), but nothing in play can spend them: there is no combat, damage, casting or rest, and
no GM consequence touches them (C5 plan). The owner chose to let players track them on the honor
system, like manual dice, so a playtest can keep its own score, and to keep that manual record
and correction available as automation arrives. A misplay must be correctable, for example
restoring a slot spent by mistake. The table should see corrections without seeing anything
private. The GM gains no new power.

## Decision

1. **Limits are derived, never stored.** `characterResourceLimits(template, catalog)` in
   `content/src/creature.ts` reads the existing derivations only: the Hit Point maximum
   (`characterHitPoints`), spell slots by level summed over the build's spellcasting sources, and
   each resource's uses at the character's level (`build.resources`). A template without a
   character section (Wren, every NPC stat block) has none and tracks nothing. The session
   validates against it and the sheet shows it, so both read one derivation.
2. **State stores what is spent, not current values.** `CreatureRecord.expended` (optional):
   `hitPointsLost`, `spellSlots` by spell level ("1" to "9") and `uses` by resource id, zero
   entries left out; no record means nothing spent. A content change can never leave a stored
   maximum behind. Old saves load unchanged: no state or save version bump (the `escortedBy`
   pattern). Resource ids are unique within a single-class build; a multiclass key (for example
   two classes with Channel Divinity) is decided when multiclassing arrives.
3. **One player command, amounts not deltas.** `CorrectCharacterResource { characterId,
resource, expended }`, where `resource` is `hit-points`, `spell-slot` with a level, or `uses`
   with a resource id. It states the new amount spent, so a resend or a double click changes
   nothing more (the command ledger already answers a resent id with its first outcome, and a new
   id with the same amount is refused as `no-change`). Spending, restoring and correcting are the
   same command: the client turns "Damage 6", "Heal 4", "Spend" and "Restore" into amounts.
4. **Validation in the session only.** Only the character's controlling player may issue it
   (not the host for someone else's character, not the GM, not the system). The character must
   have tracked resources; the slot level or resource must exist (`unknown-target`); the amount
   must be within 0 and the derived limit (`out-of-bounds`), so Hit Points stay between 0 and the
   maximum. Nothing else is checked: no casting, no rests, no action economy.
5. **Free, and outside the GM's basis.** The command is never queued and is allowed at any time,
   including while the GM adjudicates. The GM does not read these balances (C5c decides what the
   GM sees), so the event does not bump the creature's revision (ADR 0016 §5): a correction never
   makes a ruling in progress stale. This is the one creature change that does not bump it.
6. **One event, seen by the table.** `CharacterResourceCorrected { characterId, resource, label,
from, to, maximum }`, audience `party` (shared storytelling, ADR 0027), also written to the
   transcript as a `resource` item. Party creature views carry `expended`, so a reconnect sees the
   same balances; NPC views never do. The event carries only the resource and numbers: nothing
   from the sheet or anyone's private knowledge. The GM narration does not include it.
7. **Restore refuses what no longer fits.** `checkInvariants` (run on restore and after every
   command in tests) reports a record that spends more than the current content allows, names a
   slot level or resource the character does not have, or belongs to a creature with nothing
   tracked. A save is refused rather than silently changed; the owner can decide on clamping if a
   content edit ever needs it.
8. **The sheet shows the balance.** The play panel's character drawer shows current Hit Points in
   its title and a tracker above the read-only sheet (Damage, Heal, Set for Hit Points; Spend and
   Restore for each slot level and resource). The play model derives it from the limits (content)
   and the view's `expended`. Plain controls; visual design stays with the UI track.

Protocol version 15 (new command, event, view field and transcript item).

## Consequences

- Players can keep score in playtests now; nothing in play is automated by it.
- Future mechanics write the same record through their own events. The owner's design direction
  for them: when the recorded balance is insufficient, explain the discrepancy and offer the
  player a one-time choice to proceed anyway, separate from correcting the balance; combat may
  use stronger checks. Not built here.
- Not built: temporary Hit Points, Hit Point Dice spent, Short and Long Rests, death saves,
  spending through casting or features, GM awareness of the balances (C5c), and selection of the
  C4 characters in play (C5d). Wren has nothing tracked; Tamsin tracks Hit Points only.
- A burst of corrections takes transcript room (80 entries kept in state; the event log keeps
  all).

## Temporary Hit Points (#297)

A player may replace their character's temporary HP in the same tracker. The
[SRD 5.2.1, p. 18](https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf#page=18) keeps this balance separate from
healing and maximum HP. The player decides whether to replace the current amount.
Entering zero clears it. Short Rests keep it and completed Long Rests clear it.

The optional `temporary` field on a Hit Point correction carries the previous
balance, intended balance and previous HP loss. Validation checks both previous
values before recording one shared event, including when damage crosses from
temporary HP into normal HP. Heal and Set retain their existing meaning as direct
corrections to real HP. Manual corrections remain bookkeeping. Combat resolves
defenses first, then spends temporary HP. Damage still prompts Concentration checks
even when fully absorbed. Only overflow counts toward massive damage. The server
keeps the balance on the creature and omits it at zero, including on older saves.
Adding temporary HP never wakes or stabilizes a downed creature.
