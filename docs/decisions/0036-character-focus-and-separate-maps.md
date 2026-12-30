# 0036. Character focus and separate maps

Accepted 2026-12-30 for desktop Phase 4, [#117](../PHASE_4_DESKTOP_PLAN.md#32-several-locations-per-player-f9)
and the owner's surface and underground decision in #240. Focus ships first. Cross-map travel
and the map conversion follow separately.

## Character focus

A controller can have characters in two places. Protocol 25 sends a nonempty
`PlayerView.locations` array in party slot order, deduplicated by location ID. The session
uses the existing party map, visibility and knowledge functions on each occupied location.
The start location remains the fallback for a spectator. Only a character controlled by
this player can add a location. A world pack request must match a location in the current
projection for its bearer token. The server checks the visible regions and objects of
that specific board every time (ADR 0034).

Each board includes its visible creatures, objects, stairs, encounter and local actions.
The table's objectives, queue, attention and audience-filtered records travel once per
update. Character knowledge and party knowledge keep their existing audiences (ADR 0027).
The client chooses a controlled character locally. For existing presentation code, the
decoded view exposes the active board's fields and puts the chosen actor first in its
local copy of the player's slots. On a switch it clears the previous targets and draft.
The session's slots never change. The chosen ID survives a reconnect to the same session
and follows the actor's current location. A new session or loss of control drops the choice.
Focus causes no command, saved field, event, roll or change to GM context. Both ends must
upgrade together. An old welcome produces the version warning even if its view cannot decode.

## Surface and underground travel

A grid coordinate is local to its location (ADRs 0004 and 0006). Keep the existing surface
identifier and origin. Give underground floor its own location and world presentation.
Keep ordinary rooms on a continuous board. Link the existing stairs and hatch explicitly
across locations. Walking onto an eligible connection and choosing it in Travel must use
the same session validation and events. Preserve knowledge and door requirements, movement
restrictions, costs, footprint and occupancy checks. If the landing or a required companion
cannot be placed safely, leave the party where it was. Never reveal an unseen destination
through a route label or a world file. No new interiors or narrative are part of this decision.

Before shipping the conversion, cover these cases with automated fixtures and a deployed
client check.

- Put a street and an underground room at the same coordinates. Verify independent
  walkability, occupants, discoveries, and scenery for two players and one split controller.
- Travel both ways with a companion. Verify positions, party membership, door state and
  discoveries through a save and reload. Check an occupied landing, a closed or unknown
  connection, and movement while the session is busy.
- Restore pre-conversion saves above and below ground using the old region membership to
  disambiguate coordinates. Preserve existing object and character IDs, private knowledge
  and the original save on a failed migration.
- Keep old same-map stairs and ordinary room crossings working without a world reload.
  Only extend the outdoor road over the old underground footprint after these checks pass.
