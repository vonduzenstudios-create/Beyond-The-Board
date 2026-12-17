import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_LIMITS,
  DEFAULT_TABLE,
  IDENTITY,
  DiceTable,
  type DieShape,
  type GroupRollPlan,
  type Quat,
  cosmeticRandom,
  createD10,
  createDie,
  groupThrowSequence,
  initPhysics,
  length,
  planGroupRollNow,
  readPercentile,
  splitPercentile,
  sub,
  vec,
} from '../src';

let table: DiceTable;
beforeAll(async () => {
  await initPhysics();
  table = new DiceTable(DEFAULT_TABLE);
});
afterAll(() => table.dispose());

/** The value a die shows at the end of a group plan, read with independent matrix maths. */
function shown(shape: DieShape, body: Quat, g: Quat): { value: number; tiltDegrees: number } {
  const m = (q: Quat) => {
    const { x, y, z, w } = q;
    return [
      [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ];
  };
  const a = m(body);
  const b = m(g);
  const row = [0, 1, 2].map((j) => [0, 1, 2].reduce((s, k) => s + a[1]![k]! * b[k]![j]!, 0));
  const heights = shape.normals.map((n) => row[0]! * n.x + row[1]! * n.y + row[2]! * n.z);
  const up = heights.indexOf(Math.max(...heights));
  const down = heights.indexOf(Math.min(...heights));
  const tilt = (Math.acos(Math.min(1, -heights[down]!)) * 180) / Math.PI;
  if (shape.reading === 'top') return { value: shape.labels[up]!, tiltDegrees: tilt };
  const point = shape.vertices
    .map((v) => row[0]! * v.x + row[1]! * v.y + row[2]! * v.z)
    .reduce((best, h, i, all) => (h > all[best]! ? i : best), 0);
  return { value: Number(shape.vertexGlyphs![point]), tiltDegrees: tilt };
}

function values(plan: GroupRollPlan): number[] {
  return plan.dice.map((d) => {
    const s = shown(d.shape, d.trajectory.finalOrientation(), d.symmetry);
    expect(s.tiltDegrees).toBeLessThan(6);
    return s.value;
  });
}

/** The dice never pass through each other: centres stay at least two inradii apart, every step. */
function expectNoOverlap(plan: GroupRollPlan): void {
  const [a, b] = plan.dice;
  if (!a || !b) return;
  // Every frame of the longer one: playback holds a finished die at its last pose.
  const frames = Math.max(a.trajectory.frames, b.trajectory.frames);
  let closest = Infinity;
  for (let f = 0; f < frames; f++) {
    const d = length(sub(a.trajectory.pose(f).position, b.trajectory.pose(f).position));
    closest = Math.min(closest, d);
  }
  expect(closest).toBeGreaterThan((a.shape.inradius + b.shape.inradius) * 0.95);
}

describe('two d20s thrown together (advantage and disadvantage)', () => {
  const d20 = createDie('d20');

  it('shows both requested results, ties included, and the dice never overlap', () => {
    const random = cosmeticRandom(4242);
    const pairs: [number, number][] = [];
    for (let v = 1; v <= 20; v++) pairs.push([v, v]); // every tie
    for (let k = 0; k < 80; k++)
      pairs.push([1 + Math.floor(random() * 20), 1 + Math.floor(random() * 20)]);
    let guided = 0;
    for (const [a, b] of pairs) {
      const seed = Math.floor(random() * 2 ** 32);
      const shapes = [d20, d20];
      const plan = planGroupRollNow(
        table,
        [
          { shape: d20, target: a },
          { shape: d20, target: b },
        ],
        groupThrowSequence(table.settings.tray, shapes, cosmeticRandom(seed), 0.6 + random()),
        { twist: seed % 3 },
      );
      expect(values(plan)).toEqual([a, b]);
      expectNoOverlap(plan);
      for (const d of plan.dice) {
        const end = d.trajectory.pose(d.trajectory.frames - 1).position;
        expect(table.contains(end, d.shape.inradius * 0.9)).toBe(true);
      }
      if (plan.method === 'guided') guided++;
    }
    expect(guided / pairs.length).toBeLessThan(0.05);
  });

  it('starts the dice apart and both from their thrown poses', () => {
    const shapes = [d20, d20];
    const throwFor = groupThrowSequence(table.settings.tray, shapes, cosmeticRandom(9));
    const [p, q] = throwFor(0);
    expect(length(sub(p!.position, q!.position))).toBeGreaterThan(2 * d20.circumradius);
    const plan = planGroupRollNow(
      table,
      shapes.map((shape) => ({ shape, target: 20 })),
      throwFor,
    );
    plan.dice.forEach((d, i) => {
      const thrown = throwFor(plan.attempts.length - 1)[i]!;
      expect(length(sub(d.trajectory.pose(0).position, thrown.position))).toBeLessThan(1e-6);
    });
  });

  it('rejects a mismatched number of throws', () => {
    expect(() => planGroupRollNow(table, [{ shape: d20, target: 1 }], () => [])).toThrow(
      /1 dice but 0 throws/,
    );
  });
});

describe('the percentile pair thrown together', () => {
  const tens = createDie('d%');
  const units = createD10({ zero: 0 });

  it('reads every result from 1 to 100, with 00 and 0 as 100', () => {
    const random = cosmeticRandom(100);
    for (let result = 1; result <= 100; result++) {
      const { tens: t, units: u } = splitPercentile(result);
      const plan = planGroupRollNow(
        table,
        [
          { shape: tens, target: t },
          { shape: units, target: u },
        ],
        groupThrowSequence(
          table.settings.tray,
          [tens, units],
          cosmeticRandom(Math.floor(random() * 2 ** 32)),
        ),
      );
      const [shownTens, shownUnits] = values(plan);
      expect(readPercentile(shownTens!, shownUnits!)).toBe(result);
      expectNoOverlap(plan);
    }
  });
});

describe('mixed dice', () => {
  it('lands a d4 and a d6 thrown together', () => {
    const d4 = createDie('d4');
    const d6 = createDie('d6');
    for (let a = 1; a <= 4; a++)
      for (let b = 1; b <= 6; b++) {
        const plan = planGroupRollNow(
          table,
          [
            { shape: d4, target: a },
            { shape: d6, target: b },
          ],
          groupThrowSequence(table.settings.tray, [d4, d6], cosmeticRandom(a * 10 + b)),
        );
        expect(values(plan)).toEqual([a, b]);
        expectNoOverlap(plan);
      }
  });
});

describe('the guided settle for several dice (forced timeouts)', () => {
  const d20 = createDie('d20');
  const short = { ...DEFAULT_LIMITS, maxSeconds: 0.05 };

  /** Both dice end flat on the felt at their true height, apart, and showing their results. */
  function expectSettledApart(plan: GroupRollPlan, targets: readonly number[]): void {
    expect(plan.dice.map((d) => d.method)).toEqual(plan.dice.map(() => 'guided'));
    const ends = plan.dice.map((d) => d.trajectory.pose(d.trajectory.frames - 1).position);
    plan.dice.forEach((d, i) => {
      const s = shown(d.shape, d.trajectory.finalOrientation(), d.symmetry);
      expect(s.value).toBe(targets[i]);
      expect(s.tiltDegrees).toBeLessThan(0.5);
      expect(ends[i]!.y).toBeCloseTo(d.shape.inradius, 4);
      expect(table.contains(ends[i]!, d.shape.inradius * 0.9)).toBe(true);
    });
    const [a, b] = plan.dice;
    const apart = Math.hypot(ends[0]!.x - ends[1]!.x, ends[0]!.z - ends[1]!.z);
    expect(apart).toBeGreaterThanOrEqual(a!.shape.circumradius + b!.shape.circumradius);
    expectNoOverlap(plan);
  }

  it('separates two dice stopped one above the other at the same spot', () => {
    for (const [a, b] of [
      [17, 4],
      [12, 12],
      [1, 20],
    ] as const) {
      const still = {
        orientation: IDENTITY,
        linearVelocity: vec(0, 0, 0),
        angularVelocity: vec(0, 0, 0),
      };
      const plan = planGroupRollNow(
        table,
        [
          { shape: d20, target: a },
          { shape: d20, target: b },
        ],
        () => [
          { ...still, position: vec(0.01, 0.03, -0.02) },
          { ...still, position: vec(0.01, 0.08, -0.02) },
        ],
        { limits: short, maxAttempts: 1 },
      );
      expectSettledApart(plan, [a, b]);
    }
  });

  it('keeps thrown dice apart when every attempt times out', () => {
    const random = cosmeticRandom(77);
    const cases: [DieShape, DieShape, number, number][] = [];
    for (let k = 0; k < 30; k++)
      cases.push([d20, d20, 1 + Math.floor(random() * 20), 1 + Math.floor(random() * 20)]);
    for (let r = 1; r <= 100; r += 9) {
      const { tens, units } = splitPercentile(r);
      cases.push([createDie('d%'), createD10({ zero: 0 }), tens, units]);
    }
    for (const [p, q, a, b] of cases) {
      const plan = planGroupRollNow(
        table,
        [
          { shape: p, target: a },
          { shape: q, target: b },
        ],
        groupThrowSequence(
          table.settings.tray,
          [p, q],
          cosmeticRandom(Math.floor(random() * 2 ** 32)),
        ),
        { limits: { ...DEFAULT_LIMITS, maxSeconds: 0.15 }, maxAttempts: 2 },
      );
      expectSettledApart(plan, [a, b]);
    }
  });
});
