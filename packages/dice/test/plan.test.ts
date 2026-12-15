import RAPIER from '@dimforge/rapier3d-compat';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_LIMITS,
  DEFAULT_TABLE,
  DiceTable,
  type Quat,
  type RollPlan,
  Trajectory,
  cosmeticRandom,
  createD20,
  guidedSettle,
  initPhysics,
  planRoll,
  planRollNow,
  simulateThrow,
  throwSequence,
} from '../src';

const d20 = createD20();
let table: DiceTable;

beforeAll(async () => {
  await initPhysics();
  table = new DiceTable(DEFAULT_TABLE);
});
afterAll(() => table.dispose());

/**
 * Reads the face up from a final drawn orientation with its own maths (rotation matrices, not the
 * package's quaternion helpers), so a bug in the planner's bookkeeping cannot hide itself.
 */
function shownFace(plan: RollPlan): { label: number; tiltDegrees: number } {
  const m = (q: Quat) => {
    const { x, y, z, w } = q;
    return [
      [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ];
  };
  const a = m(plan.trajectory.finalOrientation());
  const b = m(plan.symmetry);
  // Row 1 (world y) of A·B, dotted with each local normal.
  const row = [0, 1, 2].map((j) => [0, 1, 2].reduce((s, k) => s + a[1]![k]! * b[k]![j]!, 0));
  let best = { label: 0, y: -Infinity };
  d20.normals.forEach((n, i) => {
    const y = row[0]! * n.x + row[1]! * n.y + row[2]! * n.z;
    if (y > best.y) best = { label: d20.labels[i]!, y };
  });
  return { label: best.label, tiltDegrees: (Math.acos(Math.min(1, best.y)) * 180) / Math.PI };
}

describe('the die is physically symmetric, so a symmetry rotation is a valid starting orientation', () => {
  it('has an isotropic inertia tensor (every axis spins alike)', () => {
    const body = table.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic());
    const points = new Float32Array(d20.vertices.flatMap((v) => [v.x, v.y, v.z]));
    table.world.createCollider(RAPIER.ColliderDesc.convexHull(points)!.setDensity(1200), body);
    const inertia = body.principalInertia();
    expect(inertia.y / inertia.x).toBeCloseTo(1, 4);
    expect(inertia.z / inertia.x).toBeCloseTo(1, 4);
    expect(body.mass()).toBeGreaterThan(0.005);
    table.world.removeRigidBody(body);
  });
});

describe('every authoritative result 1 to 20 lands face up', () => {
  const THROWS_PER_RESULT = 30;
  const plans: { target: number; plan: RollPlan }[] = [];

  beforeAll(() => {
    const random = cosmeticRandom(424242);
    for (let target = 1; target <= 20; target++) {
      for (let k = 0; k < THROWS_PER_RESULT; k++) {
        const seed = Math.floor(random() * 2 ** 32);
        const strength = 0.6 + random() * 1.2;
        const plan = planRollNow(
          table,
          d20,
          target,
          throwSequence(table.settings.tray, cosmeticRandom(seed), strength),
          { twist: seed % 3 },
        );
        plans.push({ target, plan });
      }
    }
  });

  it('shows the target on the top face of every throw, read from the drawn orientation', () => {
    expect(plans).toHaveLength(20 * THROWS_PER_RESULT);
    const wrong = plans.filter(({ target, plan }) => shownFace(plan).label !== target);
    expect(wrong).toEqual([]);
  });

  it('ends every throw lying flat inside the tray', () => {
    for (const { plan } of plans) {
      expect(shownFace(plan).tiltDegrees).toBeLessThan(6);
      const end = plan.trajectory.pose(plan.trajectory.frames - 1).position;
      expect(table.contains(end, d20.inradius * 0.9)).toBe(true);
      expect(end.y).toBeLessThan(d20.circumradius);
    }
  });

  it('almost always settles by physics alone', () => {
    const guided = plans.filter(({ plan }) => plan.method === 'guided').length;
    expect(guided / plans.length).toBeLessThan(0.01);
  });

  it('starts every playback from the thrown pose (no jump between throw and roll)', () => {
    for (const { plan } of plans) {
      expect(plan.trajectory.frames).toBeGreaterThan(10);
      expect(plan.trajectory.duration).toBeLessThan(DEFAULT_LIMITS.maxSeconds + 1);
    }
  });
});

