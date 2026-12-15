import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadContent, type ContentBundle } from '@btb/content';
import { rawContent } from '@btb/content/testing';
import type { Command } from '@btb/protocol';
import { createGameSession, createInitialState, createWorld, type GameSession } from '@btb/session';
import { afterEach } from 'vitest';
import type { AppendFile } from '../src/journal';
import { openAppendFile } from '../src/journal';
import type { NewSessionSetup } from '../src/server';

export function fixtureContent(): ContentBundle {
  const result = loadContent(rawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

/** Two players: "host" controls hero-1, "guest" controls hero-2, in the fixture dungeon. */
export function fixtureSetup(): NewSessionSetup {
  return {
    adventureId: 'test-dungeon',
    sessionId: 'session-1',
    seed: 1,
    players: [
      { playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] },
      { playerId: 'guest', displayName: 'Guest', characterIds: ['hero-2'] },
    ],
  };
}

export function freshSession(content = fixtureContent()): GameSession {
  const setup = fixtureSetup();
  const world = createWorld(content, setup.adventureId);
  return createGameSession(world, createInitialState(world, setup));
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A temporary session directory, removed after the test. */
export function tempSessionDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'btb-server-'));
  dirs.push(dir);
  return join(dir, 'session-1');
}

let counter = 0;
export function move(characterId: string, col: number, row: number, id?: string): Command {
  counter += 1;
  return {
    id: id ?? `move-${counter}`,
    type: 'MoveCharacter',
    payload: { characterId, destination: { col, row } },
  };
}

export function selectGm(gameMasterId: string, id = `select-${(counter += 1)}`): Command {
  return { id, type: 'SelectGameMaster', payload: { gameMasterId } };
}

export type CrashPoint = 'none' | 'append' | 'flush';

/**
 * A journal file whose next append or flush can be made to fail, standing in for a crash or a
 * storage error at that point. Bytes written but not flushed survive a process crash (they are in
 * the OS cache) and may not survive a power loss; tests cut the file back to model the latter.
 */
export class FaultyFiles {
  failAt: CrashPoint = 'none';
  readonly opened: string[] = [];

  open = (path: string): AppendFile => {
    const real = openAppendFile(path);
    this.opened.push(path);
    return {
      append: (bytes) => {
        if (this.failAt === 'append') throw new Error('injected: append failed');
        real.append(bytes);
      },
      flush: () => {
        if (this.failAt === 'flush') throw new Error('injected: flush failed');
        real.flush();
      },
      close: () => real.close(),
    };
  };
}
