import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeServerMessage, encodeMessage, type ServerMessage } from '@btb/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const main = join(repoRoot, 'apps/server/src/main.ts');

const children: ChildProcess[] = [];
const dirs: string[] = [];
afterEach(() => {
  for (const child of children.splice(0)) child.kill('SIGKILL');
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Starts the real server process (`pnpm game-server`) and resolves with its port. */
function launch(dataDir: string): Promise<{ child: ChildProcess; port: number; output: string }> {
  const child = spawn(
    process.execPath,
    ['--import', 'tsx', main, '--port', '0', '--data-dir', dataDir],
    { cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  children.push(child);
  let output = '';
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Server did not start:\n${output}`)), 20_000);
    const read = (chunk: Buffer): void => {
      output += chunk.toString('utf8');
      const port = /Listening on port (\d+)/.exec(output)?.[1];
      if (port) {
        clearTimeout(timer);
        resolve({ child, port: Number(port), output });
      }
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.once('exit', (code) => reject(new Error(`Server exited with ${code}:\n${output}`)));
  });
}

/** Sends commands one at a time and returns the results the server acknowledged. */
async function play(port: number, commands: object[]): Promise<ServerMessage[]> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/play?player=player-1`);
  const inbox: ServerMessage[] = [];
  let wake: (() => void) | undefined;
  socket.on('message', (data: Buffer) => {
    const decoded = decodeServerMessage(data.toString('utf8'));
    if (decoded.success) inbox.push(decoded.data);
    wake?.();
  });
  await new Promise((resolve) => socket.once('open', resolve));
  const results: ServerMessage[] = [];
  for (const command of commands) {
    socket.send(encodeMessage({ type: 'command', command } as never));
    const id = (command as { id: string }).id;
    for (;;) {
      const found = inbox.find((m) => m.type === 'command-result' && m.commandId === id);
      if (found) {
        results.push(found);
        break;
      }
      await new Promise<void>((resolve) => (wake = resolve));
    }
  }
  const welcome = inbox.find((m) => m.type === 'welcome');
  socket.close();
  return welcome ? [welcome, ...results] : results;
}

describe('the server process killed with SIGKILL', () => {
  it('recovers every acknowledged command, and resends are answered from the ledger', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'btb-kill-'));
    dirs.push(dataDir);
    const selectGm = { id: 'k-1', type: 'SelectGameMaster', payload: { gameMasterId: 'grimble' } };
    const unknownMove = {
      id: 'k-2',
      type: 'MoveCharacter',
      payload: { characterId: 'nobody', destination: { col: 1, row: 1 } },
    };

    const first = await launch(dataDir);
    const before = await play(first.port, [selectGm, unknownMove]);
    expect(before.slice(1)).toMatchObject([
      { commandId: 'k-1', outcome: 'accepted' },
      { commandId: 'k-2', outcome: 'rejected' },
    ]);
    first.child.kill('SIGKILL');
    await new Promise((resolve) => first.child.once('exit', resolve));

    const second = await launch(dataDir);
    expect(second.output).toMatch(/Recovered session "default": 2 journal entries replayed/);
    const after = await play(second.port, [selectGm, unknownMove]);
    expect(after[0]).toMatchObject({ type: 'welcome', view: { gameMasterId: 'grimble' } });
    expect(after.slice(1)).toMatchObject([
      { commandId: 'k-1', outcome: 'accepted', replayed: true },
      { commandId: 'k-2', outcome: 'rejected', replayed: true },
    ]);
  }, 60_000);
});
