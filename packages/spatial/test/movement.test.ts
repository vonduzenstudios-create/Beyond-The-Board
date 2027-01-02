import { describe, expect, it } from 'vitest';
import {
  anchorCellAt,
  buildGridMap,
  canStep,
  traceStep,
  cellKey,
  findPath,
  visitReachableStops,
  footprintAt,
  MapDefinitionSchema,
  positionForAnchor,
} from '../src';
import { smallGridMap } from './fixtures';

describe('footprints', () => {
  it('derives grid cells from fixed-point positions', () => {
    const position = positionForAnchor({ col: 2, row: 3 }, 1);
    expect(position).toEqual({ x: 1500, y: 0, z: 2100 });
    expect(footprintAt(position, 1)).toEqual([{ col: 2, row: 3 }]);
  });

  it('snaps a position between squares to the nearest cell', () => {
    expect(anchorCellAt({ x: 1180, y: 0, z: 1810 }, 1)).toEqual({ col: 1, row: 3 });
  });

  it('covers several cells for large creatures', () => {
    const position = positionForAnchor({ col: 4, row: 4 }, 2);
    expect(footprintAt(position, 2).map(cellKey)).toEqual(['4,4', '5,4', '4,5', '5,5']);
  });
});

describe('canStep (SRD 5.2.1 grid movement)', () => {
  const map = smallGridMap();

  it('allows orthogonal and diagonal steps on open floor', () => {
    expect(canStep(map, { col: 1, row: 1 }, { col: 2, row: 1 })).toBe(true);
    expect(canStep(map, { col: 1, row: 1 }, { col: 2, row: 2 })).toBe(true);
  });

  it('blocks steps through walls and into rock', () => {
    expect(canStep(map, { col: 3, row: 1 }, { col: 4, row: 1 })).toBe(false);
    expect(canStep(map, { col: 5, row: 2 }, { col: 5, row: 3 })).toBe(false);
  });

  it('never cuts the corner of a wall diagonally', () => {
    // From A(3,1) to B(4,2): the doorway is at row 2 only, so the corner at (4,2) is a wall corner.
    expect(canStep(map, { col: 3, row: 1 }, { col: 4, row: 2 })).toBe(false);
    expect(canStep(map, { col: 3, row: 3 }, { col: 4, row: 2 })).toBe(false);
  });
});

it('visits each legal stop at its actual movement cost, continuing through an occupied doorway (#670)', () => {
  const map = smallGridMap();
  const start = { col: 2, row: 2 };
  const door = cellKey({ col: 4, row: 2 });
  const terrain = { ...map, difficultTerrain: new Set([door]) };
  const options = { combatCostFactor: 1, maxCostFeet: 20, noStopping: new Set([door]) };
  const stops = new Map<string, number>();
  visitReachableStops(terrain, start, options, (cell, cost) => {
    expect(stops.has(cellKey(cell))).toBe(false);
    stops.set(cellKey(cell), cost);
  });
  expect(stops.get('2,2')).toBe(0);
  expect(stops.has(door)).toBe(false);
  expect(stops.get('5,2')).toBe(20);
  expect(stops.has('5,1')).toBe(false);
  for (let row = 0; row < map.height; row++)
    for (let col = map.minCol; col < map.minCol + map.width; col++) {
      const cell = { col, row };
      expect(stops.get(cellKey(cell))).toBe(findPath(terrain, start, cell, options)?.costFeet);
    }
});

