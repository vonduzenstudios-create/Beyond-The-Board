import { METERS_PER_CELL as CELL } from '@btb/core';
import { metersToCell, separate, WALK_RADIUS, type WalkFixture } from '@btb/rendering';
import { canStep, isEdgeOpen, isFloor, type GridCell, type GridMap } from '@btb/spatial';

export interface WalkInput {
  readonly forward: number;
  readonly strafe: number;
  readonly run: boolean;
  readonly pacePercent?: 50 | 75 | 100;
}

const WALK_SPEED = 1.9;
const RUN_SPEED = 3.4;
const MAX_PITCH = 1.46;
const HALF = CELL / 2;
// Keep the centre just inside its legal square even at an exact grid boundary.
const SKIN = 0.0001;
const MAX_STEP = 0.035;
const sameCell = (a: GridCell, b: GridCell) => a.col === b.col && a.row === b.row;

/**
 * Include the ends of walls in neighbouring cells. A circular body can catch a
 * corner before its centre is level with either face. Rock and unseen floor
 * remain solid even when a measured fixture replaces their extra padding.
 */
function contacts(
  map: GridMap,
  here: GridCell,
  blocked: (cell: GridCell) => boolean,
  fixtures: readonly WalkFixture[],
  radius: number,
) {
  const result: WalkFixture[] = fixtures.map((f) => ({ ...f, radius: f.radius + radius }));
  for (let row = here.row - 1; row <= here.row + 1; row++) {
    for (let col = here.col - 1; col <= here.col + 1; col++) {
      const cell = { col, row };
      const x = (col + 0.5) * CELL,
        z = (row + 0.5) * CELL;
      if (!isFloor(map, cell)) {
        const measured = fixtures.find(
          (f) => Math.abs(x - f.x) <= f.halfX && Math.abs(z - f.z) <= f.halfZ,
        );
        if (measured) {
          // Round the approach to the aisle without padding it shut. The second
          // box keeps the centre out of the whole blocked cell even at its tips.
          // Steer onto the side cell a substep before reaching the grid corner.
          // This avoids requesting a forbidden diagonal across the blocked cell.
          const alongZ = measured.halfZ >= measured.halfX;
          const short = HALF - radius + 0.005;
          const long = HALF + MAX_STEP;
          result.push({ x, z, halfX: alongZ ? short : long, halfZ: alongZ ? long : short, radius });
        }
        result.push({ x, z, halfX: HALF, halfZ: HALF, radius: measured ? SKIN : radius });
        continue;
      }
      if (!sameCell(here, cell) && blocked(cell)) {
        result.push({ x, z, halfX: HALF, halfZ: HALF, radius: SKIN });
      }
      const east = { col: col + 1, row },
        south = { col, row: row + 1 };
      if (isFloor(map, east) && !isEdgeOpen(map, cell, east))
        result.push({ x: x + HALF, z, halfX: 0, halfZ: HALF, radius });
      if (isFloor(map, south) && !isEdgeOpen(map, cell, south))
        result.push({ x, z: z + HALF, halfX: HALF, halfZ: 0, radius });
    }
  }
  return result;
}

/** G moves to the next free square without predicting movement. Trace from the
 * real eye to each square centre using the same substeps, walls and body
 * radius as WASD. The grid preview already checked the intervening occupants. */
export function passageClear(
  map: GridMap,
  eye: { x: number; z: number },
  cells: readonly GridCell[],
  fixtures: readonly WalkFixture[] = [],
): boolean {
  let { x, z } = eye;
  for (const cell of cells) {
    const endX = (cell.col + 0.5) * CELL,
      endZ = (cell.row + 0.5) * CELL;
    const dx = endX - x,
      dz = endZ - z;
    const count = Math.ceil(Math.hypot(dx, dz) / MAX_STEP);
    const surfaces = contacts(map, metersToCell(x, z), () => false, fixtures, WALK_RADIUS);
    for (let i = 1; i <= count; i++) {
      const point = { x: x + (dx * i) / count, z: z + (dz * i) / count };
      if (surfaces.some((surface) => separate(point, surface, 0))) return false;
    }
    x = endX;
    z = endZ;
  }
  return true;
}

/** Local first-person prediction. The session still decides every cell change. */
export class Walker {
  x = 0;
  z = 0;
  /** Radians; 0 looks north (-z), positive turns left. */
  yaw = 0;
  pitch = 0;

  constructor(private readonly radius = WALK_RADIUS) {}

  placeAt(x: number, z: number): void {
    this.x = x;
    this.z = z;
  }

  look(dYaw: number, dPitch: number): void {
    this.yaw += dYaw;
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch + dPitch));
  }

  get cell(): GridCell {
    return metersToCell(this.x, this.z);
  }

  step(
    map: GridMap,
    input: WalkInput,
    dt: number,
    blocked: (cell: GridCell) => boolean = () => false,
    fixtures: readonly WalkFixture[] = [],
    allowPosition?: (x: number, z: number) => boolean,
  ): boolean {
    const length = Math.hypot(input.forward, input.strafe);
    if (!length || dt <= 0 || !Number.isFinite(dt)) return false;
    const pace = (input.pacePercent ?? 100) / 100;
    const distance = (input.run ? RUN_SPEED : WALK_SPEED) * pace * Math.min(dt, 0.1);
    // Short steps keep a frame hitch from tunnelling through a thin wall or stool.
    const count = Math.ceil(distance / MAX_STEP);
    const speed = distance / (count * Math.max(1, length));
    const sin = Math.sin(this.yaw),
      cos = Math.cos(this.yaw);
    const dx = (-sin * input.forward + cos * input.strafe) * speed;
    const dz = (-cos * input.forward - sin * input.strafe) * speed;
    const start = this.cell;
    const surfaces = contacts(map, start, blocked, fixtures, this.radius);
    const beforeX = this.x,
      beforeZ = this.z;
    for (let i = 0; i < count; i++) {
      const next = { x: this.x + dx, z: this.z + dz };
      // Resolve simultaneous contacts in a concave corner or narrow aisle.
      let clear = false;
      for (let pass = 0; pass < 6; pass++) {
        let touched = false;
        for (const surface of surfaces) if (separate(next, surface, 0)) touched = true;
        if (!touched) {
          clear = true;
          break;
        }
      }
      if (!clear) break;
      const dest = metersToCell(next.x, next.z);
      if (!sameCell(start, dest) && (!canStep(map, start, dest) || blocked(dest))) break;
      // Check the resolved point, so sliding along an obstacle never pays for the wall.
      if (allowPosition && !allowPosition(next.x, next.z)) break;
      this.placeAt(next.x, next.z);
    }
    return Math.hypot(this.x - beforeX, this.z - beforeZ) > 1e-9;
  }
}
