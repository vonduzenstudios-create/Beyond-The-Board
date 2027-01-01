import {
  findPath,
  findPathToAny,
  regionIndexAt,
  type GridCell,
  type GridMap,
  type GridPathOptions,
  type PathResult,
} from '@btb/spatial';

/** Plan the whole retreat, even when only its first few steps fit this turn. */
export function retreatPath(
  map: GridMap,
  start: GridCell,
  region: number,
  options: GridPathOptions,
): PathResult | null {
  if (region < 0) return null;
  const exit = findPathToAny(
    map,
    start,
    (cell) => regionIndexAt(map, cell) === region,
    options,
    // Preserve the first legal destination in row-major order on a cost tie.
    (cell) => cell.row * map.width + (cell.col - map.minCol),
  );
  if (!exit || exit.cells.length < 2) return exit;
  // Uniform-cost search can choose a different equal-cost route. Use the same
  // A* path as a move to this anchor so partial turns still end on the same tile.
  return findPath(map, start, exit.cells.at(-1)!, options);
}
