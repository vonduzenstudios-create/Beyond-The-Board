import { type Quat, quatFromUnitVectors, quatMultiply, rotate, slerp, lerp, vec } from './math';
import {
  type DieShape,
  faceWithLabel,
  restingFace,
  resultFace,
  symmetryTaking,
  visualOrientation,
} from './polyhedron';
import {
  DEFAULT_LIMITS,
  type RestKind,
  type SettleLimits,
  type SimulationResult,
  type ThrowParams,
  simulateThrow,
  simulateThrows,
} from './simulate';
import type { DiceTable } from './table';
import type { Pose, Trajectory } from './trajectory';

/**
 * Plans how a die lands on an authoritative result that was decided elsewhere (the session's RNG
 * or a player's manual entry). Physics only chooses the path; it never chooses the number.
 *
 * 1. Simulate the throw from its starting pose to rest, recording every step.
 * 2. Read which face of the body gives the result: the one on top (the one it rests on for a d4).
 * 3. Choose the rotational symmetry `g` of the die that carries the target face onto that face, and
 *    draw the die at `body · g` throughout. The die is symmetric under `g` (same collider, same
 *    isotropic inertia), so this is the same physical throw started in a different, equally valid
 *    orientation: no face is ever relabelled, and the numbers on the die never change.
 * 4. If the throw ends cocked, still moving or outside the tray, try again with the next throw
 *    variation (nothing has been shown yet). After `maxAttempts`, take the last attempt and append
 *    a short guided settle onto the nearest face.
 *
 * The `search` strategy skips step 3 when it can: it simulates slightly nudged variations of the
 * throw until one lands on the target by itself (see `PlanOptions.strategy`).
 */

export interface PlanOptions {
  readonly limits?: SettleLimits;
  /** Physics attempts before the guided settle fallback. */
  readonly maxAttempts?: number;
  /** Duration of the guided settle. */
  readonly guidedSeconds?: number;
  /** Which of the three symmetries about the landed face to use (cosmetic). */
  readonly twist?: number;
  /**
   * `symmetry` (default): one simulation, then the symmetry rotation. The die must not be seen
   * before its first recorded pose: a visible or held die must never change orientation at release.
   * `search` (experimental): simulate throw variations (attempt 0 is the throw itself, later ones
   * are nudged by a few percent) until one lands on the target by itself, with no rotation. Costs
   * about 20 simulations on average; after `maxSearch` attempts it falls back to `symmetry`. Not a
   * solution for a held die yet: the nudges alter the release pose and the fallback rotates. That
   * decision belongs to phase 5 (ADR 0025).
   */
  readonly strategy?: 'symmetry' | 'search';
  readonly maxSearch?: number;
}

export interface AttemptRecord {
  readonly rest: RestKind;
  readonly steps: number;
}

export interface RollPlan {
  readonly target: number;
  /** Body poses to play back. Draw the die at `visualOrientation(pose.orientation, symmetry)`. */
  readonly trajectory: Trajectory;
  readonly symmetry: Quat;
  /** `physics` when a throw came to rest flat on its own; `guided` when the fallback was used. */
  readonly method: 'physics' | 'guided';
  /** `search` when a throw variation landed on the target by itself (`symmetry` is identity). */
  readonly matchedBy: 'symmetry' | 'search';
  readonly attempts: readonly AttemptRecord[];
  /** Physics steps simulated across all attempts. */
  readonly totalSteps: number;
}

/**
 * Plans a roll. A generator so the work can be spread across frames: drive it with `next()` under a
 * time budget, or use `planRollNow`.
 */
