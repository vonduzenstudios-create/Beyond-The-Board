import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_GESTURE,
  DEFAULT_TABLE,
  DiceTable,
  type GestureSample,
  cosmeticRandom,
  createD20,
  initPhysics,
  length,
  planRollNow,
  releaseVelocity,
  retriesOf,
  throwFromGesture,
  upFace,
  visualOrientation,
} from '../src';

const tray = DEFAULT_TABLE.tray;
const d20 = createD20();

/** Samples of a pointer moving at constant velocity, `hz` per second, ending at `end` seconds. */
function line(vx: number, vz: number, end = 1, hz = 120, from = { x: 0, z: 0 }): GestureSample[] {
  const out: GestureSample[] = [];
  for (let i = 0; i <= 0.2 * hz; i++) {
    const t = end - 0.2 + i / hz;
    const d = t - (end - 0.2);
    out.push({ t, x: from.x + vx * d, z: from.z + vz * d });
  }
  return out;
}

describe('release velocity from pointer samples', () => {
  it('recovers a steady motion in any direction', () => {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const v = releaseVelocity(line(Math.cos(a), Math.sin(a)), 1);
      expect(v.x).toBeCloseTo(Math.cos(a), 6);
      expect(v.z).toBeCloseTo(Math.sin(a), 6);
      expect(v.y).toBe(0);
    }
  });

  it('smooths jitter: noisy samples give nearly the underlying speed', () => {
    const random = cosmeticRandom(9);
    const noisy = line(0.8, 0).map((s) => ({
      ...s,
      x: s.x + (random() - 0.5) * 0.002,
      z: s.z + (random() - 0.5) * 0.002,
    }));
    const v = releaseVelocity(noisy, 1);
    expect(v.x).toBeGreaterThan(0.6);
    expect(v.x).toBeLessThan(1.0);
    expect(Math.abs(v.z)).toBeLessThan(0.2);
  });

  it('is zero for a still pointer, a single sample or no samples', () => {
    const still = line(0, 0);
    expect(length(releaseVelocity(still, 1))).toBe(0);
    expect(length(releaseVelocity([{ t: 1, x: 0, z: 0 }], 1))).toBe(0);
    expect(length(releaseVelocity([], 1))).toBe(0);
  });

  it('widens the window for sparse input, but not to old movement', () => {
    // Two moves 50 ms apart, released 10 ms later: too few samples for the 80 ms window alone.
    const sparse = [
      { t: 0.9, x: 0, z: 0 },
      { t: 0.95, x: 0.05, z: 0 },
      { t: 0.99, x: 0.09, z: 0 },
    ];
    expect(releaseVelocity(sparse, 0.99).x).toBeCloseTo(1, 1);
    const stale = [
      { t: 0.5, x: 0, z: 0 },
      { t: 0.55, x: 0.05, z: 0 },
      { t: 1, x: 0.05, z: 0 },
    ];
    expect(length(releaseVelocity(stale, 1))).toBe(0);
  });

  it('only uses recent movement: a flick that stopped before release barely counts', () => {
    const flick = line(2, 0, 0.7);
    const last = flick[flick.length - 1]!;
    const stopped = [...flick, { t: 0.95, x: last.x, z: last.z }, { t: 1, x: last.x, z: last.z }];
    expect(length(releaseVelocity(stopped, 1))).toBeLessThan(0.05);
  });
});

