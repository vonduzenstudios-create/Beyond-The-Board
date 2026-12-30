import { METERS_PER_UNIT, UNITS_PER_CELL, type Position } from '@btb/core';
import type { GridCell } from '@btb/spatial';
import type { Walker } from './walker';

/**
 * Round in the cell the collision solver actually reached. At a wall the eye
 * can stop less than half a unit short of the edge, including west of origin.
 */
export function walkPosition(
  eye: Pick<Walker, 'x' | 'z' | 'yaw'>,
  cell: GridCell,
  size: number,
  elevation: number,
): Position {
  const axis = (meters: number, index: number) => {
    const first = (index + (size - 1) / 2) * UNITS_PER_CELL;
    return Math.max(
      first,
      Math.min(first + UNITS_PER_CELL - 1, Math.round(meters / METERS_PER_UNIT)),
    );
  };
  const heading = Math.round((-eye.yaw * 180) / Math.PI);
  return {
    x: axis(eye.x, cell.col),
    y: elevation,
    z: axis(eye.z, cell.row),
    heading: ((heading % 360) + 360) % 360,
  };
}

export function samePosition(a: Position, b: Position): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z;
}
