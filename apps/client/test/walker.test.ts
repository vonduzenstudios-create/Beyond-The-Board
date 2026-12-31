import { METERS_PER_CELL } from '@btb/core';
import { buildGridMap, withEdgeChanges } from '@btb/spatial';
import { describe, expect, it } from 'vitest';
import { Walker } from '../src/walk/walker';

// Two rooms joined by a doorway at row 1: A is cols 0-2, B is cols 4-5 (col 3 is the doorway).
const map = buildGridMap({
  layout: ['AAA#BB', 'AAAABB', 'AAA#BB'],
  regions: {
    A: { id: 'room-a', name: 'Room A', secret: false },
    B: { id: 'room-b', name: 'Room B', secret: false },
  },
  edges: [
    {
      between: [
        [3, 1],
        [4, 1],
      ],
      kind: 'doorway',
    },
  ],
});
const centre = (col: number, row: number): [number, number] => [
  (col + 0.5) * METERS_PER_CELL,
  (row + 0.5) * METERS_PER_CELL,
];
const east = { forward: 0, strafe: 1, run: false };

describe('Walker', () => {
  it.each([15, 30, 60, 120])('walks 1.9 m or hurries 3.4 m in one second at %i fps', (fps) => {
    for (const run of [false, true]) {
      const w = new Walker();
      w.placeAt(...centre(0, 1));
      const start = w.x;
      for (let i = 0; i < fps; i++) w.step(map, { ...east, run }, 1 / fps);
      expect(w.x - start).toBeCloseTo(run ? 3.4 : 1.9, 6);
    }
  });

  it.each([15, 30, 60, 120])(
    'scales walking and hurrying by the personal pace at %i fps',
    (fps) => {
      for (const pacePercent of [50, 75, 100] as const) {
        for (const run of [false, true]) {
          const walker = new Walker();
          walker.placeAt(...centre(0, 1));
          const before = walker.x;
          for (let i = 0; i < fps; i++) walker.step(map, { ...east, run, pacePercent }, 1 / fps);
          expect(walker.x - before).toBeCloseTo(((run ? 3.4 : 1.9) * pacePercent) / 100, 6);
        }
      }
    },
  );

  it.each([15, 30, 60, 120])('glides round a glancing corner without clipping at %i fps', (fps) => {
    const w = new Walker();
    const x = 3 * METERS_PER_CELL,
      z = METERS_PER_CELL;
    w.placeAt(x - 0.8, z + 0.18);
    for (let i = 0; i < fps; i++) {
      w.step(map, east, 1 / fps);
      expect(Math.hypot(Math.min(w.x - x, 0), w.z - z)).toBeGreaterThanOrEqual(0.3 - 1e-8);
    }
    expect(w.x).toBeGreaterThan(x + 0.9);
  });

  it('respects closed doors at running speed and stops cleanly in an inside corner', () => {
    const w = new Walker();
    const closed = withEdgeChanges(map, [], ['3,1:e']);
    w.placeAt(...centre(3, 1));
    for (let i = 0; i < 30; i++) w.step(closed, { ...east, forward: 1, run: true }, 0.2);
    expect(w.x).toBeCloseTo(4 * METERS_PER_CELL - 0.3);
    expect(w.z).toBeCloseTo(METERS_PER_CELL + 0.3);
    expect(w.step(closed, { ...east, forward: 1, run: true }, 0.1)).toBe(false);
    for (let i = 0; i < 10; i++) w.step(map, { ...east, forward: -1 }, 0.04);
    expect(w.cell.col).toBe(4);
  });

  it('walks east through the doorway into the next room', () => {
    const walker = new Walker();
    walker.placeAt(...centre(1, 1));
    for (let i = 0; i < 70; i += 1) walker.step(map, east, 0.05);
    expect(walker.cell).toEqual({ col: 5, row: 1 });
  });

  it('stops at rock and slides along it', () => {
    const walker = new Walker();
    walker.placeAt(...centre(1, 0));
    for (let i = 0; i < 60; i += 1) walker.step(map, east, 0.05);
    expect(walker.cell.col).toBe(2);
    expect(walker.x).toBeLessThanOrEqual(3 * METERS_PER_CELL - 0.3 + 1e-9);
  });

  it('turns: looking east (yaw -90 degrees) makes forward go east', () => {
    const walker = new Walker();
    walker.placeAt(...centre(0, 1));
    walker.look(-Math.PI / 2, 0);
    for (let i = 0; i < 10; i += 1) walker.step(map, { forward: 1, strafe: 0, run: false }, 0.05);
    expect(walker.x).toBeGreaterThan(centre(0, 1)[0] + 0.5);
    expect(Math.abs(walker.z - centre(0, 1)[1])).toBeLessThan(1e-9);
  });

  it('does not step onto a square someone else stands on', () => {
    const walker = new Walker();
    walker.placeAt(...centre(0, 1));
    for (let i = 0; i < 60; i += 1)
      walker.step(map, east, 0.05, (cell) => cell.col === 2 && cell.row === 1);
    expect(walker.cell).toEqual({ col: 1, row: 1 });
  });

  it('limits looking up and down', () => {
    const walker = new Walker();
    walker.look(0, 5);
    expect(walker.pitch).toBeCloseTo(1.46);
    walker.look(0, -5);
    expect(walker.pitch).toBeCloseTo(-1.46);
  });
});
