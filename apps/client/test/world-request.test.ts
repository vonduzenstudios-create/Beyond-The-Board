import { loadContent } from '@btb/content';
import { rawContent } from '@btb/content/testing';
import { createWorld, createGameSession, createInitialState } from '@btb/session';
import { expect, it, vi } from 'vitest';
import { WorldRequest } from '../src/app/world-request';

function opening() {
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
  return { first, second, crossing };
}

it('disposes only uninstalled responses that missed their projection (#779)', () => {
  const { first, second, crossing } = opening();
  const requests = new WorldRequest();
  const pack = (locationId = first.location.id) => ({ manifest: { locationId }, dispose: vi.fn() });
  const accepted = pack();
  const initial = requests.begin(first, 'first')!;
  expect(requests.begin(second, 'first')).toBeUndefined();
  expect(initial.keepOrDispose(accepted)).toBe(true);
  const away = requests.begin(crossing, 'first')!;
  const back = requests.begin(first, 'first')!;
  const stale = pack('roof');
  expect(away.keepOrDispose(stale)).toBe(false);
  expect(stale.dispose).toHaveBeenCalledTimes(1);
  const mismatch = pack('other');
  expect(back.keepOrDispose(mismatch)).toBe(false);
  expect(mismatch.dispose).toHaveBeenCalledTimes(1);
  const rotated = requests.begin(first, 'second')!;
  const changed = pack();
  requests.begin(first, 'third');
  expect(rotated.keepOrDispose(changed)).toBe(false);
  expect(changed.dispose).toHaveBeenCalledTimes(1);
  const revoked = requests.begin(first, 'fourth')!;
  requests.begin(first, undefined);
  const late = pack();
  expect(revoked.keepOrDispose(late)).toBe(false);
  expect(late.dispose).toHaveBeenCalledTimes(1);
  expect(accepted.dispose).not.toHaveBeenCalled();
});

it('remembers a focus change with identical scenery for the next crossing', () => {
  const { first, second, crossing } = opening();
  const requests = new WorldRequest();
  const pack = requests.begin(first, 'table')!;
  expect(requests.begin(second, 'table')).toBeUndefined();
  expect(pack.current()).toBe(true);
  expect(requests.begin(crossing, 'table')?.crossing).toBe(true);
  expect(pack.current()).toBe(false);
  expect(requests.begin(first, 'table')?.crossing).toBe(false);
});
