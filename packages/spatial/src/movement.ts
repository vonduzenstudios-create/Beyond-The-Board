import { UNITS_PER_CELL, UNITS_PER_FOOT, type Position } from '@btb/core';
import { GRID_STEP_COST_FEET, DIFFICULT_TERRAIN_MULTIPLIER } from '@btb/rules';
import { anchorCellAt, cellKey, NEIGHBOR_OFFSETS, type CellKey, type GridCell } from './cells';
import { isEdgeOpen, isFloor, type GridMap } from './grid-map';

/**
 * Whether a single-cell footprint can step from `from` to an adjacent `to` (SRD 5.2.1 grid
 * movement: diagonals allowed but never across the corner of a wall).
 */
export function canStep(map: GridMap, from: GridCell, to: GridCell): boolean {
  const dc = to.col - from.col;
  const dr = to.row - from.row;
  if (Math.max(Math.abs(dc), Math.abs(dr)) !== 1) return false;
  if (!isFloor(map, from) || !isFloor(map, to)) return false;
  if (dc === 0 || dr === 0) return isEdgeOpen(map, from, to);
  const sideA: GridCell = { col: from.col + dc, row: from.row };
  const sideB: GridCell = { col: from.col, row: from.row + dr };
  // A wall touching the shared corner blocks the diagonal, as does a rock cell on either side.
  return (
    isFloor(map, sideA) &&
    isFloor(map, sideB) &&
    isEdgeOpen(map, from, sideA) &&
    isEdgeOpen(map, from, sideB) &&
    isEdgeOpen(map, sideA, to) &&
    isEdgeOpen(map, sideB, to)
  );
}

export interface PathOptions {
  /** Footprint side length in cells (1 for Small and Medium creatures). */
  readonly footprint?: number;
  /** Cells the mover cannot pass through (for example, hostile creatures' spaces). */
  readonly impassable?: ReadonlySet<CellKey>;
  /** Cells the mover may pass through but not stop in (for example, allies' spaces). */
  readonly noStopping?: ReadonlySet<CellKey>;
  /** Give up beyond this cost. Exploration moves have no limit; encounters pass remaining speed. */
  readonly maxCostFeet?: number;
}

export interface GridPathOptions extends PathOptions {
  /** Only voluntary combat movement spends Speed. Includes crawling and dragging. */
  readonly combatCostFactor?: number;
}

/** SRD 5.2.1 pp. 14, 179, 181. Difficult ground adds one base step, even
 * when crawling. For large footprints we check the destination once. */
export function combatStepCost(map: GridMap, cell: GridCell, size = 1, factor = 1): number {
  const terrain = map.difficultTerrain;
  const slow =
    terrain &&
    (size === 1
      ? terrain.has(cellKey(cell))
      : footprintCells(cell, size).some((c) => terrain.has(cellKey(c))));
  return GRID_STEP_COST_FEET * (factor + (slow ? DIFFICULT_TERRAIN_MULTIPLIER - 1 : 0));
}

export function combatPathCost(
  map: GridMap,
  cells: readonly GridCell[],
  size = 1,
  factor = 1,
): number {
  if (!map.difficultTerrain) return cells.length * GRID_STEP_COST_FEET * factor;
  return cells.reduce((cost, cell) => cost + combatStepCost(map, cell, size, factor), 0);
}

export interface PathResult {
  /** Anchor cells visited after the start, ending at the destination. */
  readonly cells: readonly GridCell[];
  readonly costFeet: number;
}

function footprintCells(anchor: GridCell, size: number): GridCell[] {
  const cells: GridCell[] = [];
  for (let dr = 0; dr < size; dr += 1) {
    for (let dc = 0; dc < size; dc += 1) cells.push({ col: anchor.col + dc, row: anchor.row + dr });
  }
  return cells;
}

/** Check known floor and walls for every cell. Occupants are handled separately. */
export function canFootprintStep(
  map: GridMap,
  from: GridCell,
  to: GridCell,
  size: number,
): boolean {
  const dc = to.col - from.col;
  const dr = to.row - from.row;
  return footprintCells(from, size).every((cell) =>
    canStep(map, cell, { col: cell.col + dc, row: cell.row + dr }),
  );
}

