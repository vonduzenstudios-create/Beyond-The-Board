import type { CreatureView, PlayerView } from '@btb/protocol';
import { footprintCells } from '@btb/rules';
import {
  anchorCellAt,
  canStep,
  cellsEqual,
  footprintAt,
  regionIndexAt,
  type GridCell,
  type GridMap,
} from '@btb/spatial';

import { publishedStairRuns } from '../app/published-world';

export const COMBAT_STAIRS = 'Finish combat before changing maps.';

/** Only the projected near threshold matters. Don't consult the far landing. */
export function isCombatExit(view: PlayerView, grid: GridMap, cell: GridCell) {
  if (!view.encounter || !view.location.stairs?.length) return false;
  const region = grid.regions[regionIndexAt(grid, cell)]?.id;
  return view.location.stairs.some((route) => route.acrossMaps && route.via === region);
}

/** The known approach only. The host still checks the far landing.
 * Check the edge from our current cell as well as the rest of the run. */
export function stairApproach(view: PlayerView, grid: GridMap, actor: CreatureView) {
  return view.encounter ? undefined : openApproach(view, grid, actor);
}

/** A combat hint explains the closed crossing without offering the trip. */
export function blockedStairApproach(view: PlayerView, grid: GridMap, actor: CreatureView) {
  return view.encounter && view.location.stairs?.some((route) => route.acrossMaps)
    ? openApproach(view, grid, actor)
    : undefined;
}

function openApproach(view: PlayerView, grid: GridMap, actor: CreatureView) {
  const stairs = view.location.stairs;
  if (!stairs?.length || view.attention || footprintCells(actor.size) !== 1) return;
  const standing = anchorCellAt(actor.position, 1);
  const region = (cell: GridCell) => grid.regions[regionIndexAt(grid, cell)]?.id;
  for (const run of publishedStairRuns(view.adventureId, view.location.id)) {
    for (const [index, tile] of run.entries()) {
      if (!canStep(grid, standing, tile)) continue;
      const destination = stairDestination(view, grid, actor, tile);
      if (
        cellsEqual(destination, tile) ||
        (view.encounter && !isCombatExit(view, grid, destination))
      )
        continue;
      const exit = stairs.find((s) => s.from === region(tile) && s.via === region(destination));
      if (exit) return { tile, label: exit.label, treads: run.slice(index) };
    }
  }
  return undefined;
}

/** Translate a deliberate step or floor pick, never the position received on arrival.
 * Only the session can resolve the other end, the full cost and the landing. */
export function stairDestination(
  view: PlayerView,
  grid: GridMap,
  actor: CreatureView,
  tile: GridCell,
): GridCell {
  const stairs = view.location.stairs;
  if (!stairs?.length) return tile;
  const region = (cell: GridCell) => grid.regions[regionIndexAt(grid, cell)]?.id;
  const from = region(tile);
  for (const steps of publishedStairRuns(view.adventureId, view.location.id)) {
    const start = steps.findIndex((step) => cellsEqual(step, tile));
    if (start < 0 || start === steps.length - 1) continue;
    // Opening a hatch while standing on a tread must still let the player back out.
    const standing = anchorCellAt(actor.position, footprintCells(actor.size));
    const current = steps.findIndex((step) => cellsEqual(step, standing));
    if (current >= start) return tile;
    const entry = steps[steps.length - 1]!;
    const via = region(entry);
    if (!via || !from || !stairs.some((s) => s.from === from && s.via === via)) continue;
    // A hatch can also be closed at the far end of a known staircase.
    if (
      view.objects.some(
        (door) =>
          door.kind === 'door' &&
          door.state !== 'open' &&
          door.state !== 'broken' &&
          door.cells.some((cell) => region(cell) === via),
      )
    )
      return tile;
    const run = steps.slice(start);
    if (run.some((step, i) => i > 0 && !canStep(grid, run[i - 1]!, step))) return tile;
    if (
      view.creatures.some(
        (c) =>
          c.entityId !== actor.entityId &&
          footprintAt(c.position, footprintCells(c.size)).some((cell) =>
            run.some((step) => cellsEqual(step, cell)),
          ),
      )
    )
      return tile;
    return entry;
  }
  return tile;
}
