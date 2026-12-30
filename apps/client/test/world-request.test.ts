import { loadContent } from '@btb/content';
import { rawContent } from '@btb/content/testing';
import { createWorld, createGameSession, createInitialState } from '@btb/session';
import { expect, it } from 'vitest';
import { WorldRequest } from '../src/app/world-request';

it('remembers a focus change with identical scenery for the next crossing', () => {
  const result = loadContent(rawContent());
  if (!result.ok) throw Error('Invalid test adventure');
  const world = createWorld(result.bundle, 'test-dungeon');
  const state = createInitialState(world, {
    sessionId: 'focus',
    seed: 1,
    players: [
      { playerId: 'one', isHost: true, displayName: 'Player', characterIds: ['hero-1', 'hero-2'] },
    ],
  });
  const first = createGameSession(world, state).projectFor('one');
  const second = { ...first, you: { ...first.you, characterIds: ['hero-2', 'hero-1'] } };
  const crossing = { ...second, location: { ...second.location, id: 'roof' } };
  const requests = new WorldRequest();
  const pack = requests.begin(first, 'table')!;
  expect(requests.begin(second, 'table')).toBeUndefined();
  expect(pack.current()).toBe(true);
  expect(requests.begin(crossing, 'table')?.crossing).toBe(true);
  expect(pack.current()).toBe(false);
  expect(requests.begin(first, 'table')?.crossing).toBe(false);
});
