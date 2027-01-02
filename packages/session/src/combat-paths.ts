import {
  canStep,
  findPath,
  findPathToAny,
  regionIndexAt,
  visitReachableStops,
  type GridCell,
  type GridMap,
  type GridPathOptions,
  type PathResult,
} from '@btb/spatial';
import { distanceFeet } from './knowledge';

/** The cells a footprint of `size` covers from its top-left anchor. */
export function cellsAt(anchor: GridCell, size: number): GridCell[] {
  const cells: GridCell[] = [];
  for (let dr = 0; dr < size; dr += 1) {
    for (let dc = 0; dc < size; dc += 1) cells.push({ col: anchor.col + dc, row: anchor.row + dr });
  }
  return cells;
}

/** Within 5 feet with no wall between (a diagonal never cuts a wall's corner). */
export function adjacentOpen(
  map: GridMap,
  a: readonly GridCell[],
  b: readonly GridCell[],
): boolean {
  return a.some((p) => b.some((q) => canStep(map, p, q)));
}

/** Plan the whole retreat, even when only its first few steps fit this turn. */
export function retreatPath(
  map: GridMap,
  start: GridCell,
  region: number,
  options: GridPathOptions,
): PathResult | null {
  if (region < 0) return null;
  return firstCheapestPath(map, start, (cell) => regionIndexAt(map, cell) === region, options);
}

/** Only for ordinary 5 ft melee and Command Approach. Ranged attacks
 * and longer reaches have their own destination and tie rules. */
export function adjacentApproachPath(
  map: GridMap,
  start: GridCell,
  target: readonly GridCell[],
  options: GridPathOptions,
): PathResult | null {
  if (!target.length) return null;
  const size = options.footprint ?? 1;
  const cols = target.map((p) => p.col),
    rows = target.map((p) => p.row);
  const left = Math.min(...cols) - size,
    right = Math.max(...cols) + 1;
  const top = Math.min(...rows) - size,
    bottom = Math.max(...rows) + 1;
  // Only build a footprint within one step of the target. canStep checks
  // adjacency and wall corners for the same pair of occupied cells.
  return firstCheapestPath(
    map,
    start,
    (anchor) =>
      anchor.col >= left &&
      anchor.col <= right &&
      anchor.row >= top &&
      anchor.row <= bottom &&
      adjacentOpen(map, cellsAt(anchor, size), target),
    options,
  );
}

/** Command Flee maximizes separation within the budget. Cost only determines
 * reachability. Among equally distant stops keep the first in map order. */
export function commandFleePath(
  map: GridMap,
  start: GridCell,
  caster: readonly GridCell[],
  options: GridPathOptions & { readonly maxCostFeet: number },
): PathResult | null {
  if (!caster.length || options.maxCostFeet <= 0) return null;
  const distance = (c: GridCell) => distanceFeet(cellsAt(c, options.footprint ?? 1), caster);
  let greatest = distance(start);
  let best: GridCell | undefined;
  visitReachableStops(map, start, options, (cell) => {
    const feet = distance(cell);
    if (
      feet > greatest ||
      (feet === greatest &&
        best &&
        (cell.row < best.row || (cell.row === best.row && cell.col < best.col)))
    ) {
      greatest = feet;
      best = cell;
    }
  });
  // Match the original move to this exact anchor, including tied steps.
  return best ? findPath(map, start, best, options) : null;
}

function firstCheapestPath(
  map: GridMap,
  start: GridCell,
  accept: (cell: GridCell) => boolean,
  options: GridPathOptions,
): PathResult | null {
  const path = findPathToAny(
    map,
    start,
    accept,
    options,
    // Preserve the first legal destination in row-major order on a cost tie.
    (cell) => cell.row * map.width + (cell.col - map.minCol),
  );
  if (!path || path.cells.length < 2) return path;
  // Uniform-cost search can choose a different equal-cost route. Use the same
  // A* path as a move to this anchor so partial turns still end on the same tile.
  return findPath(map, start, path.cells.at(-1)!, options);
}
