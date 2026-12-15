import { describe, expect, it } from 'vitest';
import { gridMapFromView, projectMap, regionsRevealedFrom } from '../src';
import { smallGridMap } from './fixtures';

describe('region visibility', () => {
  const map = smallGridMap();
  const ids = (indices: Set<number>) => [...indices].map((i) => map.regions[i]?.id).sort();

  it('reveals the region you stand in and regions through open doorways', () => {
    expect(ids(regionsRevealedFrom(map, [{ col: 1, row: 1 }]))).toEqual(['room-a', 'room-b']);
  });

  it('never reveals a secret region through a secret door', () => {
    expect(ids(regionsRevealedFrom(map, [{ col: 5, row: 2 }]))).toEqual(['room-a', 'room-b']);
  });
});

describe('map projection', () => {
  const map = smallGridMap();
  const roomA = new Set([map.regions.findIndex((r) => r.id === 'room-a')]);

  it('hides unrevealed regions completely', () => {
    const view = projectMap(map, roomA);
    expect(view.rows).toEqual(['#######', '#AAA###', '#AAA###', '#AAA###', '#######']);
    expect(view.regions.map((r) => r.id)).toEqual(['room-a']);
    expect(JSON.stringify(view)).not.toContain('vault');
  });

  it('only includes walls that touch revealed cells', () => {
    const view = projectMap(map, roomA);
    expect(view.walls).not.toContain('5,2:s');
  });

  it('round-trips into a GridMap usable for the same movement checks', () => {
    const all = new Set(map.regions.map((_, index) => index));
    const rebuilt = gridMapFromView(projectMap(map, all));
    expect(rebuilt.walls).toEqual(map.walls);
    expect(rebuilt.cellRegions.map((r) => r >= 0)).toEqual(map.cellRegions.map((r) => r >= 0));
  });
});