/** Travel a short horizontal segment on the known grid, in exact boundary order.
 * A shared corner is one diagonal crossing, subject to the same walls as a board click.
 * Compare integer products so a position right on an edge resolves as anchorCellAt does.
 */
export function traceStep(
  map: GridMap,
  from: Position,
  to: Position,
  options: PathOptions = {},
): PathResult | null {
  const dx = to.x - from.x,
    dz = to.z - from.z;
  const length = Math.hypot(dx, dz);
  if (
    from.y !== to.y ||
    !length ||
    length > UNITS_PER_CELL * 1.5 ||
    (options.maxCostFeet !== undefined && length > options.maxCostFeet * UNITS_PER_FOOT)
  )
    return null;
  const size = options.footprint ?? 1;
  let here = anchorCellAt(from, size);
  const goal = anchorCellAt(to, size);
  const clear = (cell: GridCell, stopping: boolean) =>
    footprintCells(cell, size).every(
      (c) =>
        isFloor(map, c) &&
        !options.impassable?.has(cellKey(c)) &&
        !(stopping && options.noStopping?.has(cellKey(c))),
    );
  if (!clear(here, false) || !clear(goal, true)) return null;
  const cells: GridCell[] = [];
  const offset = ((size - 1) * UNITS_PER_CELL) / 2;
  const crossing = (index: number, origin: number, delta: number) =>
    Math.abs((index + (delta > 0 ? 1 : 0)) * UNITS_PER_CELL + offset - origin);
  while (here.col !== goal.col || here.row !== goal.row) {
    const x = here.col === goal.col ? Infinity : crossing(here.col, from.x, dx) * Math.abs(dz);
    const z = here.row === goal.row ? Infinity : crossing(here.row, from.z, dz) * Math.abs(dx);
    const next = {
      col: here.col + (x <= z ? Math.sign(dx) : 0),
      row: here.row + (z <= x ? Math.sign(dz) : 0),
    };
    if (!canFootprintStep(map, here, next, size) || !clear(next, false)) return null;
    cells.push(next);
    here = next;
  }
  return { cells, costFeet: length / UNITS_PER_FOOT };
}

class MinHeap<T> {
  private readonly items: { priority: number; order: number; value: T }[] = [];
  private counter = 0;

  get size(): number {
    return this.items.length;
  }

  push(value: T, priority: number): void {
    this.items.push({ priority, order: this.counter++, value });
    let index = this.items.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (!this.less(index, parent)) break;
      this.swap(index, parent);
      index = parent;
    }
  }

  pop(): T | undefined {
    const top = this.items[0];
    const last = this.items.pop();
    if (!top || !last) return undefined;
    if (this.items.length > 0) {
      this.items[0] = last;
      let index = 0;
      for (;;) {
        const left = index * 2 + 1;
        const right = left + 1;
        let smallest = index;
        if (left < this.items.length && this.less(left, smallest)) smallest = left;
        if (right < this.items.length && this.less(right, smallest)) smallest = right;
        if (smallest === index) break;
        this.swap(index, smallest);
        index = smallest;
      }
    }
    return top.value;
  }

  private less(a: number, b: number): boolean {
    const x = this.items[a];
    const y = this.items[b];
    if (!x || !y) return false;
    return x.priority !== y.priority ? x.priority < y.priority : x.order < y.order;
  }

  private swap(a: number, b: number): void {
    const x = this.items[a];
    const y = this.items[b];
    if (!x || !y) return;
    this.items[a] = y;
    this.items[b] = x;
  }
}

/**
 * Shortest grid path (A*) for a footprint anchored at `start` to `goal`. Deterministic for equal
 * inputs, so a client preview and the authoritative validation agree.
 */
export function findPath(
  map: GridMap,
  start: GridCell,
  goal: GridCell,
  options: GridPathOptions = {},
): PathResult | null {
  return searchPath(map, start, goal, options);
}

/** Cheapest legal stopping point matching a predicate. One uniform-cost search
 * instead of a separate path search for every square in a weapon's range. */
export function findPathToAny(
  map: GridMap,
  start: GridCell,
  accept: (candidate: GridCell) => boolean,
  options: GridPathOptions = {},
  /** Secondary preference for equally cheap legal destinations. Zero is
   * best. Stable search order resolves equal ranks. */
  rank?: (candidate: GridCell, costFeet: number) => number,
): PathResult | null {
  return searchPath(map, start, accept, options, rank);
}

