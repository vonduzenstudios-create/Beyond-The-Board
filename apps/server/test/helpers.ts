import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadContent, type ContentBundle } from '@btb/content';
import { rawContent } from '@btb/content/testing';
import {
  decodeServerMessage,
  encodeMessage,
  type Command,
  type ControlMessage,
  type ServerMessage,
} from '@btb/protocol';
import { createGameSession, createInitialState, createWorld, type GameSession } from '@btb/session';
import { afterEach } from 'vitest';
import type { AppendFile } from '../src/journal';
import { openAppendFile } from '../src/journal';
import { WebSocket } from 'ws';
import { PLAY_PATH, type NewSessionSetup } from '../src/server';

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

/** A WebSocket client that keeps every message it receives and can wait for the next ones. */
export class TestClient {
  readonly inbox: ServerMessage[] = [];
  private waiters: (() => void)[] = [];

  private constructor(readonly socket: WebSocket) {
    socket.on('message', (data: Buffer) => {
      const decoded = decodeServerMessage(data.toString('utf8'));
      if (!decoded.success) throw new Error(`Invalid server message: ${data.toString('utf8')}`);
      this.inbox.push(decoded.data);
      for (const wake of this.waiters.splice(0)) wake();
    });
  }

  static connect(port: number, playerId: string, origin?: string): Promise<TestClient> {
    const socket = new WebSocket(`ws://127.0.0.1:${port}${PLAY_PATH}?player=${playerId}`, {
      ...(origin ? { origin } : {}),
    });
    const client = new TestClient(socket);
    return new Promise((resolve, reject) => {
      socket.once('open', () => resolve(client));
      socket.once('unexpected-response', (_request, response) =>
        reject(new Error(`HTTP ${response.statusCode}`)),
      );
      socket.once('error', reject);
    });
  }

  send(command: Command): void {
    this.socket.send(encodeMessage({ type: 'command', command }));
  }

  control(message: ControlMessage): void {
    this.socket.send(encodeMessage(message));
  }

  async next<T extends ServerMessage['type']>(
    type: T,
    match: (message: Extract<ServerMessage, { type: T }>) => boolean = () => true,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    for (;;) {
      const found = this.inbox.find(
        (m): m is Extract<ServerMessage, { type: T }> => m.type === type && match(m as never),
      );
      if (found) {
        this.inbox.splice(this.inbox.indexOf(found), 1);
        return found;
      }
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`No ${type} message`)), 2000);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  result(commandId: string) {
    return this.next('command-result', (m) => m.commandId === commandId);
  }

  close(): Promise<void> {
    return new Promise((resolve) => {
      this.socket.once('close', () => resolve());
      this.socket.close();
    });
  }
}
