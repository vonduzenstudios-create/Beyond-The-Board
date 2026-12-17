import RAPIER from '@dimforge/rapier3d-compat';
import { type Quat, type Vec3, length, quatNormalize, vec } from './math';
import { type DieShape, type UpFace, restingFace, resultFace } from './polyhedron';
import type { DiceTable } from './table';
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
  table.claim();
  try {
    return yield* runThrow(table, shape, params, limits);
  } finally {
    table.release();
  }
}

function* runThrow(
  table: DiceTable,
  shape: DieShape,
  params: ThrowParams,
  limits: SettleLimits,
): Generator<void, SimulationResult, void> {
  const { world, settings } = table;
  const { die } = settings;
  const q = quatNormalize(params.orientation);
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(params.position.x, params.position.y, params.position.z)
      .setRotation(q)
      .setLinvel(params.linearVelocity.x, params.linearVelocity.y, params.linearVelocity.z)
      .setAngvel(params.angularVelocity)
      .setLinearDamping(die.linearDamping)
      .setAngularDamping(die.angularDamping)
      .setCcdEnabled(true)
      .setCanSleep(false),
  );
  // Shrink the hull by the edge radius so the rounded collider keeps the die's outer size.
  const shrink = (shape.inradius - die.edgeRadius) / shape.inradius;
  const points = new Float32Array(
    shape.vertices.flatMap((v) => [v.x * shrink, v.y * shrink, v.z * shrink]),
  );
  const hull =
    die.edgeRadius > 0
      ? RAPIER.ColliderDesc.roundConvexHull(points, die.edgeRadius)
      : RAPIER.ColliderDesc.convexHull(points);
  if (!hull) throw new Error(`could not build a convex hull for ${shape.name}`);
  world.createCollider(
    hull.setDensity(die.density).setFriction(die.friction).setRestitution(die.restitution),
    body,
  );

  const recorder = new TrajectoryRecorder(settings.hz);
  const maxSteps = Math.ceil(limits.maxSeconds * settings.hz);
  const holdSteps = Math.ceil(limits.holdSeconds * settings.hz);
  let still = 0;
  let steps = 0;
  let rest: RestKind = 'timeout';
  try {
    recorder.push(body.translation(), body.rotation());
    while (steps < maxSteps) {
      world.step();
      steps++;
      const p = body.translation();
      recorder.push(p, body.rotation());
      if (!table.contains(p, -shape.circumradius)) {
        rest = 'out-of-bounds';
        break;
      }
      const v = body.linvel();
      const w = body.angvel();
      still =
        length(vec(v.x, v.y, v.z)) < limits.linearSpeed &&
        length(vec(w.x, w.y, w.z)) < limits.angularSpeed
          ? still + 1
          : 0;
      if (still >= holdSteps) {
        rest =
          restingFace(shape, body.rotation()).alignment >= limits.flatAlignment ? 'flat' : 'cocked';
        break;
      }
      if (steps % limits.stepsPerSlice === 0) yield;
    }
    const trajectory = recorder.finish();
    return { rest, trajectory, up: resultFace(shape, trajectory.finalOrientation()), steps };
  } finally {
    world.removeRigidBody(body);
  }
}
