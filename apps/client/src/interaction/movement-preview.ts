import type { CreatureView, PlayerView } from '@btb/protocol';
import { footprintCells } from '@btb/rules';
import {
  anchorCellAt,
  findPath,
  footprintAt,
  occupancyFor,
  occupantOf,
  withOccupiedTerrain,
  type GridCell,
  type GridMap,
} from '@btb/spatial';

/** Use the active player's projected board for both cameras. */
export function movementPreview(view: PlayerView, mover: CreatureView, map: GridMap) {
  const size = footprintCells(mover.size);
  // As the session does: a creature that is down can be passed but not stopped on.
  const turn = view.encounter?.turn;
  const incapacitated = new Set(
    view.encounter?.combatants?.filter((c) => c.incapacitated).map((c) => c.creatureId),
  );
  const occupied = occupancyFor(
    occupantOf(mover, [], turn ? mover.size : undefined),
    view.creatures.map((c) =>
      occupantOf(
        c,
        footprintAt(c.position, footprintCells(c.size)),
        c.size,
        // A creature knocked out before initiative is not on the combat roster.
        !!c.down || incapacitated.has(c.entityId) || (!!turn && c.effects?.includes('knocked-out')),
      ),
    ),
    !!turn?.halflingNimbleness,
  );
  const { impassable, noStopping } = occupied;

  const from = anchorCellAt(mover.position, size);
  const terrain = withOccupiedTerrain(map, occupied);
  return {
    from,
    impassable,
    noStopping,
    pathTo: (destination: GridCell) =>
      findPath(terrain, from, destination, {
        footprint: size,
        impassable,
        noStopping,
        ...(turn ? { combatCostFactor: turn.movementCostFactor ?? (turn.prone ? 2 : 1) } : {}),
      }),
  };
}
