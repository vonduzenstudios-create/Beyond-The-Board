import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadContent } from '@btb/content';
import { memorySpendStore } from '@btb/gm';
import { findLeaks, PRIVATE_CANARY, privateNeedles } from '@btb/tools/bundle-secrecy';
import { PUBLIC_CONTENT_ROOT, readAllContent, readContentFolder } from '@btb/tools/content-files';
import { afterEach, describe, expect, it } from 'vitest';
import { realClock } from '../src/gm/clock';
import { DEFAULT_GM_CONFIG_PATH, loadGmConfig } from '../src/gm/config';
import { ServerGm } from '../src/gm/runtime';
import { startGameServer, type GameServer } from '../src/server';
import { TestClient } from './helpers';

/**
 * ADR 0024 §6 and R7 on the server: the private content root (a neutral fixture carrying a
 * canary), the adventure list and the picker, and the client-build guard.
 */
const FIXTURE = fileURLToPath(new URL('../../../tools/fixtures/private-content', import.meta.url));

function merged() {
  const result = loadContent(readAllContent(PUBLIC_CONTENT_ROOT, FIXTURE));
  if (!result.ok) throw new Error(result.problems.map((p) => `${p.path}: ${p.message}`).join('\n'));
  return result.bundle;
}

const servers: GameServer[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'btb-private-'));
  dirs.push(dir);
  return dir;
}

async function start(characters: Record<string, string[]>) {
  const gmConfig = loadGmConfig(DEFAULT_GM_CONFIG_PATH);
  if (!gmConfig.ok) throw new Error(gmConfig.problems.join('\n'));
  const sessionDir = join(tempDir(), 'sessions', 'default');
  let games = 0;
  const server = await startGameServer({
    content: merged(),
    sessionDir,
    newSession: (adventureId = 'canary-vault') => ({
      adventureId,
      sessionId: `game-${(games += 1)}`,
      seed: 1,
      players: [
        {
          playerId: 'player-1',
          displayName: 'Host',
          isHost: true,
          characterIds: characters[adventureId] ?? [],
        },
      ],
    }),
    port: 0,
    tickMs: 60_000,
    gm: new ServerGm({
      config: gmConfig.config,
      spend: memorySpendStore(),
      unavailable: {},
      initialProfile: 'mock',
      clock: realClock,
      paidProvider: () => {
        throw new Error('no paid GM in tests');
      },
    }),
    log: () => undefined,
  });
  servers.push(server);
  return { server, sessionDir };
}

describe('the private content root', () => {
  it('merges with content/ and keeps its adventures apart', () => {
    const bundle = merged();
    expect([...(bundle.privateAdventures ?? [])]).toEqual(['canary-vault']);
    expect(bundle.adventures.has('proving-grounds')).toBe(true);
    expect(bundle.handouts?.get('canary-vault')?.map((handout) => handout.id)).toEqual([
      'ledger-page',
    ]);
    // Split files: placements from cast.json, rooms from locations/vault.json.
    const vault = bundle.adventures.get('canary-vault')!;
    expect(vault.placements.map((placement) => placement.entityId)).toEqual(['hero', 'keeper']);
    expect(vault.rooms).toMatchObject([{ locationId: 'vault', regionId: 'front' }]);
  });

  it('names private files as such in problems', () => {
    const raw = readContentFolder(FIXTURE, 'private');
    expect(raw.adventures.every((file) => file.path.startsWith('[private]/adventures/'))).toBe(
      true,
    );
    expect(raw.adventures.every((file) => file.origin === 'private')).toBe(true);
  });
});

describe('the adventure picker on the server (R7)', () => {
  it('lists every adventure by title only, and starts the one the host picks', async () => {
    const { server, sessionDir } = await start({
      'canary-vault': ['hero'],
      'proving-grounds': ['hero'],
    });
    const host = await TestClient.connect(server.port, 'player-1');
    const first = await host.next('welcome');
    expect(first.view.adventureId).toBe('canary-vault');
    const { info } = await host.next('server-info');
    // By title.
    expect(info.adventures).toEqual([
      { id: 'proving-grounds', title: 'Proving Grounds' },
      { id: 'canary-vault', title: 'The Canary Vault' },
    ]);
    // Nothing but the titles: no summary, primer, notes or handouts.
    expect(JSON.stringify(info)).not.toContain(PRIVATE_CANARY);
    // The private adventure's view carries no server-only text, and draws its NPC from the
    // miniature the server sends.
    expect(JSON.stringify(first.view)).not.toContain(PRIVATE_CANARY);
    const keeper = first.view.creatures.find((creature) => creature.entityId === 'keeper');
    expect(keeper?.miniature).toEqual(merged().creatures.get('canary-keeper')!.miniature);

    host.control({ type: 'new-game', adventureId: 'proving-grounds' });
    const second = await host.next('welcome');
    expect(second.view.adventureId).toBe('proving-grounds');
    expect(readdirSync(dirname(sessionDir)).some((name) => name.startsWith('default.ended-'))).toBe(
      true,
    );
    // No adventure id: the current one again.
    host.control({ type: 'new-game' });
    const third = await host.next('welcome');
    expect(third.view.adventureId).toBe('proving-grounds');
    expect(third.view.sessionId).not.toBe(second.view.sessionId);
    await host.close();
  });

  it('refuses an unknown adventure, or one it cannot host, and keeps the game', async () => {
    const { server, sessionDir } = await start({
      'canary-vault': ['hero'],
      // Not a party character in the Old Crypt: this server cannot host it.
      'proving-grounds': ['warden'],
    });
    const host = await TestClient.connect(server.port, 'player-1');
    const first = await host.next('welcome');

    host.control({ type: 'new-game', adventureId: 'no-such-thing' });
    expect((await host.next('error')).message).toBe('This server has no such adventure.');
    host.control({ type: 'new-game', adventureId: 'proving-grounds' });
    expect((await host.next('error')).message).toMatch(
      /^This server cannot start that adventure: .*warden/,
    );
    expect(server.session.getState().sessionId).toBe(first.view.sessionId);
    expect(readdirSync(dirname(sessionDir)).some((name) => name.includes('.ended-'))).toBe(false);
    await host.close();
  });
});

describe('the client build guard (pnpm check:bundle)', () => {
  it('looks for the canary and the private texts, escaped or not', () => {
    const needles = privateNeedles(readContentFolder(FIXTURE, 'private'));
    expect(needles).toContain(PRIVATE_CANARY);
    expect(needles).toContain('canary-vault');
    expect(needles).toContain('The Canary Vault');
    expect(needles).toContain('The last entry in the ledger is in a different hand.');

    const dist = tempDir();
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), '<html>clean</html>');
    writeFileSync(join(dist, 'assets', 'clean.js'), 'export const a = "public text";');
    expect(findLeaks(dist, needles)).toEqual([]);
    writeFileSync(join(dist, 'assets', 'leak.js'), `const s = "x ${PRIVATE_CANARY} y";`);
    writeFileSync(
      join(dist, 'assets', 'escaped.js'),
      JSON.stringify({ text: 'Paid in full, by order of the keeper.\n\nmore' }),
    );
    const handoutLine = 'Paid in full, by order of the keeper.';
    expect(
      findLeaks(dist, [...needles, handoutLine])
        .map((leak) => leak.file)
        .sort(),
    ).toEqual([join('assets', 'escaped.js'), join('assets', 'leak.js')]);
  });
});