describe('gesture to throw', () => {
  it('drops gently when released still: no push, little spin, starting in the cup', () => {
    const g = throwFromGesture(line(0, 0), 1, tray, cosmeticRandom(1));
    expect(g.gentle).toBe(true);
    expect(g.speed).toBe(0);
    expect(length(g.params.linearVelocity)).toBe(0);
    expect(length(g.params.angularVelocity)).toBeLessThanOrEqual(DEFAULT_GESTURE.tumble[1] + 1e-9);
    expect(g.params.position.y).toBe(DEFAULT_GESTURE.holdHeight);
  });

  it('throws faster flicks harder, in the flick direction, with forward roll', () => {
    const slow = throwFromGesture(line(0.4, 0), 1, tray, cosmeticRandom(2));
    const fast = throwFromGesture(line(1.6, 0), 1, tray, cosmeticRandom(2));
    expect(fast.speed).toBeGreaterThan(slow.speed * 3);
    expect(fast.params.linearVelocity.x).toBeCloseTo(1.6, 6);
    expect(fast.params.linearVelocity.y).toBeLessThan(0);
    // Rolling forward along +x spins about -z.
    expect(fast.params.angularVelocity.z).toBeLessThan(slow.params.angularVelocity.z);
    expect(length(fast.params.angularVelocity)).toBeLessThanOrEqual(DEFAULT_GESTURE.maxSpin + 1e-9);
  });

  it('caps absurd speeds and keeps the release point inside the tray', () => {
    const wild = throwFromGesture(
      line(80, -60, 1, 120, { x: 5, z: -5 }),
      1,
      tray,
      cosmeticRandom(3),
    );
    expect(wild.clamped).toBe(true);
    expect(wild.speed).toBeCloseTo(DEFAULT_GESTURE.maxSpeed, 9);
    const h = Math.hypot(wild.params.linearVelocity.x, wild.params.linearVelocity.z);
    expect(h).toBeCloseTo(DEFAULT_GESTURE.maxSpeed, 9);
    const p = wild.params.position;
    expect(Math.abs(p.x)).toBeLessThanOrEqual(tray.width / 2 - DEFAULT_GESTURE.wallMargin + 1e-12);
    expect(Math.abs(p.z)).toBeLessThanOrEqual(tray.depth / 2 - DEFAULT_GESTURE.wallMargin + 1e-12);
  });
});

describe('mouse throws land on every result', () => {
  let table: DiceTable;
  beforeAll(async () => {
    await initPhysics();
    table = new DiceTable(DEFAULT_TABLE);
  });
  afterAll(() => table.dispose());

  it('the same gesture gives the same path whatever the result; only the symmetry differs', () => {
    const g = throwFromGesture(line(1.1, 0.4), 1, tray, cosmeticRandom(4));
    const a = planRollNow(table, d20, 3, retriesOf(g.params, cosmeticRandom(5)));
    const b = planRollNow(table, d20, 18, retriesOf(g.params, cosmeticRandom(5)));
    expect(b.trajectory.data).toEqual(a.trajectory.data);
    expect(b.symmetry).not.toEqual(a.symmetry);
  });

  it('shows each of the 20 results for gentle drops, flicks in every direction and extreme throws', () => {
    const random = cosmeticRandom(2026);
    const kinds = [0, 0.3, 0.9, 1.6, 2.2, 40];
    let guided = 0;
    let n = 0;
    for (let target = 1; target <= 20; target++) {
      for (const speed of kinds) {
        for (let k = 0; k < 4; k++) {
          const a = random() * Math.PI * 2;
          const from = { x: (random() - 0.5) * 0.5, z: (random() - 0.5) * 0.4 };
          const g = throwFromGesture(
            line(speed * Math.cos(a), speed * Math.sin(a), 1, 120, from),
            1,
            tray,
            random,
          );
          const plan = planRollNow(table, d20, target, retriesOf(g.params, random));
          const end = plan.trajectory.pose(plan.trajectory.frames - 1);
          const shown = upFace(d20, visualOrientation(end.orientation, plan.symmetry));
          expect(shown.label).toBe(target);
          expect(shown.alignment).toBeGreaterThan(0.99);
          expect(table.contains(end.position, d20.inradius * 0.9)).toBe(true);
          if (plan.method === 'guided') guided++;
          n++;
        }
      }
    }
    expect(n).toBe(480);
    expect(guided / n).toBeLessThan(0.01);
  });
});
