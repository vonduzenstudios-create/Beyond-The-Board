import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_LIMITS,
  DEFAULT_TABLE,
  DIE_KINDS,
  DiceTable,
  type DieShape,
  type Quat,
  type RollPlan,
  cosmeticRandom,
  createD10,
  createDie,
  cross,
  dieValues,
  dot,
  initPhysics,
  length,
  planRollNow,
  quatFromUnitVectors,
  randomQuat,
  readPercentile,
  resultFace,
  rotate,
  splitPercentile,
  sub,
  symmetryTaking,
  throwSequence,
  vec,
  visualOrientation,
} from '../src';

/** Faces, vertices, rotations, values and the sum of opposite faces of each standard die. */
const EXPECTED = {
  d4: { faces: 4, vertices: 4, rotations: 12, values: [1, 2, 3, 4], opposite: undefined },
  d6: { faces: 6, vertices: 8, rotations: 24, values: [1, 2, 3, 4, 5, 6], opposite: 7 },
  d8: { faces: 8, vertices: 6, rotations: 24, values: [1, 2, 3, 4, 5, 6, 7, 8], opposite: 9 },
  d10: { faces: 10, vertices: 12, rotations: 10, values: range(1, 10, 1), opposite: undefined },
  d12: { faces: 12, vertices: 20, rotations: 60, values: range(1, 12, 1), opposite: 13 },
  d20: { faces: 20, vertices: 12, rotations: 60, values: range(1, 20, 1), opposite: 21 },
  'd%': { faces: 10, vertices: 12, rotations: 10, values: range(0, 90, 10), opposite: undefined },
} as const;

function range(from: number, to: number, step: number): number[] {
  const out: number[] = [];
  for (let v = from; v <= to; v += step) out.push(v);
  return out;
}

const opposite = (shape: DieShape, face: number) =>
  shape.normals.findIndex((m) => dot(m, shape.normals[face]!) < -1 + 1e-9);

