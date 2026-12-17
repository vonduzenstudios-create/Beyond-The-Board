import { existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadContent, type ContentBundle } from '@btb/content';
import { memorySpendStore } from '@btb/gm';
import { findLeaks, PRIVATE_CANARY, privateNeedles, unpublished } from '@btb/tools/bundle-secrecy';
import { PUBLIC_CONTENT_ROOT, readAllContent, readContentFolder } from '@btb/tools/content-files';
import type { PlayerSetup } from '@btb/session';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { realClock } from '../src/gm/clock';
import { DEFAULT_GM_CONFIG_PATH, loadGmConfig } from '../src/gm/config';
import { ServerGm } from '../src/gm/runtime';
import { playersFor, unplayableReason } from '../src/players';
import { SetupError, startGameServer, type GameServer } from '../src/server';
import { TestClient } from './helpers';

/**
 * ADR 0024 §6 and R7 on the server: the private content root (a neutral fixture carrying a
 * canary), the adventure list and the picker, and the client-build guard.
 */
const FIXTURE = fileURLToPath(new URL('../../../tools/fixtures/private-content', import.meta.url));

function merged(): ContentBundle {
  const result = loadContent(readAllContent(PUBLIC_CONTENT_ROOT, FIXTURE));
  if (!result.ok) throw new Error(result.problems.map((p) => `${p.path}: ${p.message}`).join('\n'));
  return result.bundle;
}

/**
 * The fixture root plus two variants of its vault: one whose only character is an NPC (nobody
 * can play it) and one whose party character is not called "hero".
 */
function withVariants(): ContentBundle {
  const raw = readAllContent(PUBLIC_CONTENT_ROOT, FIXTURE);
  const vault = raw.adventures.filter((file) => file.path.includes('/canary-vault/'));
  const variant = (id: string, title: string, party: (entityId: string) => object) =>
    vault.map((file) => {
      const path = file.path.replace('/canary-vault/', `/${id}/`);
      const data = file.data as Record<string, unknown>;
      if (path.endsWith('adventure.json')) return { ...file, path, data: { ...data, id, title } };
      if (path.endsWith('cast.json')) {
        const placements = (data['placements'] as Record<string, unknown>[]).map((placement) =>
          placement['entityId'] === 'hero' ? { ...placement, ...party('hero') } : placement,
        );
        return { ...file, path, data: { placements } };
      }
      return { ...file, path };
    });
  const result = loadContent({
    ...raw,
    adventures: [
      ...raw.adventures,
      ...variant('npc-only', 'Nobody Home', () => ({ faction: 'neutral' })),
      ...variant('scout-vault', 'The Canary Vault (scout)', () => ({ entityId: 'scout' })),
    ],
  });
  if (!result.ok) throw new Error(result.problems.map((p) => `${p.path}: ${p.message}`).join('\n'));
  return result.bundle;
}

const HOST: PlayerSetup = {
  playerId: 'player-1',
  displayName: 'Host',
  isHost: true,
  characterIds: [],
};

const REFUSAL =
  'This server cannot start that adventure with its players. The reason is in the server console.';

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

/**
 * A server as `pnpm game-server` sets it up: players from `--player` specs (a host with none
 * plays the party), unless a test supplies its own players per adventure.
 */
