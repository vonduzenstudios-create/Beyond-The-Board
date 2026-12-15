import { METERS_PER_CELL, METERS_PER_UNIT, type Position } from '@btb/core';
import type { GridCell } from '@btb/spatial';
import { Vector3 } from 'three';

/**
 * Conversions from authoritative fixed-point positions to full-scale meters in a location's local
 * frame. The tabletop is the same frame scaled down by the board transform; first person will use
 * it unscaled. See docs/ARCHITECTURE.md "Coordinates and scale".
 */
export function positionToMeters(position: Position, target = new Vector3()): Vector3 {
  return target.set(
    position.x * METERS_PER_UNIT,
    position.y * METERS_PER_UNIT,
    position.z * METERS_PER_UNIT,
  );
}

export function cellCenterMeters(cell: GridCell, target = new Vector3()): Vector3 {
  return target.set((cell.col + 0.5) * METERS_PER_CELL, 0, (cell.row + 0.5) * METERS_PER_CELL);
}

export function metersToCell(x: number, z: number): GridCell {
  return { col: Math.floor(x / METERS_PER_CELL), row: Math.floor(z / METERS_PER_CELL) };
}
