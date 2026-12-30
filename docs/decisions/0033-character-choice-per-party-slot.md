# ADR 0033: Character choice per party slot

Status: **Accepted** (slice issue #95, step S3; the owner asked to pick his character on
2026-12-16 and approved #95 as the next milestone at 23:34Z). Implemented: content field,
session command and event, player view, desktop picker, level 3 builds of the four
demonstration characters. Replaces the earlier C5d scope (#68) for the slice.
Date: 2026-12-16

## Context

Until now an adventure fixed who each party slot is (`placements[].templateId`). The first
playable slice (#95) lets the player choose their character at the table, before the GM's
introduction. The Ratcatcher, written for level 3 heroes, offers Tamsin (the authored default) and
level 3 builds of the four demonstration characters. The fixed comparison setup (#71) keeps
Tamsin, and adventures that do not opt in must play exactly as before.

## Decision

1. **Adventures opt in per party slot.** `placements[].characterOptions` (schema version 2) lists
   the other templates a party slot may be played as. `templateId` stays the default and comes
   first. Content validation refuses options on non-party slots, unknown or repeated templates,
   templates that are not `kind: character`, a footprint other than the default's (so the slot's
   anchor still fits), and private templates (the client draws the card from public content).
2. **The session decides.** `ChooseCharacter { characterId, templateId }` from the player who
   controls the slot, only while no GM is chosen (the first `SelectGameMaster` begins play and
   the introduction). It is refused for another player's slot, a template the slot does not list,
   and a slot without options. `CharacterChosen` (audience everyone) sets the creature's
   `templateId` in place, bumps its revision and clears any tracked resources (ADR 0032) of the
   previous character.
3. **Saves need nothing new.** The creature's `templateId` is already saved, so the choice
   survives save, restore, journal replay and reconnect. `checkInvariants` now also requires each
   creature's template to be one its placement allows, so a tampered save is refused.
4. **The view tells you what you may choose.** `PlayerView.characterChoices` lists your own slots
   that still take a choice, with the current template and the options (default first); empty once
   play begins. Protocol **16**.
5. **The desktop picker** (`CharacterChoiceScreen`, view model `character-choice.ts`, pure data for
   a later table flow and VR panel) opens before GM selection while a choice is offered. Each pick
   is sent at once; "Play as" moves on to the GM.
6. **Level 3 builds** `demo-fighter-3`, `demo-rogue-3`, `demo-cleric-3`, `demo-wizard-3`: the same
   people, origins and equipment as the level 5 builds, with the choices a level 3 character has,
   checked against hand-calculated values (`apps/server/test/demo-characters-level-3.test.ts`).

## Consequences

- Aldric reads the chosen character’s build for checks and advice (C5c, #67).
- Only the controlling player chooses; with several players, each chooses their own slot. The
  host may still choose the GM before others have chosen, which fixes their current choice.
- Not done: choosing during play, level-up, mixing levels within a party by rule, portraits.

## Level 5 eligibility and integration (#68)

The future Traditions demo will offer the four level 5 templates `demo-fighter`,
`demo-rogue`, `demo-cleric` and `demo-wizard`. The adventure will specify its default
and list the other eligible templates on the slot. No unpublished adventure content
is needed for this decision. The Old Crypt keeps Wren. The earlier level 3 slice
exception and the fixed playtest with Tamsin remain unchanged.

The development-only Training Yard in `tools/fixtures/character-choice` exercises
all four choices and a second slot with a narrower list. Run
`pnpm exec vitest run apps/server/test/character-choices.test.ts` for the WebSocket,
reconnect, saved-game and rejection checks. The fixture stays out of the player catalog.

The host starts a game with the adventure ID alone. A malformed new-game message with
an inline selection is rejected before the server can set aside a running game. Once
connected, each player chooses for their own slot through the existing command.