type StopVisitor = (anchor: GridCell, costFeet: number) => void;

/** Visit legal stops within a movement budget, including the start if legal.
 * A passable square where the mover cannot stop still connects the route. */
export function visitReachableStops(
  map: GridMap,
  start: GridCell,
  options: GridPathOptions & { readonly maxCostFeet: number },
  visit: StopVisitor,
): void {
  searchPath(map, start, { visit }, options);
}

function searchPath(
  map: GridMap,
  start: GridCell,
  goal: GridCell | ((candidate: GridCell) => boolean) | { visit: StopVisitor },
  options: GridPathOptions,
  rank?: (candidate: GridCell, costFeet: number) => number,
): PathResult | null {
  const size = options.footprint ?? 1;
  const impassable = options.impassable ?? new Set<CellKey>();
  const noStopping = options.noStopping ?? new Set<CellKey>();
  const maxCost = options.maxCostFeet ?? Number.POSITIVE_INFINITY;
  const factor = options.combatCostFactor;
  if (factor !== undefined && (!Number.isInteger(factor) || factor < 1)) return null;

  const footprintClear = (anchor: GridCell, stopping: boolean): boolean =>
    footprintCells(anchor, size).every((cell) => {
      const key = cellKey(cell);
      return isFloor(map, cell) && !impassable.has(key) && !(stopping && noStopping.has(key));
    });

  const destination = typeof goal !== 'function' && 'col' in goal ? goal : undefined;
  const visit = typeof goal !== 'function' && !('col' in goal) ? goal.visit : undefined;
  if (destination && !footprintClear(destination, true)) return null;
  const startKey = cellKey(start);
  const goalKey = destination && cellKey(destination);
  const heuristic = (cell: GridCell): number =>
    !destination
      ? 0
      : Math.max(Math.abs(cell.col - destination.col), Math.abs(cell.row - destination.row)) *
        GRID_STEP_COST_FEET *
        (factor ?? 1);

  const cost = new Map<CellKey, number>([[startKey, 0]]);
  const cameFrom = new Map<CellKey, GridCell>();
  const open = new MinHeap<GridCell>();
  open.push(start, heuristic(start));
  let best: { cell: GridCell; costFeet: number; rank: number } | undefined;

  while (open.size > 0) {
    const current = open.pop();
    if (!current) break;
    const currentKey = cellKey(current);
    const currentCost = cost.get(currentKey) ?? 0;
    // Only the uniform-cost search can rank destinations. Every edge
    // costs at least five feet, more than the diagonal tie bias.
    if (best && currentCost > best.costFeet) break;
    if (visit) {
      if (footprintClear(current, true)) visit(current, currentCost);
    } else if (
      typeof goal === 'function'
        ? footprintClear(current, true) && goal(current)
        : currentKey === goalKey
    ) {
      const score = rank?.(current, currentCost) ?? 0;
      if (!best || score < best.rank) best = { cell: current, costFeet: currentCost, rank: score };
      if (score === 0) break;
    }
    if (best) continue;
    for (const [dc, dr] of NEIGHBOR_OFFSETS) {
      const next: GridCell = { col: current.col + dc, row: current.row + dr };
      const nextKey = cellKey(next);
      const nextCost =
        currentCost +
        (factor === undefined ? GRID_STEP_COST_FEET : combatStepCost(map, next, size, factor));
      if (nextCost > maxCost) continue;
      if (nextCost >= (cost.get(nextKey) ?? Number.POSITIVE_INFINITY)) continue;
      if (!canFootprintStep(map, current, next, size)) continue;
      if (!footprintClear(next, false)) continue;
      cost.set(nextKey, nextCost);
      if (!visit) cameFrom.set(nextKey, current);
      // A tiny bias toward orthogonal steps keeps equal-cost paths looking natural.
      const bias = dc !== 0 && dr !== 0 ? 0.001 : 0;
      open.push(next, nextCost + heuristic(next) + bias);
    }
  }
  if (!best) return null;
  const cells: GridCell[] = [];
  let cursor: GridCell | undefined = best.cell;
  while (cursor && cellKey(cursor) !== startKey) {
    cells.push(cursor);
    cursor = cameFrom.get(cellKey(cursor));
  }
  cells.reverse();
  return { cells, costFeet: best.costFeet };
}
