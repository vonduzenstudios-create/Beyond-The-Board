import type * as Spatial from '@btb/spatial';
import {
  cellKey,
  findPath,
  findPathToAny,
  parseCellKey,
  regionIndexAt,
  type CellKey,
  type GridCell,
  type GridMap,
  type GridPathOptions,
  type PathResult,
} from '@btb/spatial';
import { describe, expect, it, vi } from 'vitest';
import { affordable } from '../src/combat';
import { adjacentApproachPath, adjacentOpen, cellsAt, retreatPath } from '../src/combat-paths';
import { distanceFeet } from '../src/knowledge';

// Count calls while running both real pathfinders.
vi.mock('@btb/spatial', async (importOriginal) => {
  const spatial = await importOriginal<typeof Spatial>();
  return {
    ...spatial,
    findPath: vi.fn(spatial.findPath),
    findPathToAny: vi.fn(spatial.findPathToAny),
  };
});

const start = { col: 0, row: 2 };
function floor(exits: CellKey[], difficult: CellKey[] = []): GridMap {
  const minCol = -4,
    width = 9,
    height = 5;
  const cellRegions = Array<number>(width * height).fill(0);
  for (const exit of exits) {
    const { col, row } = parseCellKey(exit);
    cellRegions[row * width + col - minCol] = 1;
  }
  return {
    minCol,
    width,
    height,
    cellRegions,
    regions: ['floor', 'exit'].map((id) => ({ key: id, id, name: id, secret: false })),
    walls: new Set(),
    secretDoors: new Set(),
    difficultTerrain: new Set(difficult),
  };
}

/** The previous exhaustive implementation is the reference for both cost and exact route. */
function exhaustive(map: GridMap, from: GridCell, options: GridPathOptions, target?: GridCell[]) {
  let best: PathResult | null = null;
  for (let row = 0; row < map.height; row++) {
    for (let col = map.minCol; col < map.minCol + map.width; col++) {
      if (target) {
        const footprint = cellsAt({ col, row }, options.footprint ?? 1);
        if (distanceFeet(footprint, target) > 5 || !adjacentOpen(map, footprint, target)) continue;
      } else if (regionIndexAt(map, { col, row }) !== 1) continue;
      const path = findPath(map, from, { col, row }, options);
      if (path && (!best || path.costFeet < best.costFeet)) best = path;
    }
  }
  return best;
}

function compare(
  map: GridMap,
  options: GridPathOptions = { combatCostFactor: 1 },
  target?: GridCell[],
) {
  const expected = exhaustive(map, start, options, target);
  vi.mocked(findPath).mockClear();
  vi.mocked(findPathToAny).mockClear();
  const actual = target
    ? adjacentApproachPath(map, start, target, options)
    : retreatPath(map, start, 1, options);
  expect(findPathToAny).toHaveBeenCalledTimes(1);
  expect(findPath).toHaveBeenCalledTimes(expected && expected.cells.length > 1 ? 1 : 0);
  expect(actual).toEqual(expected);
  return actual;
}

describe('approaching for a 5 ft melee attack', () => {
  const foe = [{ col: -4, row: 2 }];
  const options = { combatCostFactor: 1, impassable: new Set(foe.map(cellKey)) };

  it('keeps the earliest tied anchor, then respects difficult terrain and occupied stops', () => {
    const plain = compare(floor([]), options, foe);
    expect(plain?.cells.at(-1)).toEqual({ col: -3, row: 1 });
    const weighted = compare(
      floor([], ['-3,1']),
      {
        ...options,
        noStopping: new Set(['-3,2']),
      },
      foe,
    );
    expect(weighted?.cells.at(-1)).toEqual({ col: -3, row: 3 });
    expect(weighted?.costFeet).toBe(15);
  });

  it('checks corners at the destination and cannot approach through a sealed wall', () => {
    const turn = compare({ ...floor([]), walls: new Set(['-4,2:e']) }, options, foe);
    expect(turn?.cells.at(-1)).toEqual({ col: -4, row: 1 });
    const sealed: GridMap = {
      ...floor([]),
      walls: new Set(['-2,0:e', '-2,1:e', '-2,2:e', '-2,3:e', '-2,4:e']),
    };
    expect(compare(sealed, options, foe)).toBeNull();
  });

  it('uses both footprints and keeps the same partial step', () => {
    const target = cellsAt({ col: -4, row: 1 }, 2);
    const noStopping = new Set<CellKey>(['-1,0']);
    const map = floor([]);
    const path = compare(
      map,
      {
        footprint: 2,
        combatCostFactor: 2,
        impassable: new Set(target.map(cellKey)),
        noStopping,
      },
      target,
    )!;
    expect(path.cells.at(-1)).toEqual({ col: -2, row: 1 });
    expect(affordable(path.cells, 10, noStopping, 2, map, 2)).toEqual([{ col: -1, row: 2 }]);
  });

  it('stays put when already adjacent and ignores absent targets', () => {
    expect(compare(floor([]), {}, [{ col: -1, row: 2 }])).toEqual({ cells: [], costFeet: 0 });
    expect(adjacentApproachPath(floor([]), start, [], {})).toBeNull();
  });
});

describe('automatic retreat', () => {
  it('breaks equal cost ties by row, then logical column, including negative columns', () => {
    const map = floor(['-2,0', '2,0', '-2,2', '2,2', '0,4', '4,4']);
    expect(compare(map)?.cells.at(-1)).toEqual({ col: -2, row: 0 });
    expect(
      compare(map, {
        footprint: 2,
        impassable: new Set(['-1,1']),
        noStopping: new Set(['3,1']),
      })?.cells.at(-1),
    ).toEqual({ col: -2, row: 2 });
  });

  it('prices a difficult exit against a longer route, including when crawling', () => {
    const map = floor(['1,2', '-2,0'], ['1,2']);
    expect(compare(map)?.cells.at(-1)).toEqual({ col: -2, row: 0 });
    expect(compare(map, { combatCostFactor: 2 })).toEqual({
      cells: [{ col: 1, row: 2 }],
      costFeet: 15,
    });
  });

  it('keeps the same partial turn on tied routes, backing up before an occupied stop', () => {
    const map = floor(['4,0', '4,1', '4,2', '4,3', '4,4']);
    const noStopping = new Set<CellKey>(['2,0', '2,1', '2,2', '2,3', '2,4']);
    const path = compare(map, { combatCostFactor: 1, noStopping })!;
    expect(path.costFeet).toBe(20);
    expect(affordable(path.cells, 10, noStopping, 1, map)).toEqual([{ col: 1, row: 2 }]);
  });

  it('distinguishes arrival from being cornered', () => {
    expect(compare(floor(['0,2', '1,2']))).toEqual({ cells: [], costFeet: 0 });
    expect(
      compare(floor(['1,2', '-1,2']), {
        noStopping: new Set(['1,2']),
        impassable: new Set(['-1,2']),
      }),
    ).toBeNull();
  });
});
