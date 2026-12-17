import { METERS_PER_CELL } from '@btb/core';
import { isEdgeOpen, isFloor, type GridCell, type GridMap } from '@btb/spatial';

/** Movement wanted this frame: forward and strafe in -1..1, and whether to hurry. */
export interface WalkInput {
  readonly forward: number;
  readonly strafe: number;
  readonly run: boolean;
}

const WALK_SPEED = 2.414;
const RUN_SPEED = 4.24;
const MAX_PITCH = 1.46;

function cellAt(x: number, z: number): GridCell {
  return { col: Math.floor(x / METERS_PER_CELL), row: Math.floor(z / METERS_PER_CELL) };
}

const sameCell = (a: GridCell, b: GridCell): boolean => a.col === b.col && a.row === b.row;

/**
 * A walker in a location's map frame (meters, x east, z south): where the first-person eye is,
 * which way it looks, and local collision against the walls and floor the player's map view
 * shows. Presentation only: the session decides where the character really stands (the walk
 * mode asks it with MoveCharacter whenever the walker enters a new cell).
 */
export class Walker {
  x = 0;
  z = 0;
  /** Radians; 0 looks north (-z), positive turns left. */
  yaw = 0;
  pitch = 0;

  constructor(private readonly radius = 0.3) {}

  placeAt(x: number, z: number): void {
    this.x = x;
    this.z = z;
  }

  look(dYaw: number, dPitch: number): void {
    this.yaw += dYaw;
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch + dPitch));
  }

  get cell(): GridCell {
    return cellAt(this.x, this.z);
  }

  /** Moves by the input for `dt` seconds, sliding along walls. Returns whether it moved. */
  step(
    map: GridMap,
    input: WalkInput,
    dt: number,
    blocked: (cell: GridCell) => boolean = () => false,
  ): boolean {
    const length = Math.hypot(input.forward, input.strafe);
    if (length === 0) return false;
    const speed = (input.run ? RUN_SPEED : WALK_SPEED) * dt;
    const forward = input.forward / Math.max(1, length);
    const strafe = input.strafe / Math.max(1, length);
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const dx = (-sin * forward + cos * strafe) * speed;
    const dz = (-cos * forward - sin * strafe) * speed;
    let moved = false;
    if (dx !== 0 && this.canStand(map, this.x + dx, this.z, blocked)) {
      this.x += dx;
      moved = true;
    }
    if (dz !== 0 && this.canStand(map, this.x, this.z + dz, blocked)) {
      this.z += dz;
      moved = true;
    }
    return moved;
  }

  /**
   * Whether the walker fits at (x, z): from its current cell to the new one through an open edge
   * onto floor that no one else stands on, with its body clear of walls on every side.
   */
  canStand(
    map: GridMap,
    x: number,
    z: number,
    blocked: (cell: GridCell) => boolean = () => false,
  ): boolean {
    const from = this.cell;
    const centre = cellAt(x, z);
    if (!this.reachable(map, from, centre)) return false;
    if (!sameCell(from, centre) && blocked(centre)) return false;
    const r = this.radius;
    for (const [ox, oz] of [
      [r, 0],
      [-r, 0],
      [0, r],
      [0, -r],
    ] as const) {
      if (!this.reachable(map, centre, cellAt(x + ox, z + oz))) return false;
    }
    return true;
  }

  private reachable(map: GridMap, from: GridCell, to: GridCell): boolean {
    if (!isFloor(map, to)) return false;
    if (sameCell(from, to)) return true;
    const dc = to.col - from.col;
    const dr = to.row - from.row;
    if (Math.abs(dc) + Math.abs(dr) === 1) return isEdgeOpen(map, from, to);
    if (Math.abs(dc) === 1 && Math.abs(dr) === 1) {
      // A corner: open both ways round it, so no wall corner is cut.
      const a = { col: from.col + dc, row: from.row };
      const b = { col: from.col, row: from.row + dr };
      return (
        isFloor(map, a) &&
        isFloor(map, b) &&
        isEdgeOpen(map, from, a) &&
        isEdgeOpen(map, a, to) &&
        isEdgeOpen(map, from, b) &&
        isEdgeOpen(map, b, to)
      );
    }
    return false;
  }
}
