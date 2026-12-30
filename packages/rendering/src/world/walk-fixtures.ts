import type { WorldPackScene } from '@btb/content';
import { METERS_PER_CELL } from '@btb/core';

/** Rounded rectangle in the board's map frame, in full-scale metres. */
export interface WalkFixture {
  readonly x: number;
  readonly z: number;
  readonly halfX: number;
  readonly halfZ: number;
  readonly radius: number;
}

export const WALK_RADIUS = 0.3;

export function mapFixtures(scene: WorldPackScene, known: ReadonlySet<string>): WalkFixture[] {
  return (scene.walkFixtures ?? [])
    .filter((f) => known.has(f.region) && scene.regions.includes(f.region))
    .map(({ center, halfSize, radius }) => ({
      x: center[0] + scene.offset[0],
      z: center[1] + scene.offset[1],
      halfX: halfSize[0],
      halfZ: halfSize[1],
      radius,
    }));
}

/** Push out along the contact normal, retaining motion tangent to the surface. */
export function separate(point: { x: number; z: number }, box: WalkFixture, radius: number) {
  const dx = point.x - box.x,
    dz = point.z - box.z;
  const x = dx - Math.max(-box.halfX, Math.min(dx, box.halfX));
  const z = dz - Math.max(-box.halfZ, Math.min(dz, box.halfZ));
  const distance = Math.hypot(x, z);
  const limit = radius + box.radius;
  if (distance >= limit - 1e-9) return false;
  if (distance > 0) {
    point.x += x * (limit / distance - 1);
    point.z += z * (limit / distance - 1);
  } else if (box.halfX - Math.abs(dx) < box.halfZ - Math.abs(dz)) {
    point.x = box.x + (dx < 0 ? -1 : 1) * (box.halfX + limit);
  } else {
    point.z = box.z + (dz < 0 ? -1 : 1) * (box.halfZ + limit);
  }
  return true;
}

/** Keep a snapped figure (or returning eye) on the clear part of its own legal cell. */
export function fitStandingPoint<T extends { x: number; z: number }>(
  point: T,
  boxes: readonly WalkFixture[] = [],
): T {
  if (!boxes.length) return point;
  const cell = METERS_PER_CELL;
  const x0 = Math.floor(point.x / cell) * cell,
    z0 = Math.floor(point.z / cell) * cell;
  // Evaluate all faces: the nearest end of a long table may be occupied by a stool.
  let best = Infinity;
  const fromX = point.x,
    fromZ = point.z;
  const tryPoint = (x: number, z: number) => {
    const distance = Math.hypot(x - fromX, z - fromZ);
    if (distance >= best || x <= x0 || x >= x0 + cell || z <= z0 || z >= z0 + cell) return;
    const candidate = { x, z };
    if (boxes.some((box) => separate(candidate, box, WALK_RADIUS))) return;
    best = distance;
    point.x = x;
    point.z = z;
  };
  // A free step may land exactly on an edge. The strict interior rule is
  // for replacement candidates only, never displace an already clear point.
  if (!boxes.some((box) => separate({ x: fromX, z: fromZ }, box, WALK_RADIUS))) return point;
  for (const box of boxes) {
    const pad = box.radius + WALK_RADIUS + 0.02;
    for (const sign of [-1, 1]) {
      tryPoint(box.x + sign * (box.halfX + pad), fromZ);
      tryPoint(fromX, box.z + sign * (box.halfZ + pad));
    }
  }
  // Prefer the straight aisle. At the end of a bin only a rounded corner
  // may be clear within the requested square.
  if (best === Infinity) {
    for (const box of boxes) {
      const diagonal = (box.radius + WALK_RADIUS + 0.02) * Math.SQRT1_2;
      for (const sx of [-1, 1])
        for (const sz of [-1, 1])
          tryPoint(box.x + sx * (box.halfX + diagonal), box.z + sz * (box.halfZ + diagonal));
    }
  }
  return point;
}
