import RAPIER from '@dimforge/rapier3d-compat';
import { type Quat, type Vec3, length, quatNormalize, vec } from './math';
import { type DieShape, type UpFace, restingFace, resultFace } from './polyhedron';
import { type DiceTable, WORLD_SCALE } from './table';
import { type Trajectory, TrajectoryRecorder } from './trajectory';

/** Everything needed to reproduce a throw. Throw strength is cosmetic: it never changes a result. */
export interface ThrowParams {
  readonly position: Vec3;
  readonly orientation: Quat;
  readonly linearVelocity: Vec3;
  readonly angularVelocity: Vec3;
}

export interface SettleLimits {
  /** Give up after this much simulated time. */
  readonly maxSeconds: number;
  /** Speeds below which the die counts as still. */
  readonly linearSpeed: number;
  readonly angularSpeed: number;
  /** How long it must stay still. */
  readonly holdSeconds: number;
  /** Minimum cosine between the resting face normal and down for a flat rest (0.996 ≈ 5°). */
  readonly flatAlignment: number;
  /** Physics steps between yields, so a caller can spread the work over frames. */
  readonly stepsPerSlice: number;
}

export const DEFAULT_LIMITS: SettleLimits = {
  maxSeconds: 8,
  linearSpeed: 0.01,
  angularSpeed: 0.15,
  holdSeconds: 0.2,
  flatAlignment: 0.996,
  stepsPerSlice: 12,
};

/**
 * How a simulated throw ended:
 * - `flat`: still, inside the tray, one face flat on the felt (the normal case);
 * - `cocked`: still but leaning, for example against a wall;
 * - `timeout`: still moving at `maxSeconds`;
 * - `out-of-bounds`: left the tray interior (should be impossible with containment).
 */
export type RestKind = 'flat' | 'cocked' | 'timeout' | 'out-of-bounds';

export interface SimulationResult {
  readonly rest: RestKind;
  readonly trajectory: Trajectory;
  /** The face giving the result at the end (top face, or resting face for a d4), in the body's own numbering. */
  readonly up: UpFace;
  readonly steps: number;
}

/**
 * Simulates one throw to rest and records the die's pose at every step. A generator: it yields
 * every `stepsPerSlice` steps so the caller decides how much to do per frame (or runs it in a
 * worker). Only one throw may simulate in a table at a time; a second one is refused until the
 * first finishes (or is closed with `return()`), which also removes its die from the world.
 */
export function* simulateThrow(
  table: DiceTable,
  shape: DieShape,
  params: ThrowParams,
  limits: SettleLimits = DEFAULT_LIMITS,
): Generator<void, SimulationResult, void> {
  const [one] = yield* simulateThrows(table, [{ shape, params }], limits);
  return one!;
}

/** One die of a simultaneous throw. */
export interface DieThrow {
  readonly shape: DieShape;
  readonly params: ThrowParams;
}

/**
 * Simulates several dice thrown together in one world, so they knock into each other, and records
 * every die's pose at every step. The throw ends when every die has been still for `holdSeconds`,
 * one leaves the tray, or `maxSeconds` pass. Each die's `rest` says how that die ended: `flat`
 * only if it is lying flat once all are still. Same claiming rules as `simulateThrow`.
 */
export function* simulateThrows(
  table: DiceTable,
  dice: readonly DieThrow[],
  limits: SettleLimits = DEFAULT_LIMITS,
): Generator<void, SimulationResult[], void> {
  if (dice.length === 0) throw new Error('no dice to throw');
  table.claim();
  try {
    return yield* runThrows(table, dice, limits);
  } finally {
    table.release();
  }
}

function* runThrows(
  table: DiceTable,
  dice: readonly DieThrow[],
  limits: SettleLimits,
): Generator<void, SimulationResult[], void> {
  const { world, settings } = table;
  const { die } = settings;
  // Into the world's scaled units (see WORLD_SCALE) and back: positions, speeds and sizes.
  const k = WORLD_SCALE;
  const metres = (p: { x: number; y: number; z: number }) => vec(p.x / k, p.y / k, p.z / k);
  const bodies: RAPIER.RigidBody[] = [];
  try {
    for (const { shape, params } of dice) {
      const q = quatNormalize(params.orientation);
      const p = params.position;
      const v = params.linearVelocity;
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(p.x * k, p.y * k, p.z * k)
          .setRotation(q)
          .setLinvel(v.x * k, v.y * k, v.z * k)
          .setAngvel(params.angularVelocity)
          .setLinearDamping(die.linearDamping)
          .setAngularDamping(die.angularDamping)
          .setCcdEnabled(true)
          .setCanSleep(false),
      );
      bodies.push(body);
      // Shrink the hull by the edge radius and the contact skin so the rounded collider, as
      // contacts see it, keeps the die's outer size.
      const shrink = (shape.inradius - die.edgeRadius - die.contactSkin) / shape.inradius;
      const points = new Float32Array(
        shape.vertices.flatMap((u) => [u.x * shrink * k, u.y * shrink * k, u.z * shrink * k]),
      );
      const hull =
        die.edgeRadius > 0
          ? RAPIER.ColliderDesc.roundConvexHull(points, die.edgeRadius * k)
          : RAPIER.ColliderDesc.convexHull(points);
      if (!hull) throw new Error(`could not build a convex hull for ${shape.name}`);
      world.createCollider(
        hull
          .setDensity(die.density)
          .setFriction(die.friction)
          .setRestitution(die.restitution)
          .setContactSkin(die.contactSkin * k),
        body,
      );
    }

    const recorders = bodies.map((body) => {
      const r = new TrajectoryRecorder(settings.hz);
      r.push(metres(body.translation()), body.rotation());
      return r;
    });
    const maxSteps = Math.ceil(limits.maxSeconds * settings.hz);
    const holdSteps = Math.ceil(limits.holdSeconds * settings.hz);
    let still = 0;
    let steps = 0;
    let outcome: 'timeout' | 'out-of-bounds' | 'still' = 'timeout';
    const left = new Set<number>();
    while (steps < maxSteps) {
      world.step();
      steps++;
      let allStill = true;
      bodies.forEach((body, i) => {
        const p = metres(body.translation());
        recorders[i]!.push(p, body.rotation());
        if (!table.contains(p, -dice[i]!.shape.circumradius)) left.add(i);
        const v = metres(body.linvel());
        const w = body.angvel();
        if (length(v) >= limits.linearSpeed || length(vec(w.x, w.y, w.z)) >= limits.angularSpeed)
          allStill = false;
      });
      if (left.size > 0) {
        outcome = 'out-of-bounds';
        break;
      }
      still = allStill ? still + 1 : 0;
      if (still >= holdSteps) {
        outcome = 'still';
        break;
      }
      if (steps % limits.stepsPerSlice === 0) yield;
    }
    return bodies.map((body, i) => {
      const { shape } = dice[i]!;
      const trajectory = recorders[i]!.finish();
      const rest: RestKind =
        outcome === 'still'
          ? restingFace(shape, body.rotation()).alignment >= limits.flatAlignment
            ? 'flat'
            : 'cocked'
          : outcome === 'out-of-bounds'
            ? left.has(i)
              ? 'out-of-bounds'
              : 'timeout'
            : 'timeout';
      return { rest, trajectory, up: resultFace(shape, trajectory.finalOrientation()), steps };
    });
  } finally {
    for (const body of bodies) world.removeRigidBody(body);
  }
}
