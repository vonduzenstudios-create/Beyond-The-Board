import { METERS_PER_CELL as CELL } from '@btb/core';
import type { PlayerView } from '@btb/protocol';
import { it, expect } from 'vitest';
import { throwFloor } from '../src/dice/floor';

const eye = { id: 'hero', x: 1.5 * CELL, z: 4.5 * CELL, yaw: 0 };
function room(rows = ['HHH', 'HHH', 'HHH', 'HHH', 'HHH'], walls: string[] = []) {
  return {
    you: { characterIds: ['hero'] },
    location: {
      map: {
        width: 3,
        height: rows.length,
        regions: [
          { id: 'hall', key: 'H', name: 'Hall' },
          { id: 'outside', key: 'O', name: 'Other room' },
        ],
        rows,
        walls,
      },
    },
    creatures: [{ entityId: 'hero', position: { x: 900, y: 0, z: 2700 }, size: 'medium' }],
    objects: [],
  } as unknown as PlayerView;
}

it('finds a clear patch in front and refuses to search behind, through walls, through fog or in other rooms', () => {
  const view = room();
  expect(throwFloor(view, eye, [], 1)).toBeDefined();
  expect(throwFloor(view, eye, [], 2)).toBeDefined();
  expect(throwFloor(view, eye, [], 4)).toBeUndefined();
  expect(throwFloor(view, { ...eye, id: 'other' }, [], 1)).toBeUndefined();
  expect(throwFloor(view, { ...eye, yaw: Math.PI }, [], 1)).toBeUndefined();
  expect(throwFloor(room(undefined, ['0,3:s', '1,3:s', '2,3:s']), eye, [], 1)).toBeUndefined();
  for (const barrier of ['###', 'OOO']) {
    expect(throwFloor(room(['HHH', 'HHH', barrier, 'HHH', 'HHH']), eye, [], 1)).toBeUndefined();
  }
});
it('excludes visible furniture, creatures, target markers and stair connectors', () => {
  const view = room();
  const block = { x: 1.5 * CELL, z: 2 * CELL, halfX: 0.15, halfZ: 1.4 * CELL, radius: 0.1 };
  expect(throwFloor(view, eye, [block], 1)).toBeUndefined();
  const creature = {
    ...view.creatures[0]!,
    entityId: 'other',
    position: { x: 900, y: 0, z: 1500 },
  };
  expect(
    throwFloor({ ...view, creatures: [...view.creatures, creature] }, eye, [], 2),
  ).toBeUndefined();
  view.objects = [
    { kind: 'door', state: 'closed', cells: [{ col: 1, row: 2 }] },
  ] as PlayerView['objects'];
  expect(throwFloor(view, eye, [], 2)).toBeUndefined();
  view.objects = [];
  view.location.stairs = [{ via: 'hall' }] as NonNullable<PlayerView['location']['stairs']>;
  expect(throwFloor(view, eye, [], 1)).toBeUndefined();
});