describe('findPath', () => {
  const map = smallGridMap();

  it('finds the shortest path through the doorway', () => {
    const path = findPath(map, { col: 1, row: 1 }, { col: 5, row: 1 });
    expect(path).not.toBeNull();
    expect(path?.cells.at(-1)).toEqual({ col: 5, row: 1 });
    // (1,1)→(2,2)? diagonal, (3,2), (4,2), (5,1)? diagonal into B: 5 steps at 5 ft each at most.
    expect(path?.costFeet).toBeLessThanOrEqual(25);
    expect(path?.cells.some((cell) => cell.col === 4 && cell.row === 2)).toBe(true);
  });

  it('returns null when the goal is unreachable or not floor', () => {
    expect(findPath(map, { col: 1, row: 1 }, { col: 5, row: 3 })).toBeNull();
    expect(findPath(map, { col: 1, row: 1 }, { col: 0, row: 0 })).toBeNull();
  });

  it('routes around impassable cells and refuses to stop on no-stopping cells', () => {
    const blockedDoor = new Set([cellKey({ col: 4, row: 2 })]);
    expect(
      findPath(map, { col: 1, row: 1 }, { col: 5, row: 1 }, { impassable: blockedDoor }),
    ).toBeNull();
    const ally = new Set([cellKey({ col: 4, row: 2 })]);
    expect(
      findPath(map, { col: 1, row: 1 }, { col: 5, row: 1 }, { noStopping: ally }),
    ).not.toBeNull();
    expect(findPath(map, { col: 1, row: 1 }, { col: 4, row: 2 }, { noStopping: ally })).toBeNull();
  });

  it('respects a movement budget', () => {
    expect(findPath(map, { col: 1, row: 1 }, { col: 5, row: 1 }, { maxCostFeet: 10 })).toBeNull();
  });

  it('is deterministic', () => {
    const a = findPath(map, { col: 1, row: 3 }, { col: 5, row: 1 });
    const b = findPath(map, { col: 1, row: 3 }, { col: 5, row: 1 });
    expect(a).toEqual(b);
  });

  it('moves a large creature only where its whole footprint fits', () => {
    const open = buildGridMap(
      MapDefinitionSchema.parse({
        layout: ['######', '#AAAA#', '#AAAA#', '#A####'],
        regions: { A: { id: 'a', name: 'A' } },
      }),
    );
    expect(findPath(open, { col: 1, row: 1 }, { col: 3, row: 1 }, { footprint: 2 })).not.toBeNull();
    expect(findPath(open, { col: 1, row: 1 }, { col: 1, row: 2 }, { footprint: 2 })).toBeNull();
  });
});

describe('short straight exploration steps', () => {
  const map = smallGridMap();
  const at = (x: number, z: number) => ({ x, y: 0, z });
  it('crosses multiple edges in order and never takes a detour through a doorway', () => {
    expect(traceStep(map, at(1190, 1150), at(1380, 1280))?.cells).toEqual([
      { col: 2, row: 1 },
      { col: 2, row: 2 },
    ]);
    expect(traceStep(map, at(1200, 1200), at(1199, 1199))?.cells).toEqual([{ col: 1, row: 1 }]);
    expect(traceStep(map, at(2390, 1190), at(2410, 1210))).toBeNull();
    expect(traceStep(map, at(2390, 1195), at(2410, 1204))).toBeNull();
    expect(traceStep(map, at(2390, 1199), at(2410, 1210))?.cells).toEqual([
      { col: 3, row: 2 },
      { col: 4, row: 2 },
    ]);
    expect(
      traceStep(map, at(1170, 1130), at(1330, 1240), { impassable: new Set(['2,1']) }),
    ).toBeNull();
  });
  it('applies a supplied cost limit to the actual segment length', () => {
    expect(traceStep(map, at(900, 900), at(1260, 1380), { maxCostFeet: 4 })).toBeNull();
    expect(traceStep(map, at(900, 900), at(1260, 1380), { maxCostFeet: 5 })?.costFeet).toBe(5);
  });
  it('checks every cell in a large footprint, including the far edge', () => {
    expect(traceStep(map, at(1800, 1200), at(2120, 1200), { footprint: 2 })).toBeNull();
    expect(
      traceStep(map, at(1800, 1200), at(1800, 1570), {
        footprint: 2,
        noStopping: new Set(['3,3']),
      }),
    ).toBeNull();
    expect(traceStep(map, at(1800, 1200), at(1800, 1570), { footprint: 2 })?.cells).toEqual([
      { col: 2, row: 2 },
    ]);
  });
});
