import { METERS_PER_CELL as CELL } from '@btb/core';
import { FLOOR_LIMIT } from './surfaces';
import type { PlayerView } from '@btb/protocol';
import type { WalkFixture } from '@btb/rendering';
import { footprintCells } from '@btb/rules';
import {
  canStep,
  cellKey,
  footprintAt,
  gridMapFromView,
  isFloor,
  regionIndexAt,
  type GridCell,
} from '@btb/spatial';

/** The scale belongs to the dice, independent of the personal tabletop zoom. */
export const MINIATURE_SCALE = 60;

export interface ThrowEye {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

export interface ThrowFloor {
  /** In metres in the projected map frame. */
  readonly x: number;
  readonly z: number;
  readonly side: number;
}

/** Cache the prompt only. The actual throw always checks the floor afresh.
 * The projected view and mounted fixture array are replaced on update.
 * Drop references once the player leaves the prompt or the map. */
export class FloorThrowPreview {
  private last:
    | {
        view: PlayerView;
        fixtures: readonly WalkFixture[];
        world: unknown;
        eye: ThrowEye;
        count: number;
        clear: number;
      }
    | undefined;

  previewClearance(
    count: number,
    walk: { readonly throwEye: ThrowEye | undefined },
    view: PlayerView | null | undefined,
    fixtures: readonly WalkFixture[],
    world: unknown,
  ): number {
    const eye = count > 0 && count <= FLOOR_LIMIT && view && walk.throwEye;
    if (!eye || !view) {
      this.last = undefined;
      return 0;
    }
    const last = this.last;
    if (
      last &&
      last.count === count &&
      last.view === view &&
      last.fixtures === fixtures &&
      last.world === world &&
      last.eye.id === eye.id &&
      last.eye.x === eye.x &&
      last.eye.z === eye.z &&
      last.eye.yaw === eye.yaw
    )
      return last.clear;
    const clear = throwFloor(view, eye, fixtures, count) ? count : 0;
    this.last = { count, view, fixtures, world, eye, clear };
    return clear;
  }
}

const tile = (x: number, z: number) => ({ col: Math.floor(x / CELL), row: Math.floor(z / CELL) });

/**
 * Inscribe a contained throwing area in known, contiguous floor ahead.
 * Only the player's projection and the currently mounted walk fixtures take
 * part. No scene traversal, hidden colliders, reveals or fallback search in
 * another room. Critical for a connected client receiving a filtered pack.
 */
export function throwFloor(
  view: PlayerView,
  eye: ThrowEye,
  fixtures: readonly WalkFixture[],
  count: number,
): ThrowFloor | undefined {
  if (count < 1 || count > FLOOR_LIMIT || !view.you.characterIds.includes(eye.id)) return;
  const map = gridMapFromView(view.location.map);
  const origin = tile(eye.x, eye.z);
  if (!isFloor(map, origin)) return;
  const room = regionIndexAt(map, origin);
  if (view.location.stairs?.some((s) => s.via === map.regions[room]?.id)) return;
  const occupied = new Set(
    [
      ...view.creatures.flatMap((c) => footprintAt(c.position, footprintCells(c.size))),
      ...view.objects
        .filter((o) => !o.carriedBy && !(o.kind === 'door' && ['broken', 'open'].includes(o.state)))
        .flatMap((o) => o.cells),
    ].map(cellKey),
  );
  const clear = (cell: GridCell) =>
    isFloor(map, cell) && regionIndexAt(map, cell) === room && !occupied.has(cellKey(cell));
  const wallsClear = (col: number, row: number, n: number) => {
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const cell = { col: col + i, row: row + j };
        if (
          !clear(cell) ||
          (i > 0 && !canStep(map, { ...cell, col: cell.col - 1 }, cell)) ||
          (j > 0 && !canStep(map, { ...cell, row: cell.row - 1 }, cell))
        )
          return false;
      }
    return true;
  };
  const lineClear = (x: number, z: number) => {
    const dx = x - eye.x,
      dz = z - eye.z;
    const samples = Math.ceil(Math.hypot(dx, dz) / (CELL / 8));
    let prev = origin;
    for (let i = 1; i <= samples; i++) {
      const px = eye.x + (dx * i) / samples,
        pz = eye.z + (dz * i) / samples;
      if (
        fixtures.some(
          (f) =>
            Math.abs(px - f.x) <= f.halfX + f.radius && Math.abs(pz - f.z) <= f.halfZ + f.radius,
        )
      )
        return false;
      const next = tile(px, pz);
      if (prev.col === next.col && prev.row === next.row) continue;
      if (!clear(next) || !canStep(map, prev, next)) return false;
      prev = next;
    }
    return true;
  };
  let best: ThrowFloor | undefined;
  let score = Infinity;
  const minimum = count === 1 ? 2 : count === 4 ? 4 : 3;
  for (let n = minimum; n <= 4; n++) {
    const half = (n * CELL) / 2;
    for (let col = origin.col - 6; col <= origin.col + 5; col++)
      for (let row = origin.row - 6; row <= origin.row + 5; row++) {
        const x = col * CELL + half,
          z = row * CELL + half;
        const dx = x - eye.x,
          dz = z - eye.z,
          distance = Math.hypot(dx, dz);
        const ahead = -dx * Math.sin(eye.yaw) - dz * Math.cos(eye.yaw);
        if (distance > 8 || ahead < distance * 0.5 || distance < half + 1.4) continue;
        const cost = distance - ahead + Math.abs(distance - half - 2.8) * 0.5 - n * 0.16;
        if (cost >= score || !wallsClear(col, row, n)) continue;
        if (
          fixtures.some(
            (f) =>
              Math.abs(x - f.x) < half + f.halfX + f.radius &&
              Math.abs(z - f.z) < half + f.halfZ + f.radius,
          )
        )
          continue;
        if (
          !lineClear(x, z) ||
          ![-1, 1].every((i) =>
            [-1, 1].every((j) => lineClear(x + i * (half - 0.1), z + j * (half - 0.1))),
          )
        )
          continue;
        score = cost;
        best = { x, z, side: 2 * (half - 0.1) };
      }
  }
  return best;
}
