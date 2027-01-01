import { describe, expect, it } from 'vitest';
import {
  buildGridMap,
  combatPathCost,
  combatStepCost,
  findPath,
  findPathToAny,
  cellKey,
  gridMapFromView,
  MapDefinitionSchema,
  MapViewSchema,
  projectMap,
  validateMapDefinition,
  type GridCell,
} from '../src';

const cell = (col: number, row = 0): GridCell => ({ col, row });

it('chooses a legal firing square by total cost and honors stopping and budget constraints', () => {
  const start = cell(0, 1);
  const inRange = (c: GridCell) => c.col === 2;
  const settings = { combatCostFactor: 1, maxCostFeet: 10 };
  const route = findPathToAny(map, start, inRange, settings)!;
  expect(route.costFeet).toBe(10);
  expect(route.cells.at(-1)?.col).toBe(2);
  expect(route.cells.at(-1)?.row).not.toBe(1);
  expect(findPathToAny(map, start, inRange, { ...settings, maxCostFeet: 5 })).toBeNull();
  expect(
    findPathToAny(map, start, inRange, {
      ...settings,
      noStopping: new Set([cellKey(cell(2, 0)), cellKey(cell(2, 2))]),
    }),
  ).toBeNull();
  expect(findPathToAny(map, start, () => true, settings)).toEqual({ cells: [], costFeet: 0 });
  expect(findPathToAny(map, start, () => false, settings)).toBeNull();
});
const floor = { layout: ['AAAAA', 'AAAAA', 'AAAAA'], regions: { A: { id: 'road', name: 'Road' } } };
const map = buildGridMap(
  MapDefinitionSchema.parse({
    ...floor,
    difficultTerrain: [
      [1, 1],
      [2, 1],
      [3, 1],
      [4, 1],
    ],
  }),
);

it('validates Half Cover and projects only known obstacles without changing movement (#470)', () => {
  const layout = {
    ...floor,
    minCol: -1,
    layout: ['AAB#'],
    regions: { ...floor.regions, B: { id: 'east', name: 'East' } },
  };
  const project = (halfCover: number[][]) =>
    projectMap(buildGridMap(MapDefinitionSchema.parse({ ...layout, halfCover })), new Set([0]));
  expect(project([[1, 0]])).toEqual(project([]));
  const view = MapViewSchema.parse(
    project([
      [1, 0],
      [-1, 0],
    ]),
  );
  expect(view.halfCover).toEqual([[-1, 0]]);
  const grid = gridMapFromView(view);
  expect(grid.halfCover).toEqual(new Set(['-1,0']));
  expect(findPath(grid, cell(0), cell(-1), { combatCostFactor: 1 })?.costFeet).toBe(5);
  const bad = MapDefinitionSchema.parse({
    ...layout,
    halfCover: [
      [2, 0],
      [-2, 0],
      [0, 0],
      [0, 0],
    ],
  });
  expect(validateMapDefinition(bad)).toHaveLength(3);
  expect(() => buildGridMap(bad)).toThrow(/half cover/);
  expect(MapDefinitionSchema.safeParse({ ...layout, halfCover: [[1.5, 0]] }).success).toBe(false);
});

it('ranks only reachable equal-cost goals and keeps deterministic order (#471)', () => {
  const grid = buildGridMap(MapDefinitionSchema.parse({ ...floor, minCol: -2 }));
  const origin = cell(-2, 1);
  const goal = (c: GridCell) => c.col >= -1;
  const scored: GridCell[] = [];
  const rank = (c: GridCell, cost: number) => {
    expect(cost).toBe(5);
    scored.push(c);
    return c.row === 0 || c.col === 0 ? 0 : 1;
  };
  const route = findPathToAny(grid, origin, goal, { combatCostFactor: 1 }, rank);
  expect(route).toEqual({ cells: [cell(-1, 0)], costFeet: 5 });
  expect(scored[0]).toEqual(cell(-1, 1));
  scored.length = 0;
  const blocked = findPathToAny(grid, origin, goal, { noStopping: new Set(['-1,0']) }, rank);
  expect(blocked?.cells).toEqual([cell(-1, 1)]);
  expect(scored).not.toContainEqual(cell(-1, 0));
  expect(findPathToAny(grid, origin, goal, { maxCostFeet: 4 }, rank)).toBeNull();
  expect(findPathToAny(grid, origin, goal, {}, () => 1)).toEqual(findPathToAny(grid, origin, goal));
});

