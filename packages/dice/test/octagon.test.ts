import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_LIMITS,
  DEFAULT_TABLE,
  DiceTable,
  clampToTray,
  cosmeticRandom,
  createDie,
  groupThrows,
  initPhysics,
  planGroupRollNow,
  resultFace,
  throwFromGesture,
  visualOrientation,
  vec,
  guidedSettle,
  TrajectoryRecorder,
  IDENTITY,
} from '../src';

const tray = { ...DEFAULT_TABLE.tray, outline: 'octagon' as const, width: 0.44, depth: 0.44 };
const apothem = tray.width / 2;
const shape = createDie('d20');
let table: DiceTable;
beforeAll(async () => {
  await initPhysics();
  table = new DiceTable({ ...DEFAULT_TABLE, tray });
});
afterAll(() => table.dispose());

describe('the octagonal glass', () => {
  it('rejects an irregular octagon before creating the physics world', () => {
    expect(() => new DiceTable({ ...DEFAULT_TABLE, tray: { ...tray, depth: 0.35 } })).toThrow(
      /equal/,
    );
  });
  it('keeps every pickup inside both straight and diagonal walls with the requested clearance', () => {
    for (let side = 0; side < 8; side++) {
      const angle = (Math.PI * side) / 4;
      const x = Math.cos(angle),
        z = Math.sin(angle);
      const at = (r: number) => vec(x * r, 0.02, z * r);
      expect(table.contains(at(apothem + 0.001))).toBe(false);
      expect(table.contains(at(apothem - 0.001))).toBe(true);
      const clamped = clampToTray(x, z, tray, 0.03);
      expect(Math.hypot(clamped.x, clamped.z)).toBeCloseTo(apothem - 0.03, 9);
      expect(table.contains(clamped, 0.02999)).toBe(true);
    }
    expect(table.contains(vec(0.195, 0, 0.195))).toBe(false);
    expect(clampToTray(0.12, 0.07, tray, 0.03)).toEqual(vec(0.12, 0, 0.07));
  });

  it('bounces off the cut corners with both committed faces unchanged', () => {
    const random = cosmeticRandom(728);
    for (const x of [-1, 1])
      for (const z of [-1, 1]) {
        const release = throwFromGesture(
          [
            { t: 0, x: 0, z: 0 },
            { t: 0.05, x: x * 0.08, z: z * 0.08 },
          ],
          0.05,
          tray,
          random,
        );
        const plan = planGroupRollNow(
          table,
          [
            { shape, target: 4 },
            { shape, target: 18 },
          ],
          groupThrows(release.params, [shape, shape], random),
        );
        for (const d of plan.dice) {
          const path = d.trajectory;
          let edge = 0;
          for (let i = 0; i < path.frames; i++) {
            const p = path.pose(i).position;
            edge = Math.max(edge, (Math.abs(p.x) + Math.abs(p.z)) / Math.SQRT2);
          }
          expect(edge).toBeGreaterThan(apothem - 0.035);
          expect(edge).toBeLessThan(apothem);
          expect(
            resultFace(shape, visualOrientation(path.finalOrientation(), d.symmetry)).label,
          ).toBe(d.target);
        }
      }
  });

  it('brings a single die and a timed-out pair to rest inside the bevel', () => {
    const start = vec(0.155, 0.05, 0.155);
    const path = new TrajectoryRecorder(120);
    path.push(start, IDENTITY);
    const settled = guidedSettle(table, shape, path.finish(), 0.1);
    const last = settled.pose(settled.frames - 1).position;
    expect((last.x + last.z) / Math.SQRT2).toBeLessThan(apothem - shape.circumradius);
    const die = { shape, target: 12 };
    const pair = planGroupRollNow(
      table,
      [die, die],
      () =>
        [0.04, 0.08].map((y) => ({
          position: { ...start, y },
          orientation: IDENTITY,
          linearVelocity: vec(0, 0, 0),
          angularVelocity: vec(0, 0, 0),
        })),
      { maxAttempts: 1, limits: { ...DEFAULT_LIMITS, maxSeconds: 0 } },
    );
    for (const d of pair.dice) {
      const p = d.trajectory.pose(d.trajectory.frames - 1).position;
      expect((p.x + p.z) / Math.SQRT2).toBeLessThan(apothem - shape.circumradius);
    }
  });
});
