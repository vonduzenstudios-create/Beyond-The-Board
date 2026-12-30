import { adventureAt } from './world';
import type { InteractiveObject } from '@btb/content';
import { footprintCells } from '@btb/rules';
import {
  anchorCellAt,
  cellKey,
  findPath,
  footprintAt,
  isFloor,
  NO_REGION,
  occupancyFor,
  occupantOf,
  positionForAnchor,
  regionIndexAt,
  type GridCell,
} from '@btb/spatial';
import { objectCellsNow, objectReachProblem, pathFeet, REACH_FEET } from './access';
import { shownNameOf } from './disguise';
import { creatureFootprint, currentMap, partyKnownMap, regionIdsOf } from './knowledge';
import type { PendingEvent } from './handlers/types';
import type { CreatureRecord, SessionState } from './state';
import { requireLocation, requireTemplate, type SessionWorld } from './world';

/**
 * Walking up to something before handling it (task #86, ADR 0023 access): at a table "I open the
 * door" includes crossing the room to it. Anything in the room a creature stands in is within its
 * reach for an action (`objectReachProblem`); when it is further than an arm's length the session
 * moves the creature there first, with the same grid movement a click on the board makes, so the
 * walk is shown, kept, saved and replayed like any other move. No new movement rules:
 *
 * - The walk stays in the room the creature is in (it approaches from its own side), on the map
 *   the party knows, around other creatures as a move would. It ends on the nearest square from
 *   which the thing is within five feet (`APPROACH_FEET`). It never passes through a wall, a shut
 *   door, or another room; with no such way there is no walk and nothing is handled.
 * - Only the acting creature walks, for its own action: an NPC asked to open something is not
 *   moved, and a remote control (a mechanism's `at`) is walked to instead of what it works.
 * - Outside encounters only: there is no encounter mode yet (Phase 7). When there is one, combat
 *   movement keeps its own budget and an approach is the player's move, not part of the action.
 *
 * Provenance: `implementation`.
 */

/** How close the walk brings the creature: the next square (SRD 5.2.1 grid, five-foot squares). */
export const APPROACH_FEET = 5;

export type ApproachPlan =
  | { readonly ok: true; readonly move?: PendingEvent }
  | { readonly ok: false; readonly problem: string };

function obstacles(world: SessionWorld, state: SessionState, mover: CreatureRecord) {
  return occupancyFor(
    occupantOf(mover, []),
    Object.values(state.creatures)
      .filter((other) => other.locationId === mover.locationId)
      .map((other) => occupantOf(other, creatureFootprint(world, other))),
  );
}

/** The cells to stand beside: the object's own, or its remote control's. */
function targetOf(
  world: SessionWorld,
  state: SessionState,
  object: InteractiveObject,
  viaControl: boolean,
): { locationId: string; cells: GridCell[] } {
  const control = viaControl ? object.mechanism?.at : undefined;
  return control
    ? { locationId: object.locationId, cells: [{ col: control[0], row: control[1] }] }
    : objectCellsNow(world, state, object);
}

/**
 * Whether `actorId` must walk to handle `object`, and the walk if it can: `ok` with no move when
 * it is already within reach, `ok` with a `CreatureMoved` event to apply first when it walks, and
 * a reason the table may read when it cannot get there.
 */
export function approachPlan(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  object: InteractiveObject,
  viaControl = false,
): ApproachPlan {
  const reach = objectReachProblem(world, state, actorId, object, viaControl);
  if (reach) return { ok: false, problem: reach };
  const actor = state.creatures[actorId]!;
  const local =
    adventureAt(world, actor.locationId).objects.find((o) => o.id === object.id) ?? object;
  const target = targetOf(world, state, local, viaControl);
  const here = creatureFootprint(world, actor);
  if (
    pathFeet(currentMap(world, state, actor.locationId), here, target.cells, REACH_FEET) !==
    undefined
  ) {
    return { ok: true };
  }
  const name = viaControl ? `the ${object.mechanism!.name}` : `the ${object.name.toLowerCase()}`;
  const blocked = {
    ok: false as const,
    problem: `${shownNameOf(world, state, actorId)} has no clear way to ${name} from here.`,
  };

  const { map } = requireLocation(world, actor.locationId);
  const rooms = new Set(
    here.map((cell) => regionIndexAt(map, cell)).filter((i) => i !== NO_REGION),
  );
  const inRoom = (cells: readonly GridCell[]) =>
    cells.every((cell) => rooms.has(regionIndexAt(map, cell)));
  const size = footprintCells(requireTemplate(world, actor.templateId).size);
  const known = partyKnownMap(world, state, actor.locationId);
  const walls = currentMap(world, state, actor.locationId);
  const occupied = obstacles(world, state, actor);
  // The walk stays in the actor's room: every other square is off limits to the search itself,
  // so a longer way round inside the room is found when the shortest crosses another room.
  const impassable = new Set(occupied.impassable);
  for (let row = 0; row < map.height; row += 1) {
    for (let col = map.minCol; col < map.minCol + map.width; col += 1) {
      if (!rooms.has(regionIndexAt(map, { col, row }))) impassable.add(cellKey({ col, row }));
    }
  }
  const { noStopping } = occupied;
  const start = anchorCellAt(actor.position, size);

  let best: { anchor: GridCell; cells: GridCell[]; feet: number } | undefined;
  for (let row = 0; row < map.height; row += 1) {
    for (let col = map.minCol; col < map.minCol + map.width; col += 1) {
      const anchor = { col, row };
      const cells = footprintAt(positionForAnchor(anchor, size), size);
      if (!cells.every((cell) => isFloor(known, cell)) || !inRoom(cells)) continue;
      if (pathFeet(walls, cells, target.cells, APPROACH_FEET) === undefined) continue;
      const path = findPath(known, start, anchor, { footprint: size, impassable, noStopping });
      if (!path || path.cells.length === 0) continue;
      // From its own side: every square walked is in the room it stands in.
      if (!path.cells.every((step) => inRoom(footprintAt(positionForAnchor(step, size), size)))) {
        continue;
      }
      if (!best || path.costFeet < best.feet)
        best = { anchor, cells: [...path.cells], feet: path.costFeet };
    }
  }
  if (!best) return blocked;
  const to = positionForAnchor(best.anchor, size, actor.position.y);
  return {
    ok: true,
    move: {
      type: 'CreatureMoved',
      payload: {
        entityId: actor.entityId,
        locationId: actor.locationId,
        from: actor.position,
        to,
        path: best.cells.map((cell) => ({ col: cell.col, row: cell.row })),
        distanceFeet: best.feet,
        fromRegions: regionIdsOf(world, actor),
        toRegions: regionIdsOf(world, { ...actor, position: to }),
      },
      audience: { kind: 'party' },
    },
  };
}
