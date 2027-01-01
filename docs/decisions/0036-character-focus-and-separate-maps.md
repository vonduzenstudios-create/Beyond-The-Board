# 0036. Character focus and separate maps

Accepted 2026-12-30 for desktop Phase 4, [#117](../PHASE_4_DESKTOP_PLAN.md#32-several-locations-per-player-f9)
and the owner's surface and underground decision in #240. Protocol 25 added focus. Protocol 27 adds cross-map travel. The map conversion follows separately.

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

Check the conversion with automated fixtures and the deployed client.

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

## Using a connection

A location can extend an existing stair entry with a `toLocationId` and an optional
`doorId` for a shared gate. The landing is in the destination location's coordinate
system. Author a return route explicitly. A cross-map connector has one destination.
Leaving out the target retains ordinary same-map stair behaviour.

Protocol 27 projects only a known approach, connector, local label and the fact that
the route changes maps. The Travel control sends the actor, current location and local
connector. A map click, a short step and Travel use the same validated approach.
The host verifies the gate, first contact, availability of the landing and space for
reachable followers. Travel is unavailable during a ruling or encounter. The arrival
costs no additional tactical movement because it only runs outside combat.

During an encounter, identify a blocked crossing from the near connector
and its projected `acrossMaps` flag (#526). Suppress automatic walking
across it and mark the table preview unavailable. Keep same-map movement
available. The host continues to validate travel independently.

The session commits the approach and arrivals together. Each arrival uses a
`CreatureMoved` event with an optional `fromLocationId`. Region presence revisions remain
keyed by location, even where two maps reuse a region ID. The existing save format
already records the location of each creature. A landing reveals floor from the
new position. A player remaining on the other map gets a refreshed board without
remote movement paths, discoveries or room descriptions. A same-map move keeps the
current presentation except when newly visible scenery needs loading.

## Converting overlapping floor

A geometry-only `locations/<id>.floors.json` plan separates the original grid
by region key, fills empty squares and connects both boards. The loader
indexes placements against the original floor before adding outdoor routes.
It keeps room text, the cast and adventure definitions in their source files
and validates the assembled result with the normal content checks.

The original identifier and grid origin stay with the surface. The lower board
uses the original coordinates for existing underground rooms. The two routes
use the same gates in both directions. A return stair may bind a local
`gateEdge` to the original door on the opposite map. The physical object, its
revision and its discovery still have one identity. Only its local edge, the
approach and the regions it reveals differ. The session checks that edge and
the far landing separately. A narrow exit can place followers in single file
if every intervening step is clear.

A location may share an existing scenery pack with `worldPackId`. The host
first checks the player's access to the requested board, then selects the
pack from its own definition. Only the requested board's projected regions
and objects authorize chunks. The static playtest uses the same published
assets for both floors. A change of floor discards held input and starts at
the confirmed position without asking for mouse capture again.

For a location marked `splitFrom`, old saves assign existing floor and
retired furniture cells to the lower board. Newly added stair ends do not
claim old cells. Rekey room knowledge and presence and preserve the history
and command ledger. Validate a converted view of the snapshot, replay its
original journal, then convert the result. The server checkpoints the new
layout before accepting new moves. The saved `separatedMaps` marker prevents
a newly occupied street cell being interpreted as underground on restart.

## Moving a miniature

A primary press on a controlled miniature reserves that pointer for moving it.
A click opens its sheet. A drag shows a path on the projected board. The figure
stays at the confirmed position until a committed movement arrives. Recheck the
character, location, turn, occupancy and remaining movement on release. Empty
ground and modified drags keep their normal camera controls.

The host projects the acting character's movement cost multiplier to their
controller. The same function prices the actual move, including crawling and
dragging. A tabletop move may request `faceTravel`. The host records the last
committed segment's heading in the destination position, measured in whole
degrees clockwise from map north. A heading only changes the displayed
orientation and the initial camera direction. It has no effect on visibility,
movement, attack rules or checks. Positions in earlier saves remain valid.
