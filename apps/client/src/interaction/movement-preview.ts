import type { CreatureView, PlayerView } from '@btb/protocol';
import { dashOptions } from '@btb/ui';
import { footprintCells, GRID_STEP_COST_FEET } from '@btb/rules';
import {
  anchorCellAt,
  cellsEqual,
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

export function movementBalance(budget: number, cost: number, protectedMove = false) {
  const left = budget - cost;
  return left < 0
    ? -left + ' ft short'
    : left + (protectedMove ? ' ft unused' : ' ft left after moving');
}

/** The path already prices passable enemies and overlapping terrain once.
 * Use that price on both the tabletop and the first-person compass. */
export function movementExtras(turn: Turn, steps: number, costFeet: number): string {
  const base = steps * GRID_STEP_COST_FEET;
  const penalty = base * (costFactor(turn) - 1);
  const terrain = costFeet - base - penalty;
  return (
    (penalty > 0 ? ' · +' + penalty + ' ft crawling or dragging' : '') +
    (terrain > 0 ? ' · +' + terrain + ' ft difficult ground' : '')
  );
}

export function routePrice(
  path: PathResult,
  turn: Turn,
  budget: number,
  protectedMove: boolean,
): string {
  const steps = path.cells.length;
  return [
    steps + (steps === 1 ? ' square' : ' squares'),
    path.costFeet + ' ft to move' + movementExtras(turn, steps, path.costFeet),
    budget + ' ft available',
    movementBalance(budget, path.costFeet, protectedMove) +
      (protectedMove ? '' : dashOptions(turn, path.costFeet)),
  ].join(' · ');
}

// Matches the projected departure area in session/combat.ts. Later steps still resolve.
const RISK_STEPS = 12;

export function disengageOptions(turn: Turn) {
  if (!turn.yours || turn.disengaged || turn.paralyzed) return '';
  const regular = !turn.actionUsed,
    bonus = turn.cunningAction && !turn.bonusUsed;
  if (!regular && !bonus) return '';
  return (
    ' · Avoid with ' +
    (regular ? (bonus ? 'Disengage or Bonus Disengage' : 'Disengage') : 'Bonus Disengage')
  );
}

/** Only for affordable, ordinary routes. A lack of warnings says nothing about later steps. */
export function boardRiskHint(turn: Turn, cells: readonly GridCell[]) {
  if (!turn.yours || turn.disengaged || turn.paralyzed) return '';
  const step = firstRiskStep(turn, cells);
  const warning = step
    ? ' · ' +
      (step === 1 ? 'First step' : 'Step ' + step) +
      ' may provoke an Opportunity Attack' +
      disengageOptions(turn)
    : '';
  return (
    warning +
    (cells.length > RISK_STEPS
      ? ' · Opportunity Attack preview covers only the first ' + RISK_STEPS + ' squares'
      : '')
  );
}

/** 1-based step number for known exits from reach. A zero is no
 * advisory, not a guarantee. Actual reactions use the host board. */
export function firstRiskStep(turn: Turn, cells: readonly GridCell[]) {
  if (!turn.yours || turn.disengaged || !cells.length) return 0;
  if (turn.departureRisks?.some((c) => cellsEqual(c, cells[0]!))) return 1;
  if (turn.routeRisks)
    for (let i = 1; i < Math.min(cells.length, RISK_STEPS); i++) {
      if (
        turn.routeRisks.some(
          (e) => cellsEqual(e.from, cells[i - 1]!) && e.to.some((c) => cellsEqual(c, cells[i]!)),
        )
      )
        return i + 1;
    }
  return 0;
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
