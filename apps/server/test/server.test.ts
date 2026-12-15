import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  decodeServerMessage,
  encodeMessage,
  type Command,
  type ServerMessage,
} from '@btb/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { PLAY_PATH, RecoveryError, startGameServer, type GameServer } from '../src/server';
import {
  FaultyFiles,
  fixtureContent,
  fixtureSetup,
  move,
  selectGm,
  tempSessionDir,
} from './helpers';

const content = fixtureContent();
const servers: GameServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
});

async function start(sessionDir: string, files?: FaultyFiles): Promise<GameServer> {
  const server = await startGameServer({
    content,
    sessionDir,
    newSession: fixtureSetup,
    port: 0,
    tickMs: 60_000,
    ...(files ? { openFile: files.open } : {}),
  });
  servers.push(server);
  return server;
}

/** A WebSocket client that keeps every message it receives and can wait for the next ones. */
class TestClient {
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

describe('WebSocket server', () => {
  it('welcomes players, acknowledges commands and broadcasts updates to each player', async () => {
    const server = await start(tempSessionDir());
    expect(server.opened).toMatchObject({ created: true });
    const alice = await TestClient.connect(server.port, 'host');
    const bob = await TestClient.connect(server.port, 'guest', 'http://localhost:5173');
    expect((await alice.next('welcome')).view).toBeDefined();
    await bob.next('welcome');

    alice.send(selectGm('alpha', 'gm-1'));
    expect(await alice.result('gm-1')).toMatchObject({ outcome: 'accepted' });
    expect((await bob.next('update')).view.gameMasterId).toBe('alpha');

    bob.send(move('hero-1', 3, 3, 'not-mine'));
    expect(await bob.result('not-mine')).toMatchObject({ outcome: 'rejected' });
    bob.send(move('hero-1', 3, 3, 'not-mine'));
    expect(await bob.result('not-mine')).toMatchObject({ outcome: 'rejected', replayed: true });
    await alice.close();
    await bob.close();
  });

  it('answers malformed and binary messages with an error', async () => {
    const server = await start(tempSessionDir());
    const client = await TestClient.connect(server.port, 'host');
    client.socket.send('{"type":"command"');
    expect(await client.next('error')).toMatchObject({ message: 'Malformed message.' });
    client.socket.send(Buffer.from([1, 2, 3]), { binary: true });
    expect(await client.next('error')).toMatchObject({ message: 'Messages must be text.' });
    await client.close();
  });

  it('refuses unknown players, other paths and foreign browser origins', async () => {
    const server = await start(tempSessionDir());
    await expect(TestClient.connect(server.port, 'stranger')).rejects.toThrow('HTTP 404');
    await expect(TestClient.connect(server.port, 'host', 'https://evil.example')).rejects.toThrow(
      'HTTP 403',
    );
  });

  it('serves the same state after a restart', async () => {
    const dir = tempSessionDir();
    const first = await start(dir);
    const client = await TestClient.connect(first.port, 'host');
    client.send(selectGm('beta', 'gm-1'));
    await client.result('gm-1');
    client.send(move('hero-1', 2, 1, 'blocked'));
    await client.result('blocked');
    await client.close();
    await first.close();

    const second = await start(dir);
    expect(second.opened).toEqual({ created: false, replayedEntries: 2, tornBytes: 0 });
    const again = await TestClient.connect(second.port, 'host');
    expect((await again.next('welcome')).view.gameMasterId).toBe('beta');
    again.send(move('hero-1', 2, 1, 'blocked'));
    expect(await again.result('blocked')).toMatchObject({ outcome: 'rejected', replayed: true });
    await again.close();
  });

  it('pauses the session after a journal write failure without acknowledging the change', async () => {
    const files = new FaultyFiles();
    const server = await start(tempSessionDir(), files);
    const client = await TestClient.connect(server.port, 'host');
    await client.next('welcome');
    files.failAt = 'flush';
    client.send(selectGm('alpha', 'gm-1'));
    expect(await client.result('gm-1')).toMatchObject({
      outcome: 'rejected',
      rejection: { code: 'internal-error' },
    });
    expect((await client.next('error')).message).toMatch(/paused/);
    expect(server.session.getState().gameMasterId).toBeNull();
    files.failAt = 'none';
    client.send(selectGm('alpha', 'gm-2'));
    expect(await client.result('gm-2')).toMatchObject({ rejection: { code: 'internal-error' } });
    expect(client.inbox.some((m) => m.type === 'update')).toBe(false);
    // Someone joining later still sees their view and learns why commands fail.
    const late = await TestClient.connect(server.port, 'guest');
    await late.next('welcome');
    expect((await late.next('error')).message).toMatch(/paused/);
    await late.close();
    await client.close();
  });

  it('refuses to start on a journal that fails recovery', async () => {
    const dir = tempSessionDir();
    const first = await start(dir);
    await first.close();
    const segment = readdirSync(dir).find((name) => name.startsWith('journal-'))!;
    const line = (pos: number): string => `00000000 {"journalPos":${pos}}\n`;
    writeFileSync(join(dir, segment), line(1) + line(2));
    await expect(start(dir)).rejects.toBeInstanceOf(RecoveryError);
  });
});
