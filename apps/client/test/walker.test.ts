import { METERS_PER_CELL } from '@btb/core';
import { buildGridMap } from '@btb/spatial';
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
  it('walks east through the doorway into the next room', () => {
    const walker = new Walker();
    walker.placeAt(...centre(1, 1));
    for (let i = 0; i < 60; i += 1) walker.step(map, east, 0.05);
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