export function* planRoll(
  table: DiceTable,
  shape: DieShape,
  target: number,
  throwFor: (attempt: number) => ThrowParams,
  options: PlanOptions = {},
): Generator<void, RollPlan, void> {
  const targetFace = faceWithLabel(shape, target);
  const limits = options.limits ?? DEFAULT_LIMITS;
  const maxAttempts = Math.max(1, options.maxAttempts ?? 4);
  const attempts: AttemptRecord[] = [];
  let totalSteps = 0;
  let result: SimulationResult | undefined;

  if (options.strategy === 'search') {
    let firstFlat: SimulationResult | undefined;
    const maxSearch = Math.max(1, options.maxSearch ?? 200);
    for (let attempt = 0; attempt < maxSearch; attempt++) {
      const r = yield* simulateThrow(table, shape, throwFor(attempt), limits);
      attempts.push({ rest: r.rest, steps: r.steps });
      totalSteps += r.steps;
      if (r.rest !== 'flat') continue;
      if (r.up.label === target) {
        const identity = { x: 0, y: 0, z: 0, w: 1 };
        return checked(shape, {
          target,
          trajectory: r.trajectory,
          symmetry: identity,
          method: 'physics',
          matchedBy: 'search',
          attempts,
          totalSteps,
        });
      }
      firstFlat ??= r;
    }
    result = firstFlat ?? result;
  }

  if (!result) {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      result = yield* simulateThrow(table, shape, throwFor(attempt), limits);
      attempts.push({ rest: result.rest, steps: result.steps });
      totalSteps += result.steps;
      if (result.rest === 'flat') break;
    }
  }
  if (!result) throw new Error('no attempt was simulated');

  let trajectory = result.trajectory;
  let method: RollPlan['method'] = 'physics';
  if (result.rest !== 'flat') {
    trajectory = guidedSettle(table, shape, trajectory, options.guidedSeconds ?? 0.4);
    method = 'guided';
  }
  const landed = resultFace(shape, trajectory.finalOrientation()).face;
  const symmetry = symmetryTaking(shape, targetFace, landed, options.twist ?? 0);
  return checked(shape, {
    target,
    trajectory,
    symmetry,
    method,
    matchedBy: 'symmetry',
    attempts,
    totalSteps,
  });
}

/** Refuses a plan whose drawn die would not show the target. */
function checked(shape: DieShape, plan: RollPlan): RollPlan {
  const shown = resultFace(
    shape,
    visualOrientation(plan.trajectory.finalOrientation(), plan.symmetry),
  );
  if (shown.label !== plan.target) {
    throw new Error(`dice plan would show ${shown.label}, not ${plan.target}`);
  }
  return plan;
}