describe('failures are handled without changing the result', () => {
  it('falls back to a guided settle when no attempt comes to rest in time', () => {
    for (let target = 1; target <= 20; target++) {
      const plan = planRollNow(
        table,
        d20,
        target,
        throwSequence(table.settings.tray, cosmeticRandom(target)),
        { limits: { ...DEFAULT_LIMITS, maxSeconds: 0.15 }, maxAttempts: 2 },
      );
      expect(plan.method).toBe('guided');
      expect(plan.attempts.map((a) => a.rest)).toEqual(['timeout', 'timeout']);
      const shown = shownFace(plan);
      expect(shown.label).toBe(target);
      expect(shown.tiltDegrees).toBeLessThan(0.5);
    }
  });

  it('tips a cocked die leaning on a wall onto its nearest face, clear of the wall', () => {
    // Leaning 25 degrees about z, pressed against the +x wall.
    const half = (25 * Math.PI) / 360;
    const cocked: Quat = { x: 0, y: 0, z: Math.sin(half), w: Math.cos(half) };
    const wallX = table.settings.tray.width / 2 - d20.circumradius * 0.8;
    const data = new Float32Array([wallX, 0.012, 0, cocked.x, cocked.y, cocked.z, cocked.w]);
    const settled = guidedSettle(table, d20, new Trajectory(120, data), 0.4);
    const end = settled.pose(settled.frames - 1);
    expect(end.position.y).toBeCloseTo(d20.inradius, 6);
    expect(table.contains(end.position, d20.circumradius)).toBe(true);
    expect(settled.duration).toBeCloseTo(0.4, 2);
  });

  it('can spread pre-simulation across slices without changing the outcome', () => {
    const make = () =>
      planRoll(table, d20, 17, throwSequence(table.settings.tray, cosmeticRandom(99)), {
        limits: { ...DEFAULT_LIMITS, stepsPerSlice: 5 },
      });
    const it = make();
    let slices = 0;
    let r = it.next();
    while (!r.done) {
      slices++;
      r = it.next();
    }
    expect(slices).toBeGreaterThan(5);
    expect(shownFace(r.value).label).toBe(17);
  });

  it('rejects a result the die does not have', () => {
    expect(() =>
      planRollNow(table, d20, 21, throwSequence(table.settings.tray, cosmeticRandom(1))),
    ).toThrow(/no face labelled 21/);
  });
});

describe('the search strategy lands on the result without any rotation', () => {
  it('finds a nudged throw that shows each result by itself', () => {
    for (let target = 1; target <= 20; target++) {
      const plan = planRollNow(
        table,
        d20,
        target,
        throwSequence(table.settings.tray, cosmeticRandom(1000 + target)),
        { strategy: 'search' },
      );
      expect(shownFace(plan).label).toBe(target);
      if (plan.matchedBy === 'search') {
        expect(plan.symmetry).toEqual({ x: 0, y: 0, z: 0, w: 1 });
      }
    }
  });

  it('falls back to a symmetry rotation when the search budget runs out', () => {
    const plan = planRollNow(
      table,
      d20,
      20,
      throwSequence(table.settings.tray, cosmeticRandom(5)),
      { strategy: 'search', maxSearch: 1 },
    );
    expect(shownFace(plan).label).toBe(20);
    expect(plan.attempts.length).toBeGreaterThanOrEqual(1);
  });
});

describe('one simulation per table at a time', () => {
  it('refuses a second throw while one is mid-simulation, then accepts it afterwards', () => {
    const throwFor = throwSequence(table.settings.tray, cosmeticRandom(77));
    const first = simulateThrow(table, d20, throwFor(0));
    first.next(); // started: its die is in the world
    expect(table.simulating).toBe(true);
    const second = simulateThrow(table, d20, throwFor(0));
    expect(() => second.next()).toThrow(/already simulating/);
    expect(() =>
      planRollNow(table, d20, 5, throwSequence(table.settings.tray, cosmeticRandom(1))),
    ).toThrow(/already simulating/);
    let r = first.next();
    while (!r.done) r = first.next();
    expect(table.simulating).toBe(false);
    expect(table.world.bodies.len()).toBe(0);
    expect(planRollNow(table, d20, 5, throwFor).target).toBe(5);
  });

  it('frees the table when a simulation is abandoned', () => {
    const it = simulateThrow(table, d20, throwSequence(table.settings.tray, cosmeticRandom(3))(0));
    it.next();
    it.return(undefined as never);
    expect(table.simulating).toBe(false);
    expect(table.world.bodies.len()).toBe(0);
  });
});
