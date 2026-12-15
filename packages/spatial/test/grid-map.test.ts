import { describe, expect, it } from 'vitest';
import {
  buildGridMap,
  edgeKey,
  isEdgeOpen,
  isFloor,
  MapDefinitionSchema,
  validateMapDefinition,
} from '../src';
import { SMALL_MAP, smallGridMap } from './fixtures';

describe('buildGridMap', () => {
  const map = smallGridMap();

  it('reads floor and rock from the layout', () => {
    expect(map.width).toBe(7);
    expect(map.height).toBe(5);
    expect(isFloor(map, { col: 1, row: 1 })).toBe(true);
    expect(isFloor(map, { col: 4, row: 1 })).toBe(false);
    expect(isFloor(map, { col: -1, row: 0 })).toBe(false);
  });

  it('puts walls on edges between rock and floor and between regions', () => {
    expect(isEdgeOpen(map, { col: 1, row: 1 }, { col: 2, row: 1 })).toBe(true);
    expect(isEdgeOpen(map, { col: 1, row: 1 }, { col: 1, row: 0 })).toBe(false);
    expect(map.walls.has('0,1:e')).toBe(true);
  });

  it('opens doorways and keeps secret doors closed', () => {
    expect(isEdgeOpen(map, { col: 3, row: 2 }, { col: 4, row: 2 })).toBe(true);
    const secret = edgeKey({ col: 5, row: 2 }, { col: 5, row: 3 });
    expect(map.walls.has(secret)).toBe(true);
    expect(map.secretDoors.has(secret)).toBe(true);
  });

  it('uses one canonical key per edge regardless of direction', () => {
    expect(edgeKey({ col: 2, row: 2 }, { col: 3, row: 2 })).toBe(
      edgeKey({ col: 3, row: 2 }, { col: 2, row: 2 }),
    );
    expect(() => edgeKey({ col: 0, row: 0 }, { col: 1, row: 1 })).toThrow();
  });
});

describe('validateMapDefinition', () => {
  it('accepts the fixture', () => {
    expect(validateMapDefinition(SMALL_MAP)).toEqual([]);
  });

  it('reports ragged rows, unknown keys and bad edges', () => {
    const bad = MapDefinitionSchema.parse({
      layout: ['###', '#AX', '##'],
      regions: { A: { id: 'a', name: 'A' } },
      edges: [
        {
          between: [
            [1, 1],
            [2, 2],
          ],
          kind: 'doorway',
        },
      ],
    });
    const problems = validateMapDefinition(bad);
    expect(problems.some((p) => p.includes('row 2'))).toBe(true);
    expect(problems.some((p) => p.includes('"X"'))).toBe(true);
    expect(problems.some((p) => p.includes('not orthogonally adjacent'))).toBe(true);
    expect(() => buildGridMap(bad)).toThrow(/Invalid map definition/);
  });
});
