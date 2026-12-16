import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { MockGmProvider, memorySpendStore } from '@btb/gm';
import { afterEach, describe, expect, it } from 'vitest';
import { realClock } from '../../src/gm/clock';
import { DEFAULT_GM_CONFIG_PATH, loadGmConfig, modelPricing } from '../../src/gm/config';
import { ServerGm } from '../../src/gm/runtime';
import { startGameServer, type GameServer } from '../../src/server';
import { fixtureContent, fixtureSetup, selectGm, TestClient } from '../helpers';

const loaded = loadGmConfig(DEFAULT_GM_CONFIG_PATH);
if (!loaded.ok) throw new Error(loaded.problems.join('\n'));
const config = loaded.config;
const content = fixtureContent();

const servers: GameServer[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A server whose paid profiles are stood in for by the free mock (no Claude API in tests). */
async function start(): Promise<{ server: GameServer; gm: ServerGm; sessionDir: string }> {
  const root = mkdtempSync(join(tmpdir(), 'btb-server-gm-'));
  dirs.push(root);
  const sessionDir = join(root, 'sessions', 'default');
  let games = 0;
  const gm = new ServerGm({
    config,
    spend: memorySpendStore(),
    unavailable: { sonnet: 'the server was started without --live' },
    initialProfile: 'mock',
    clock: realClock,
    paidProvider: (_id, profile) => new MockGmProvider({ pricing: modelPricing(profile) }),
  });
  const server = await startGameServer({
    content,
    sessionDir,
    newSession: () => ({ ...fixtureSetup(), sessionId: `game-${(games += 1)}` }),
    port: 0,
    tickMs: 60_000,
    gm,
    log: () => undefined,
  });
  servers.push(server);
  return { server, gm, sessionDir };
}

describe('GM on the game server', () => {
  it('tells players which model the GM uses and what is available', async () => {
    const { server } = await start();
    const host = await TestClient.connect(server.port, 'host');
    await host.next('welcome');
    const { info } = await host.next('server-info');
    expect(info.gm).toMatchObject({ profile: 'mock', paid: false });
    expect(info.gm.choices.map((c) => c.profile)).toEqual(['mock', 'haiku', 'sonnet']);
    expect(info.gm.choices.find((c) => c.profile === 'sonnet')?.unavailable).toMatch(/--live/);
    expect(info.spend).toMatchObject({ dailyLimitUsd: config.limits.dailyUsd, dayUsd: 0 });
    await host.close();
  });

  it('offers only the models a playtest round names, and refuses to start on another', () => {
    const round = {
      ...config,
      limits: {
        ...config.limits,
        round: { usd: 2, since: '2026-12-16T22:00:00Z', models: ['claude-haiku-5-5'] },
      },
    };
    const options = {
      config: round,
      spend: memorySpendStore(),
      unavailable: {},
      clock: realClock,
      paidProvider: (_id: string, profile: Parameters<typeof modelPricing>[0]) =>
        new MockGmProvider({ pricing: modelPricing(profile) }),
    };
    const gm = new ServerGm({ ...options, initialProfile: 'haiku' });
    const choices = gm.info().gm.choices;
    expect(choices.find((c) => c.profile === 'haiku')?.unavailable).toBeUndefined();
    expect(choices.find((c) => c.profile === 'mock')?.unavailable).toBeUndefined();
    expect(choices.find((c) => c.profile === 'sonnet')?.unavailable).toBe(
      'not part of the current playtest round',
    );
    expect(() => new ServerGm({ ...options, initialProfile: 'sonnet' })).toThrow(
      /not part of the current playtest round/,
    );
  });

  it('keeps the free mock GM playable under a paid-only round, spending nothing', async () => {
    const root = mkdtempSync(join(tmpdir(), 'btb-server-round-'));
    dirs.push(root);
    const spend = memorySpendStore();
    const gm = new ServerGm({
      config: {
        ...config,
        profiles: {
          ...config.profiles,
          mock: { provider: 'mock', label: 'Mock', latency: 'instant' },
        },
        limits: {
          ...config.limits,
          round: { usd: 2, since: '2026-01-01T00:00:00Z', models: ['claude-haiku-5-5'] },
        },
      },
      spend,
      unavailable: {},
      initialProfile: 'mock',
      clock: realClock,
      paidProvider: (_id, profile) => new MockGmProvider({ pricing: modelPricing(profile) }),
    });
    const server = await startGameServer({
      content,
      sessionDir: join(root, 'sessions', 'default'),
      newSession: () => ({ ...fixtureSetup(), sessionId: 'round-game' }),
      port: 0,
      tickMs: 20,
      gm,
      log: () => undefined,
    });
    servers.push(server);
    const host = await TestClient.connect(server.port, 'host');
    await host.next('welcome');
    host.send(selectGm('alpha', 'gm-1'));
    expect(await host.result('gm-1')).toMatchObject({ outcome: 'accepted' });
    host.send({
      id: 'listen',
      type: 'DeclareIntent',
      payload: { actorId: 'hero-1', intentType: 'improvise', targetIds: [], text: 'I listen.' },
    });
    expect(await host.result('listen')).toMatchObject({ outcome: 'accepted' });
    // A real ruling and its narration, from the mock.
    // The mock asks for a roll; a virtual roll from the session, then the narration.
    const requested = await host.next('update', (m) =>
      m.events.some((event) => event.type === 'RollRequested'),
    );
    const roll = requested.events.find((event) => event.type === 'RollRequested');
    if (roll?.type !== 'RollRequested') throw new Error('No roll requested');
    const adjudicationId = roll.payload.adjudicationId;
    host.send({
      id: 'roll',
      type: 'RollCheck',
      payload: { adjudicationId, input: { method: 'virtual' } },
    });
    expect(await host.result('roll')).toMatchObject({ outcome: 'accepted' });
    const done = await host.next('narration', (m) => m.done);
    expect(done.adjudicationId).toBeGreaterThan(0);
    const reserved = spend.entries().filter((entry) => entry.kind === 'reserve');
    expect(reserved.map((entry) => (entry.kind === 'reserve' ? entry.stage : ''))).toEqual([
      'adjudication',
      'interpret-and-narrate',
    ]);
    expect(reserved.every((entry) => entry.kind === 'reserve' && entry.maxUsd === 0)).toBe(true);
    expect(gm.ledger.totals()).toMatchObject({ roundUsd: 0, monthUsd: 0, unknownUsd: 0 });
    // Sonnet stays out of the round.
    host.control({ type: 'select-gm-model', profile: 'sonnet' });
    expect((await host.next('error')).message).toMatch(/cannot be used/);
    expect(gm.profile).toBe('mock');
    await host.close();
  });

  it('lets the host switch models, and tells every player', async () => {
    const { server, gm } = await start();
    const host = await TestClient.connect(server.port, 'host');
    const guest = await TestClient.connect(server.port, 'guest');
    await host.next('server-info');
    await guest.next('server-info');

    guest.control({ type: 'select-gm-model', profile: 'haiku' });
    expect((await guest.next('error')).message).toMatch(/Only the host/);

    host.control({ type: 'select-gm-model', profile: 'sonnet' });
    expect((await host.next('error')).message).toMatch(/cannot be used/);
    // The picker is put back on the model in use.
    expect((await host.next('server-info')).info.gm.profile).toBe('mock');

    host.control({ type: 'select-gm-model', profile: 'haiku' });
    expect(
      (await guest.next('server-info', (m) => m.info.gm.profile === 'haiku')).info.gm,
    ).toMatchObject({ paid: true, model: 'mock' });
    expect(gm.profile).toBe('haiku');
    await host.close();
    await guest.close();
  });

  it('starts a new game for everyone and keeps the old one aside', async () => {
    const { server, sessionDir } = await start();
    const host = await TestClient.connect(server.port, 'host');
    const first = await host.next('welcome');
    host.send(selectGm('alpha', 'gm-1'));
    expect(await host.result('gm-1')).toMatchObject({ outcome: 'accepted' });

    host.control({ type: 'new-game' });
    const second = await host.next('welcome');
    expect(second.view.sessionId).not.toBe(first.view.sessionId);
    expect(second.view.gameMasterId).toBeNull();
    expect(existsSync(sessionDir)).toBe(true);
    expect(readdirSync(dirname(sessionDir)).some((name) => name.startsWith('default.ended-'))).toBe(
      true,
    );
    await host.close();
  });
});
