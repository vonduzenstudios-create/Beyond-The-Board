import type { CreatureView, PlayerView } from '@btb/protocol';
import { footprintCells, GRID_STEP_COST_FEET } from '@btb/rules';
import {
  anchorCellAt,
  findPath,
  footprintAt,
  occupancyFor,
  occupantOf,
  withOccupiedTerrain,
  type GridCell,
  type GridMap,
  type PathResult,
} from '@btb/spatial';

type Turn = NonNullable<NonNullable<PlayerView['encounter']>['turn']>;
function costFactor(turn: Turn) {
  return turn.movementCostFactor ?? (turn.prone ? 2 : 1);
}

/** Use the price of the actual preview. Its grid already accounts for
 * passable enemies and only charges overlapping terrain once. */
export function routePrice(
  path: PathResult,
  turn: Turn,
  budget: number,
  protectedMove: boolean,
): string {
  const steps = path.cells.length;
  const base = steps * GRID_STEP_COST_FEET;
  const penalty = base * (costFactor(turn) - 1);
  const terrain = path.costFeet - base - penalty;
  const left = budget - path.costFeet;
  return [
    steps + (steps === 1 ? ' square' : ' squares'),
    path.costFeet + ' ft to move',
    ...(penalty > 0 ? ['+' + penalty + ' ft crawling or dragging'] : []),
    ...(terrain > 0 ? ['+' + terrain + ' ft difficult ground'] : []),
    budget + ' ft available',
    left < 0
      ? -left + ' ft short'
      : left + (protectedMove ? ' ft unused' : ' ft left after moving'),
  ].join(' · ');
}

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
        ...(turn ? { combatCostFactor: costFactor(turn) } : {}),
      }),
  };
}