it('keeps stronger cover on known floor only and rejects duplicate high obstacles (#479)', () => {
  const make = (cells: number[][]) =>
    MapDefinitionSchema.parse({
      ...floor,
      minCol: -1,
      layout: ['AAB#'],
      regions: { ...floor.regions, B: { id: 'east', name: 'East' } },
      threeQuartersCover: cells,
    });
  const project = (cells: number[][]) => projectMap(buildGridMap(make(cells)), new Set([0]));
  expect(project([[1, 0]])).toEqual(project([]));
  const seen = MapViewSchema.parse(
    project([
      [-1, 0],
      [1, 0],
    ]),
  );
  expect(seen.threeQuartersCover).toEqual([[-1, 0]]);
  const grid = gridMapFromView(seen);
  expect(grid.threeQuartersCover).toEqual(new Set(['-1,0']));
  expect(findPath(grid, cell(0), cell(-1), { combatCostFactor: 1 })?.costFeet).toBe(5);
  expect(
    validateMapDefinition(
      make([
        [2, 0],
        [0, 0],
        [0, 0],
      ]),
    ),
  ).toHaveLength(2);
});

describe('difficult terrain', () => {
  it('chooses a longer, cheaper route, bounded by the actual cost, only in combat', () => {
    const grid = buildGridMap(
      MapDefinitionSchema.parse({
        ...floor,
        layout: ['AAAAA', 'A###A', 'AAAAA'],
        difficultTerrain: [
          [1, 0],
          [2, 0],
          [3, 0],
          [4, 0],
          [0, 1],
        ],
      }),
    );
    const start = cell(0),
      goal = cell(4);
    // With walls on the corners even the slow straight route wins.
    expect(findPath(grid, start, goal, { combatCostFactor: 1 })?.costFeet).toBe(40);
    const open = buildGridMap(
      MapDefinitionSchema.parse({
        ...floor,
        layout: ['AAAAAAA', 'A#####A', 'AAAAAAA'],
        difficultTerrain: [
          [1, 0],
          [2, 0],
          [3, 0],
          [4, 0],
          [5, 0],
        ],
      }),
    );
    // Ten ordinary steps are cheaper than five slow ones and one ordinary step.
    const finish = cell(6);
    const path = findPath(open, start, finish, { combatCostFactor: 1, maxCostFeet: 50 });
    expect(path?.costFeet).toBe(50);
    expect(path?.cells).toHaveLength(10);
    expect(findPath(open, start, finish, { combatCostFactor: 1, maxCostFeet: 49 })).toBeNull();
    expect(findPath(open, start, finish, { combatCostFactor: 1 })).toEqual(path);
    expect(findPath(open, start, finish)?.costFeet).toBe(30);
    expect(findPath(open, start, goal, { combatCostFactor: 0 })).toBeNull();
  });
  it('charges the destination once, including a diagonal and a large footprint', () => {
    expect(findPath(map, cell(0), cell(1, 1), { combatCostFactor: 1 })?.costFeet).toBe(10);
    expect(findPath(map, cell(1, 1), cell(0), { combatCostFactor: 1 })?.costFeet).toBe(5);
    expect(combatStepCost(map, cell(1, 1), 2)).toBe(10);
    expect(combatStepCost(map, cell(0), 2)).toBe(10);
    expect(combatStepCost(map, cell(1, 1), 1, 2)).toBe(15);
    expect(combatPathCost(map, [cell(0), cell(1, 1)], 1, 3)).toBe(35);
    expect(
      findPath(map, cell(0), cell(1, 1), { combatCostFactor: 1, noStopping: new Set(['1,1']) }),
    ).toBeNull();
  });
  it('never projects hidden terrain or its presence and retains signed coordinates', () => {
    const definition = {
      ...floor,
      minCol: -1,
      layout: ['AAB'],
      regions: { ...floor.regions, B: { id: 'east', name: 'East' } },
    };
    const project = (tiles: number[][]) =>
      projectMap(
        buildGridMap(MapDefinitionSchema.parse({ ...definition, difficultTerrain: tiles })),
        new Set([0]),
      );
    expect(project([[1, 0]])).toEqual(project([]));
    const view = MapViewSchema.parse(
      project([
        [1, 0],
        [-1, 0],
      ]),
    );
    expect(view.difficultTerrain).toEqual([[-1, 0]]);
    const grid = gridMapFromView(view);
    expect(findPath(grid, cell(0), cell(-1), { combatCostFactor: 1 })?.costFeet).toBe(10);
    expect(findPath(grid, cell(0), cell(1), { combatCostFactor: 1 })).toBeNull();
  });
  it('rejects rock, unknown cells, duplicates and fractions', () => {
    const bad = MapDefinitionSchema.parse({
      ...floor,
      layout: ['AA#'],
      difficultTerrain: [
        [2, 0],
        [9, 1],
        [1, 0],
        [1, 0],
      ],
    });
    expect(validateMapDefinition(bad)).toHaveLength(3);
    expect(() => buildGridMap(bad)).toThrow(/difficult terrain/);
    expect(MapDefinitionSchema.safeParse({ ...floor, difficultTerrain: [[1.5, 0]] }).success).toBe(
      false,
    );
  });
});