describe.each(DIE_KINDS)('%s geometry and numbering', (kind) => {
  const shape = createDie(kind);
  const expected = EXPECTED[kind];

  it('is a closed convex solid with flat faces, all the same distance from the centre', () => {
    expect(shape.faces).toHaveLength(expected.faces);
    expect(shape.vertices).toHaveLength(expected.vertices);
    shape.faces.forEach((face, i) => {
      const n = shape.normals[i]!;
      expect(length(n)).toBeCloseTo(1, 12);
      // Every corner lies in the face plane, at the inradius: flat, and face-transitive.
      for (const v of face) expect(dot(n, shape.vertices[v]!)).toBeCloseTo(shape.inradius, 12);
      // Counter-clockwise seen from outside: each turn agrees with the outward normal.
      face.forEach((v, k) => {
        const a = shape.vertices[v]!;
        const b = shape.vertices[face[(k + 1) % face.length]!]!;
        const c = shape.vertices[face[(k + 2) % face.length]!]!;
        expect(dot(cross(sub(b, a), sub(c, b)), n)).toBeGreaterThan(0);
      });
      // Convex: no vertex lies outside any face plane.
      for (const v of shape.vertices) expect(dot(n, v)).toBeLessThanOrEqual(shape.inradius + 1e-12);
    });
    // Every vertex belongs to at least three faces and every edge to exactly two.
    const edges = new Map<string, number>();
    for (const face of shape.faces)
      face.forEach((v, k) => {
        const w = face[(k + 1) % face.length]!;
        const key = v < w ? `${v}-${w}` : `${w}-${v}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      });
    for (const count of edges.values()) expect(count).toBe(2);
    expect(shape.vertices.length - edges.size + shape.faces.length).toBe(2); // Euler
  });

  it('is a plausible tabletop size (14 to 28 mm corner to corner)', () => {
    expect(shape.circumradius * 2).toBeGreaterThan(0.014);
    expect(shape.circumradius * 2).toBeLessThan(0.028);
  });

  it('carries each value exactly once', () => {
    expect(dieValues(shape)).toEqual(expected.values);
    expect(shape.glyphs).toHaveLength(expected.faces);
  });

  if (expected.opposite !== undefined) {
    const sum = expected.opposite;
    it(`puts opposite faces summing to ${sum}`, () => {
      shape.faces.forEach((_, i) => {
        expect(shape.labels[i]! + shape.labels[opposite(shape, i)]!).toBe(sum);
      });
    });
  }

  it(`has the ${expected.rotations} rotations of its shape, each mapping the die onto itself`, () => {
    expect(shape.symmetries).toHaveLength(expected.rotations);
    for (const g of shape.symmetries) {
      for (const v of shape.vertices) {
        const w = rotate(g, v);
        const nearest = Math.min(...shape.vertices.map((u) => length(sub(u, w))));
        expect(nearest).toBeLessThan(1e-12);
      }
    }
  });

  it('can carry any face onto any other face, so any result is reachable from any landing', () => {
    for (let from = 0; from < shape.faces.length; from++)
      for (let to = 0; to < shape.faces.length; to++) {
        const g = symmetryTaking(shape, from, to, from + to);
        expect(dot(rotate(g, shape.normals[from]!), shape.normals[to]!)).toBeCloseTo(1, 12);
      }
  });

  it('shows each value when drawn at body · g, from any landing', () => {
    const body = randomQuat(cosmeticRandom(11));
    const landed = resultFace(shape, body).face;
    for (const value of expected.values) {
      const g = symmetryTaking(shape, shape.labels.indexOf(value), landed);
      expect(resultFace(shape, visualOrientation(body, g)).label).toBe(value);
    }
  });
});

describe('reading a d4', () => {
  const d4 = createDie('d4');

  it('is read at its top point: the number there is the value of the face it rests on', () => {
    expect(d4.reading).toBe('bottom');
    for (let face = 0; face < 4; face++) {
      // Resting on `face`.
      const q = quatFromUnitVectors(d4.normals[face]!, vec(0, -1, 0));
      const top = d4.vertices.reduce(
        (best, v, i) => (rotate(q, v).y > rotate(q, d4.vertices[best]!).y ? i : best),
        0,
      );
      expect(d4.faces[face]).not.toContain(top);
      expect(resultFace(d4, q).label).toBe(d4.labels[face]);
      expect(d4.vertexGlyphs![top]).toBe(String(d4.labels[face]));
    }
  });

  it('shows the result upright on all three visible faces, near the top point', () => {
    for (let face = 0; face < 4; face++) {
      const q = quatFromUnitVectors(d4.normals[face]!, vec(0, -1, 0));
      const visible = d4.faces.flatMap((f, i) => (i === face ? [] : [f]));
      expect(visible).toHaveLength(3);
      const result = String(d4.labels[face]);
      for (const f of visible) {
        const top = f.reduce((best, v) =>
          rotate(q, d4.vertices[v]!).y > rotate(q, d4.vertices[best]!).y ? v : best,
        );
        expect(d4.vertexGlyphs![top]).toBe(result);
      }
    }
  });

  it('prints every number 1 to 4 at exactly one point and three times in all', () => {
    expect([...d4.vertexGlyphs!].sort()).toEqual(['1', '2', '3', '4']);
  });
});

describe('the d10 and the percentile pair', () => {
  const d10 = createDie('d10');
  const tens = createDie('d%');
  const units = createD10({ zero: 0 });

  it('prints 0 to 9 with opposite faces summing to 9; the 0 counts as 10 on its own', () => {
    expect([...d10.glyphs].sort()).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
    d10.faces.forEach((_, i) => {
      expect(Number(d10.glyphs[i]) + Number(d10.glyphs[opposite(d10, i)])).toBe(9);
    });
    expect(d10.labels[d10.glyphs.indexOf('0')]).toBe(10);
  });

  it('puts each kite upright toward its point', () => {
    d10.faces.forEach((face) => {
      const apex = d10.vertices[face[0]!]!;
      expect(Math.abs(apex.y)).toBeCloseTo(d10.circumradius, 12);
    });
  });

  it('prints 00 to 90 on the tens die and 0 to 9 on the units die', () => {
    expect([...tens.glyphs].sort()).toEqual([
      '00',
      '10',
      '20',
      '30',
      '40',
      '50',
      '60',
      '70',
      '80',
      '90',
    ]);
    tens.faces.forEach((_, i) => expect(tens.labels[i]).toBe(Number(tens.glyphs[i])));
    expect(dieValues(units)).toEqual(range(0, 9, 1));
    // Same physical die as the d10: only what its 0 counts as differs.
    expect(units.glyphs).toEqual(d10.glyphs);
    expect(units.vertices).toEqual(d10.vertices);
  });

  it('reads every result from 1 to 100, with 00 and 0 as 100', () => {
    for (let result = 1; result <= 100; result++) {
      const { tens: t, units: u } = splitPercentile(result);
      expect(tens.labels).toContain(t);
      expect(units.labels).toContain(u);
      expect(readPercentile(t, u)).toBe(result);
    }
    expect(splitPercentile(100)).toEqual({ tens: 0, units: 0 });
    expect(splitPercentile(10)).toEqual({ tens: 10, units: 0 });
    expect(splitPercentile(7)).toEqual({ tens: 0, units: 7 });
    expect(readPercentile(0, 0)).toBe(100);
    expect(readPercentile(90, 0)).toBe(90);
    expect(() => splitPercentile(0)).toThrow();
    expect(() => splitPercentile(101)).toThrow();
    expect(() => readPercentile(5, 0)).toThrow();
    expect(() => readPercentile(0, 10)).toThrow();
  });
});

/**
 * Reads the result from a plan's final drawn orientation with its own maths (rotation matrices,
 * not the package's quaternion helpers), so a bug in the planner's bookkeeping cannot hide itself.
 * Returns the value and how far the resting face is from flat.
 */
function shown(shape: DieShape, plan: RollPlan): { value: number; tiltDegrees: number } {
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
  const row = [0, 1, 2].map((j) => [0, 1, 2].reduce((s, k) => s + a[1]![k]! * b[k]![j]!, 0));
  const heights = shape.normals.map((n) => row[0]! * n.x + row[1]! * n.y + row[2]! * n.z);
  const down = heights.indexOf(Math.min(...heights));
  const up = heights.indexOf(Math.max(...heights));
  const tilt = (Math.acos(Math.min(1, -heights[down]!)) * 180) / Math.PI;
  if (shape.reading === 'top') return { value: shape.labels[up]!, tiltDegrees: tilt };
  // A d4: the number printed at the highest point, found from the vertices themselves.
  const point = shape.vertices
    .map((v) => row[0]! * v.x + row[1]! * v.y + row[2]! * v.z)
    .reduce((best, h, i, all) => (h > all[best]! ? i : best), 0);
  return { value: Number(shape.vertexGlyphs![point]), tiltDegrees: tilt };
}

describe('every result of every die lands showing that result', () => {
  let table: DiceTable;
  beforeAll(async () => {
    await initPhysics();
    table = new DiceTable(DEFAULT_TABLE);
  });
  afterAll(() => table.dispose());

  const THROWS_PER_RESULT = 25;

  it.each(DIE_KINDS.filter((k) => k !== 'd20'))(
    '%s: physics throws, read from the drawn orientation',
    (kind) => {
      const shape = createDie(kind);
      const random = cosmeticRandom(20261216 + kind.length);
      let guided = 0;
      const wrong: string[] = [];
      for (const target of dieValues(shape))
        for (let k = 0; k < THROWS_PER_RESULT; k++) {
          const seed = Math.floor(random() * 2 ** 32);
          const strength = 0.6 + random() * 1.2;
          const plan = planRollNow(
            table,
            shape,
            target,
            throwSequence(table.settings.tray, cosmeticRandom(seed), strength),
            { twist: seed % 5 },
          );
          const s = shown(shape, plan);
          if (s.value !== target) wrong.push(`${target} showed ${s.value} (seed ${seed})`);
          expect(s.tiltDegrees).toBeLessThan(6);
          const end = plan.trajectory.pose(plan.trajectory.frames - 1).position;
          expect(table.contains(end, shape.inradius * 0.9)).toBe(true);
          if (plan.method === 'guided') guided++;
        }
      expect(wrong).toEqual([]);
      expect(guided / (THROWS_PER_RESULT * shape.faces.length)).toBeLessThan(0.05);
    },
    30_000,
  );

  it('starts each recording at the thrown pose, so nothing is re-oriented at release', () => {
    for (const kind of DIE_KINDS) {
      const shape = createDie(kind);
      const throwFor = throwSequence(table.settings.tray, cosmeticRandom(3));
      const plan = planRollNow(table, shape, dieValues(shape)[0]!, throwFor);
      const first = plan.trajectory.pose(0);
      const thrown = throwFor(plan.attempts.length - 1);
      expect(length(sub(first.position, thrown.position))).toBeLessThan(1e-6);
    }
  });
});

describe('the guided settle lays every die on a face', () => {
  let table: DiceTable;
  beforeAll(async () => {
    await initPhysics();
    table = new DiceTable(DEFAULT_TABLE);
  });
  afterAll(() => table.dispose());

  // Forced timeouts: no attempt comes to rest, so the fallback must turn the face nearest the
  // felt flat. On a d4 that is the face it rests on, never its point (PR 88 review).
  it.each(DIE_KINDS)('%s: forced timeout, still the requested result, resting flat', (kind) => {
    const shape = createDie(kind);
    for (const target of dieValues(shape)) {
      const plan = planRollNow(
        table,
        shape,
        target,
        throwSequence(table.settings.tray, cosmeticRandom(700 + target)),
        { limits: { ...DEFAULT_LIMITS, maxSeconds: 0.15 }, maxAttempts: 2 },
      );
      expect(plan.method).toBe('guided');
      expect(plan.attempts.map((a) => a.rest)).toEqual(['timeout', 'timeout']);
      const s = shown(shape, plan);
      expect(s.value).toBe(target);
      expect(s.tiltDegrees).toBeLessThan(0.5);
      const end = plan.trajectory.pose(plan.trajectory.frames - 1).position;
      expect(end.y).toBeCloseTo(shape.inradius, 6);
    }
  });
});
