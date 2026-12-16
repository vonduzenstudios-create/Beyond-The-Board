import { loadContent, type ContentBundle } from '@btb/content';
import { rawContent } from '@btb/content/testing';
import type { Command } from '@btb/protocol';
import {
  createGameSession,
  createInitialState,
  createWorld,
  type GameSession,
  type SessionSetup,
} from '../src';

export function fixtureContent(): ContentBundle {
  const result = loadContent(rawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

/**
 * Two players: "host" controls hero-1, "guest" controls hero-2. Invariants are checked after
 * every command (ADR 0017 section 3).
 */
export function fixtureSession(
  seed = 1,
  options: {
    content?: ContentBundle;
    timing?: SessionSetup['timing'];
    players?: SessionSetup['players'];
  } = {},
): GameSession {
  const world = createWorld(options.content ?? fixtureContent(), 'test-dungeon');
  const state = createInitialState(world, {
    sessionId: 'session-1',
    seed,
    ...(options.timing ? { timing: options.timing } : {}),
    players: options.players ?? [
      { playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] },
      { playerId: 'guest', displayName: 'Guest', characterIds: ['hero-2'] },
    ],
  });
  return createGameSession(world, state, [], undefined, { assertInvariants: true });
}

let counter = 0;
export function move(characterId: string, col: number, row: number): Command {
  counter += 1;
  return {
    id: `move-${counter}`,
    type: 'MoveCharacter',
    payload: { characterId, destination: { col, row } },
  };
}

export function selectGm(gameMasterId: string): Command {
  counter += 1;
  return { id: `gm-${counter}`, type: 'SelectGameMaster', payload: { gameMasterId } };
}