/** Runs `planRoll` to completion synchronously. */
export function planRollNow(...args: Parameters<typeof planRoll>): RollPlan {
  const it = planRoll(...args);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/**
 * Fallback when physics did not produce a clean rest: from the last recorded pose, tip the die onto
 * the face nearest the felt and slide it clear of the walls, with an eased blend. The face that ends down is
 * whichever was already most nearly down, so the motion is small.
 */
const DOWN = vec(0, -1, 0);

export function guidedSettle(
  table: DiceTable,
  shape: DieShape,
  trajectory: Trajectory,
  seconds: number,
): Trajectory {
  const start = trajectory.pose(trajectory.frames - 1);
  const bottom = restingFace(shape, start.orientation);
  const align = quatFromUnitVectors(rotate(start.orientation, shape.normals[bottom.face]!), DOWN);
  const flat = quatMultiply(align, start.orientation);
  const { width, depth } = table.settings.tray;
  const margin = shape.circumradius * 1.05;
  const clamp = (v: number, half: number) => Math.max(-half + margin, Math.min(half - margin, v));
  const end = vec(
    clamp(start.position.x, width / 2),
    shape.inradius,
    clamp(start.position.z, depth / 2),
  );
  const frames = Math.max(1, Math.round(seconds * trajectory.hz));
  const poses: Pose[] = [];
  for (let k = 1; k <= frames; k++) {
    const t = k / frames;
    const e = t * t * (3 - 2 * t);
    poses.push({
      position: lerp(start.position, end, e),
      orientation: slerp(start.orientation, flat, e),
    });
  }
  return trajectory.extend(poses);
}

// --- Several dice at once (D3 part B) ---------------------------------------------------------

/**
 * The guided settle for several dice that ran out of attempts together. Each guided die in turn
 * (the highest first, the others holding still meanwhile) rises straight up until it clears every
 * other die, turns flat on the way, moves across to a free spot on the felt and comes straight
 * down. The free spot is the one nearest where it was that keeps its circumscribed sphere clear of
 * every other die's, both where the others end and, for guided dice still waiting their turn,
 * where they wait (so their own rise is clear). Two dice can therefore never pass through or end
 * inside each other, however they were left (even one on top of the other). Dice that settled by
 * themselves keep their trajectory; all of them are drawn on one clock, each holding its last pose.
 */
export function guidedSettleGroup(
  table: DiceTable,
  shapes: readonly DieShape[],
  trajectories: readonly Trajectory[],
  guided: readonly boolean[],
  seconds: number,
): Trajectory[] {
  const out = [...trajectories];
  const order = shapes
    .map((_, i) => i)
    .filter((i) => guided[i])
    .sort((a, b) => last(out[b]!).position.y - last(out[a]!).position.y);
  if (order.length === 0) return out;
  const { width, depth } = table.settings.tray;
  const gap = 0.001;
  const clock = () => Math.max(...out.map((t) => t.frames));
  const step = Math.max(3, Math.round((seconds / 3) * out[0]!.hz));
  for (const i of order) {
    const shape = shapes[i]!;
    const start = last(out[i]!);
    // Every other die where it stands now (all of them are still at this point in the clock).
    const others = out
      .map((t, j) => ({ j, pose: last(t), r: shapes[j]!.circumradius }))
      .filter((o) => o.j !== i);
    const top = Math.max(
      start.position.y,
      ...others.map((o) => o.pose.position.y + o.r + shape.circumradius + gap),
    );
    const margin = shape.circumradius * 1.05;
    const inside = (x: number, z: number) =>
      Math.abs(x) <= width / 2 - margin && Math.abs(z) <= depth / 2 - margin;
    const free = (x: number, z: number) =>
      inside(x, z) &&
      others.every(
        (o) =>
          Math.hypot(x - o.pose.position.x, z - o.pose.position.z) >=
          o.r + shape.circumradius + gap,
      );
    const clampX = Math.max(-width / 2 + margin, Math.min(width / 2 - margin, start.position.x));
    const clampZ = Math.max(-depth / 2 + margin, Math.min(depth / 2 - margin, start.position.z));
    let spot: { x: number; z: number } | undefined = free(clampX, clampZ)
      ? { x: clampX, z: clampZ }
      : undefined;
    for (let ring = 1; !spot && ring <= 200; ring++) {
      const radius = ring * shape.circumradius * 0.25;
      for (let k = 0; k < 24 && !spot; k++) {
        const a = (2 * Math.PI * k) / 24;
        const x = clampX + radius * Math.cos(a);
        const z = clampZ + radius * Math.sin(a);
        if (free(x, z)) spot = { x, z };
      }
    }
    if (!spot) throw new Error('no free spot on the tray for the guided settle');
    const bottom = restingFace(shape, start.orientation);
    const align = quatFromUnitVectors(rotate(start.orientation, shape.normals[bottom.face]!), DOWN);
    const flat = quatMultiply(align, start.orientation);
    const high = vec(start.position.x, top, start.position.z);
    const over = vec(spot.x, top, spot.z);
    const end = vec(spot.x, shape.inradius, spot.z);
    const ease = (t: number) => t * t * (3 - 2 * t);
    const poses: Pose[] = [];
    // Hold until every die before it has finished, so only one die moves at a time.
    for (let f = out[i]!.frames; f < clock(); f++) poses.push(start);
    for (let k = 1; k <= step; k++) {
      const e = ease(k / step);
      poses.push({
        position: lerp(start.position, high, e),
        orientation: slerp(start.orientation, flat, e),
      });
    }
    for (let k = 1; k <= step; k++)
      poses.push({ position: lerp(high, over, ease(k / step)), orientation: flat });
    for (let k = 1; k <= step; k++)
      poses.push({ position: lerp(over, end, ease(k / step)), orientation: flat });
    out[i] = out[i]!.extend(poses);
  }
  return out;
}

function last(t: Trajectory): Pose {
  return t.pose(t.frames - 1);
}

/** One die of a group roll and the result it must show, decided before the throw. */
export interface DieRequest {
  readonly shape: DieShape;
  readonly target: number;
}

export interface GroupDiePlan {
  readonly shape: DieShape;
  readonly target: number;
  /** Body poses to play back. Draw at `visualOrientation(pose.orientation, symmetry)`. */
  readonly trajectory: Trajectory;
  readonly symmetry: Quat;
  /** `guided` when this die needed the guided settle. */
  readonly method: 'physics' | 'guided';
}

export interface GroupAttemptRecord {
  readonly rests: readonly RestKind[];
  readonly steps: number;
}

export interface GroupRollPlan {
  readonly dice: readonly GroupDiePlan[];
  /** `guided` if any die used the guided settle. */
  readonly method: 'physics' | 'guided';
  readonly attempts: readonly GroupAttemptRecord[];
  readonly totalSteps: number;
}

export interface GroupPlanOptions {
  readonly limits?: SettleLimits;
  readonly maxAttempts?: number;
  readonly guidedSeconds?: number;
  readonly twist?: number;
}

/**
 * Plans several dice thrown together (advantage, disadvantage, a percentile pair). They are
 * simulated in one world so they knock into each other; then each die independently gets the
 * symmetry rotation that carries its own target onto the face it landed on. A die's symmetry maps
 * its own volume onto itself, so the collisions between the dice are the same with or without
 * the rotations: each die is drawn exactly where its collider was at every step. Every result is
 * decided before the throw; the throw decides only the paths. If any die ends cocked or still
 * moving, the whole group is thrown again with nudged throws (nothing has been shown yet); after
 * `maxAttempts` each unsettled die gets the guided settle.
 */
export function* planGroupRoll(
  table: DiceTable,
  requests: readonly DieRequest[],
  throwFor: (attempt: number) => readonly ThrowParams[],
  options: GroupPlanOptions = {},
): Generator<void, GroupRollPlan, void> {
  if (requests.length === 0) throw new Error('a group roll needs at least one die');
  const targetFaces = requests.map((r) => faceWithLabel(r.shape, r.target));
  const limits = options.limits ?? DEFAULT_LIMITS;
  const maxAttempts = Math.max(1, options.maxAttempts ?? 4);
  const attempts: GroupAttemptRecord[] = [];
  let totalSteps = 0;
  let results: SimulationResult[] | undefined;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const params = throwFor(attempt);
    if (params.length !== requests.length) {
      throw new Error(`${requests.length} dice but ${params.length} throws`);
    }
    results = yield* simulateThrows(
      table,
      requests.map((r, i) => ({ shape: r.shape, params: params[i]! })),
      limits,
    );
    attempts.push({ rests: results.map((r) => r.rest), steps: results[0]!.steps });
    totalSteps += results[0]!.steps;
    if (results.every((r) => r.rest === 'flat')) break;
  }
  if (!results) throw new Error('no attempt was simulated');
  const settled = guidedSettleGroup(
    table,
    requests.map((r) => r.shape),
    results.map((r) => r.trajectory),
    results.map((r) => r.rest !== 'flat'),
    options.guidedSeconds ?? 0.4,
  );
  const dice = requests.map((request, i): GroupDiePlan => {
    const trajectory = settled[i]!;
    const method: GroupDiePlan['method'] = results[i]!.rest === 'flat' ? 'physics' : 'guided';
    const landed = resultFace(request.shape, trajectory.finalOrientation()).face;
    const symmetry = symmetryTaking(
      request.shape,
      targetFaces[i]!,
      landed,
      (options.twist ?? 0) + i,
    );
    const plan = { shape: request.shape, target: request.target, trajectory, symmetry, method };
    const shown = resultFace(
      request.shape,
      visualOrientation(trajectory.finalOrientation(), symmetry),
    );
    if (shown.label !== request.target) {
      throw new Error(`dice plan would show ${shown.label}, not ${request.target}`);
    }
    return plan;
  });
  return {
    dice,
    method: dice.some((d) => d.method === 'guided') ? 'guided' : 'physics',
    attempts,
    totalSteps,
  };
}

/** Runs `planGroupRoll` to completion synchronously. */
export function planGroupRollNow(...args: Parameters<typeof planGroupRoll>): GroupRollPlan {
  const it = planGroupRoll(...args);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}