async function start(
  options: {
    content?: ContentBundle;
    first?: string;
    players?: (adventureId: string) => PlayerSetup[];
    sessionDir?: string;
    reset?: boolean;
  } = {},
) {
  const content = options.content ?? withVariants();
  const gmConfig = loadGmConfig(DEFAULT_GM_CONFIG_PATH);
  if (!gmConfig.ok) throw new Error(gmConfig.problems.join('\n'));
  const sessionDir = options.sessionDir ?? join(tempDir(), 'sessions', 'default');
  let games = 0;
  const server = await startGameServer({
    ...(options.reset ? { reset: true } : {}),
    content,
    sessionDir,
    newSession: (adventureId = options.first ?? 'canary-vault') => ({
      adventureId,
      sessionId: `game-${Date.now().toString(36)}-${(games += 1)}`,
      seed: 1,
      players:
        options.players?.(adventureId) ?? playersFor(content.adventures.get(adventureId)!, [HOST]),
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

/** After a refusal: no new welcome, the same session, nothing set aside. */
async function expectGameKept(
  host: TestClient,
  server: GameServer,
  sessionDir: string,
  sessionId: string,
): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(host.inbox.some((message) => message.type === 'welcome')).toBe(false);
  expect(server.session.getState().sessionId).toBe(sessionId);
  expect(readdirSync(dirname(sessionDir)).some((name) => name.includes('.ended-'))).toBe(false);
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
  it('lists every playable adventure by title only, and starts the one the host picks', async () => {
    const { server, sessionDir } = await start();
    const host = await TestClient.connect(server.port, 'player-1');
    const first = await host.next('welcome');
    expect(first.view.adventureId).toBe('canary-vault');
    const { info } = await host.next('server-info');
    // By title; the adventure nobody can play is left out.
    expect(info.adventures).toEqual([
      { id: 'proving-grounds', title: 'Proving Grounds' },
      { id: 'canary-vault', title: 'The Canary Vault' },
      { id: 'scout-vault', title: 'The Canary Vault (scout)' },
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

  it('plays a party character whatever its id', async () => {
    const { server } = await start();
    const host = await TestClient.connect(server.port, 'player-1');
    await host.next('welcome');
    host.control({ type: 'new-game', adventureId: 'scout-vault' });
    const view = (await host.next('welcome')).view;
    expect(view.adventureId).toBe('scout-vault');
    expect(view.you.characterIds).toEqual(['scout']);
    await host.close();
  });

  it('refuses an unknown adventure, or one nobody can play, and keeps the game', async () => {
    const { server, sessionDir } = await start();
    const host = await TestClient.connect(server.port, 'player-1');
    const first = await host.next('welcome');
    for (const adventureId of ['no-such-thing', 'npc-only']) {
      host.control({ type: 'new-game', adventureId });
      expect((await host.next('error')).message).toBe('This server has no such adventure.');
    }
    await expectGameKept(host, server, sessionDir, first.view.sessionId);
    await host.close();
  });

  it('refuses a setup that gives nobody a character, keeping observers valid otherwise', async () => {
    const guest: PlayerSetup = { playerId: 'guest', displayName: 'Guest', characterIds: [] };
    const { server, sessionDir } = await start({
      first: 'proving-grounds',
      // An observer beside the host is fine; a game where nobody plays is not.
      players: (adventureId) =>
        adventureId === 'canary-vault'
          ? [HOST, guest]
          : [{ ...HOST, characterIds: ['hero'] }, guest],
    });
    const host = await TestClient.connect(server.port, 'player-1');
    const first = await host.next('welcome');
    expect(first.view.players.map((player) => player.playerId)).toEqual(['guest', 'player-1']);
    host.control({ type: 'new-game', adventureId: 'canary-vault' });
    expect((await host.next('error')).message).toBe(REFUSAL);
    await expectGameKept(host, server, sessionDir, first.view.sessionId);
    await host.close();
  });

  it('never tells the host why setup failed: ids, factions and private text stay on the server', async () => {
    const errors: unknown[][] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...args) => {
      errors.push(args);
    });
    try {
      const { server, sessionDir } = await start({
        first: 'proving-grounds',
        players: (adventureId) => {
          if (adventureId === 'scout-vault') {
            throw new Error(`setup failed near ${PRIVATE_CANARY}`);
          }
          // In the vault, "keeper" is an NPC the party has not met: setup names it and its faction.
          return [
            {
              ...HOST,
              characterIds: adventureId === 'canary-vault' ? ['hero', 'keeper'] : ['hero'],
            },
          ];
        },
      });
      const host = await TestClient.connect(server.port, 'player-1');
      const first = await host.next('welcome');
      for (const adventureId of ['canary-vault', 'scout-vault']) {
        host.control({ type: 'new-game', adventureId });
        const refusal = await host.next('error');
        expect(refusal.message).toBe(REFUSAL);
        expect(JSON.stringify(refusal)).not.toMatch(/keeper|neutral|party character|CANARY/i);
      }
      await expectGameKept(host, server, sessionDir, first.view.sessionId);
      await host.close();
      // The owner still finds the reason in the server console.
      const logged = errors.map((args) => args.map(String).join(' ')).join('\n');
      expect(logged).toContain('keeper');
      expect(logged).toContain(PRIVATE_CANARY);
    } finally {
      spy.mockRestore();
    }
  });

  it('assigns players as the command line does', () => {
    const content = withVariants();
    const vault = content.adventures.get('canary-vault')!;
    expect(playersFor(vault, [HOST])[0]?.characterIds).toEqual(['hero']);
    expect(playersFor(content.adventures.get('scout-vault')!, [HOST])[0]?.characterIds).toEqual([
      'scout',
    ]);
    const npcOnly = content.adventures.get('npc-only')!;
    expect(unplayableReason(npcOnly, playersFor(npcOnly, [HOST]))).toMatch(/no party characters/);
    expect(unplayableReason(vault, [HOST])).toMatch(/no player controls a party character/);
    expect(unplayableReason(vault, playersFor(vault, [HOST]))).toBeUndefined();
  });
});

describe('starting the server (R7 review)', () => {
  const scoutHost = (): PlayerSetup[] => [{ ...HOST, characterIds: ['scout'] }];
  const aside = (sessionDir: string) =>
    readdirSync(dirname(sessionDir)).filter((name) => name !== 'default');

  /** A saved scout-vault game, as `--adventure scout-vault --player player-1:scout` leaves it. */
  async function savedScoutGame(): Promise<{ sessionDir: string; sessionId: string }> {
    const { server, sessionDir } = await start({ first: 'scout-vault', players: scoutHost });
    const sessionId = server.session.getState().sessionId;
    await server.close();
    return { sessionDir, sessionId };
  }

  it('recovers a saved game with its own adventure and controllers, whatever the default', async () => {
    const { sessionDir, sessionId } = await savedScoutGame();
    // Same player, no --adventure: the default (the Old Crypt) has no "scout", and is not used.
    const { server } = await start({ sessionDir, first: 'proving-grounds', players: scoutHost });
    expect(server.opened.created).toBe(false);
    expect(server.session.getState()).toMatchObject({ sessionId, adventureId: 'scout-vault' });
    expect(server.session.getState().players['player-1']?.characterIds).toEqual(['scout']);
  });

  it('refuses a reset it cannot set up, leaving the saved game in place', async () => {
    const { sessionDir, sessionId } = await savedScoutGame();
    const attempts: Parameters<typeof start>[0][] = [
      // An adventure nobody can play.
      { first: 'npc-only' },
      // A bad assignment beside a valid one.
      { first: 'canary-vault', players: () => [{ ...HOST, characterIds: ['hero', 'keeper'] }] },
      // An adventure the server does not have.
      { first: 'no-such-thing', players: scoutHost },
    ];
    for (const attempt of attempts) {
      await expect(start({ ...attempt, sessionDir, reset: true })).rejects.toBeInstanceOf(
        SetupError,
      );
      expect(aside(sessionDir)).toEqual([]);
    }
    const { server } = await start({ sessionDir, players: scoutHost });
    expect(server.opened.created).toBe(false);
    expect(server.session.getState().sessionId).toBe(sessionId);
  });

  it('resets to a playable game, setting the old one aside', async () => {
    const { sessionDir, sessionId } = await savedScoutGame();
    const { server } = await start({ sessionDir, first: 'canary-vault', reset: true });
    expect(server.opened.created).toBe(true);
    expect(server.session.getState().adventureId).toBe('canary-vault');
    expect(server.session.getState().sessionId).not.toBe(sessionId);
    expect(aside(sessionDir)).toEqual([expect.stringMatching(/^default\.reset-/)]);
  });

  it('refuses to create a first game nobody can play, writing nothing', async () => {
    const sessionDir = join(tempDir(), 'sessions', 'default');
    await expect(start({ sessionDir, first: 'npc-only' })).rejects.toBeInstanceOf(SetupError);
    expect(existsSync(sessionDir)).toBe(false);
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

it('keeps checking unpublished adventures and creatures alongside the Pages release', () => {
  const raw = readContentFolder(FIXTURE, 'private');
  const example = (path: string) => ({
    path: '[private]/' + path,
    origin: 'private' as const,
    data: { title: path },
  });
  const filtered = unpublished({
    ...raw,
    adventures: [
      ...raw.adventures,
      example('adventures/ratcatcher/adventure.json'),
      example('adventures/ratcatcher-two/adventure.json'),
    ],
    creatures: [example('creatures/bernard.json'), example('creatures/new.json')],
  });
  expect(filtered.adventures).toHaveLength(raw.adventures.length + 1);
  expect(filtered.adventures.at(-1)?.path).toContain('ratcatcher-two');
  expect(filtered.creatures).toEqual([example('creatures/new.json')]);
  expect(privateNeedles(filtered)).toContain(PRIVATE_CANARY);
});
