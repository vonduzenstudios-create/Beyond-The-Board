import type { CreatureView, PlayerView } from '@btb/protocol';
import { footprintCells } from '@btb/rules';
import {
  canStep,
  cellsEqual,
  footprintAt,
  regionIndexAt,
  type GridCell,
  type GridMap,
} from '@btb/spatial';

import { publishedStairRuns } from '../app/published-world';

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
