import { describe, expect, it } from 'vitest';
import {
  anchorCellAt,
  buildGridMap,
  canStep,
  cellKey,
  findPath,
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
