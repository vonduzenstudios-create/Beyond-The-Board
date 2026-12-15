import { UNITS_PER_CELL, type Position } from '@btb/core';

/** A five-foot grid cell in a location's map. Derived from positions; never stored as truth. */
export interface GridCell {
  readonly col: number;
  readonly row: number;
}

export type CellKey = `${number},${number}`;

export function cellKey(cell: GridCell): CellKey {
  return `${cell.col},${cell.row}`;
}

export function parseCellKey(key: string): GridCell {
  const [col, row] = key.split(',').map(Number);
  if (col === undefined || row === undefined || !Number.isInteger(col) || !Number.isInteger(row)) {
    throw new Error(`Invalid cell key "${key}"`);
  }
  return { col, row };
}

export function cellsEqual(a: GridCell, b: GridCell): boolean {
  return a.col === b.col && a.row === b.row;
}

/** Orthogonal then diagonal neighbour offsets, in a fixed order so pathfinding is deterministic. */
export const NEIGHBOR_OFFSETS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/**
 * The cells covered by a square footprint of `size` cells whose centre is `position`. The footprint
 * snaps to the nearest cell boundary, so a creature standing between squares (free exploration)
 * still has a well-defined tactical space.
 */
export function footprintAt(position: Position, size: number): GridCell[] {
  const half = (size * UNITS_PER_CELL) / 2;
  const col0 = Math.floor((position.x - half + UNITS_PER_CELL / 2) / UNITS_PER_CELL);
  const row0 = Math.floor((position.z - half + UNITS_PER_CELL / 2) / UNITS_PER_CELL);
  const cells: GridCell[] = [];
  for (let dr = 0; dr < size; dr += 1) {
    for (let dc = 0; dc < size; dc += 1) cells.push({ col: col0 + dc, row: row0 + dr });
  }
  return cells;
}

/** The anchor (minimum) cell of the footprint at `position`. */
export function anchorCellAt(position: Position, size: number): GridCell {
  const first = footprintAt(position, size)[0];
  if (!first) throw new Error('Footprint size must be at least 1');
  return first;
}

/** Centre position of a `size`-cell footprint whose minimum cell is `anchor`. */
export function positionForAnchor(anchor: GridCell, size: number, elevation = 0): Position {
  return {
    x: anchor.col * UNITS_PER_CELL + (size * UNITS_PER_CELL) / 2,
    y: elevation,
    z: anchor.row * UNITS_PER_CELL + (size * UNITS_PER_CELL) / 2,
  };
}
