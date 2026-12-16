# ADR 0027: Shared storytelling: world state, character knowledge and audience

Status: Accepted (owner, 2026-12-16). Implemented for knowledge outcomes (R4a review, PR 23).
Date: 2026-12-16

## Context

Beyond the Board should feel like a session at a real table. At a real table the players hear the
Game Master narrate together, including what an NPC whispers to one character. Only that
character learns it in the world, and players are trusted not to metagame.

Until now, knowledge kept by one character was also narrated privately. A whisper to one
character, or any `knownBy: "actor"` outcome, sent the whole narration to that player alone. That
tied two separate things together: who learns something and who hears the narration. It also
narrated a turn to the whole table when only some of its knowledge belonged to the party,
because the turn went private only if every knowledge outcome was private.

## Decision

Three concepts stay independent:

1. **Authoritative world state**: what is actually true. It is kept in session state and changed
   only through command, validation, events and the reducer (ADR 0003, ADR 0009).
2. **Character knowledge**: what each character has learned. It is kept in `knowledge` by holder:
   the party, or one character (ADR 0006 F8). Journal entries and knowledge events go only to the
   players who control the holder.
3. **Presentation audience**: which human players receive a narration. It is the party (the whole
   table) by default.

Rules:

- **Shared by default.** Narration goes to the whole table, even when an outcome is learned by one
  character alone. The narration context labels such an outcome with `knownBy` (that character's
  name). The GM narrates it as said or shown to that character, never as known to anyone else.
- **Narration grants no knowledge.** Hearing a narration does not add it to anyone's knowledge.
  Knowledge changes only through the knowledge events of consequences (`TopicTold`,
  `SecretDiscovered`, `FactRecorded`), for the holder they name.
- **Explicitly private, by exception.** A discovery, `tell` or fact consequence may set
  `private: true` for secret instructions, a personal objective or deliberate GM discretion.
  - The session accepts it only for knowledge the acting character alone keeps. Something the
    party learns, or a door or object on the shared map, is rejected.
  - The same holds when a private `tell` would reveal one: a topic linked to a secret door or a
    hidden object the party has not found is rejected before anything applies. A topic linked to
    lore stays with the character.
  - A turn with any private outcome is narrated to the acting character's player alone. The
    party-wide parts of that turn still reach everyone through their own events and journal.
- **Who may act on what.**
  - The adjudication context lists only the party's and the acting character's knowledge.
  - The recent conversation marks a turn whose revelations only some characters learned
    (`onlyKnownBy`, from the adjudication record's `confidedTo`). The GM then does not let
    others, or NPCs who were not told, act on it.
  - NPCs act only on their own authored mind, what they were told and what they perceived.
- **Combined calls.** A combined interpret-and-narrate call (path C) writes narration before the
  audience is known, so its context leaves out what the actor alone knows. A no-roll answer with
  narration (path D) is combined only when the context holds no such knowledge. A privately
  presented narration never enters the table's recent conversation.

## Consequences

- Character knowledge stays as it is: knowledge records, holder-scoped events, journal entries
  marked "Only you", and the per-player projection (ADR 0006).
- Three event payloads and three consequence types gain a `private` flag (default false).
  - Event payloads: `TopicTold`, `SecretDiscovered`, `FactRecorded`.
  - Consequence types: discovery, tell and facts.
- Told entries also gain a `private` flag (default false), and adjudication records gain
  `confidedTo` (default empty). Older saves and journals load unchanged.
- Protocol version 10 (from R4a) covers this, since neither change has shipped yet.
- Duplicates of one item are judged per holder (ADR 0024 R4a): seeing one copy of a key change
  hands says nothing about anyone else who holds a copy.

## Later phases (not implemented)

- A turn that mixes private and table content is narrated privately as a whole. Splitting it into
  a table narration and a private aside needs a second narration stream. It belongs with
  multiplayer in phase 7.
- Private messages between players, private GM messages and hidden GM rolls are in the vision
  (sections on multiplayer and dice). They stay in their phases.
- AI-controlled companions (phase 8) will hold their own character knowledge like any character,
  and act only on it.
- Line-of-sight and earshot rules for who overhears a whisper belong with the rules engine. For
  now, overhearing is the GM's ruling: a fact for the party, or a tell to the party.
