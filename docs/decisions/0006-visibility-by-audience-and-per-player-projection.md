# ADR 0006: Visibility by audience and per-player projection

Status: Accepted. Implemented.
Date: 2026-12-15

## Context

Leaks should be designed out, not patched out (review D6).

## Decision

- Every event carries an audience: everyone, party, specific players, or server only.
- Clients receive only `projectFor(player)` views and the events their audience allows.
- RNG state, hidden creatures and unrevealed regions never appear in a projection.

## Notes

Amendments (audit 2026-12-15, owner-approved as early phase 3 requirements). F7 and F8 are
**implemented** (phase 3 step 1): `projectEventFor` in `packages/session/src/projection.ts`, and
`knowledge` keyed by holder (`party`, `character:<id>`) with a `holders` audience resolved through
current control in `src/audience.ts`. F9 is still planned.

- **Per-recipient event projection (F7).** Each event type gets a projection function
  `(event, recipient) → event | partial event | nothing`; the audience stays as a coarse first
  filter. For movement: only path segments inside the recipient's visible area, or an
  appeared/disappeared pair. Must exist before the first command that moves or changes a non-party
  creature, with a two-client test in which a hidden NPC moves.
- **Knowledge holders (F8).** Knowledge moves from one party-wide store to
  `knowledge: Record<HolderId, KnowledgeRecord>`, where a holder is a party (with an id) or a
  character. Audiences can name holders, resolved to players at delivery through current control.
  Must exist before the first discovery or private-narration consequence. Party splits can wait.
- **Several locations per player (F9).** `PlayerView.locations[]` is scheduled for phase 4 (party
  splitting, first person). Until then phase 3 AI context is keyed to the acting character and its
  location, never to the player's single projected location.

Amendment (2026-12-16, ADR 0026): who hears a narration is separate from who holds knowledge.
Narration goes to the whole table by default. Knowledge, its events and its journal entries stay
scoped to their holder. Only outcomes marked `private` are narrated to their player alone.

Visibility is region-level for now (you see the room you are in and rooms through open
doorways). Line of sight is planned with the rules engine.
