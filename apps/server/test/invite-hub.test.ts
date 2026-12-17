import { once } from 'node:events';
import { afterEach, it, expect, vi } from 'vitest';
import { WebSocket } from 'ws';
import { encodeMessage, decodeServerMessage } from '@btb/protocol';
import { ServerGm } from '../src/gm/runtime';
import { DEFAULT_GM_CONFIG_PATH, loadGmConfig } from '../src/gm/config';
import { realClock } from '../src/gm/clock';
import { MockGmProvider, memorySpendStore, SpendLedger, SpendLimitsSchema } from '@btb/gm';
import { InviteHub, inviteSpend, makeInviteKey, playLink, PAGES_ORIGIN } from '../src/invite-hub';
import { startGameServer, type GameServer } from '../src/server';
import { fixtureContent, fixtureSetup, tempSessionDir, selectGm } from './helpers';

const games: GameServer[] = [];
const sockets: WebSocket[] = [];
const hub = new InviteHub();
afterEach(async () => {
  for (const client of sockets.splice(0)) client.terminate();
  for (const game of games.splice(0)) await game.close();
  await hub.close();
});
function join(key: string, origin = PAGES_ORIGIN, player = 'player-1') {
  const socket = new WebSocket(
    'ws://127.0.0.1:' + hub.port + '/play?player=' + player,
    ['btb-v1', key],
    { origin },
  );
  sockets.push(socket);
  return socket;
}
async function start(key: string, id: string, sessionDir: string, gm?: ServerGm) {
  const fixture = fixtureSetup();
  const game = await startGameServer({
    port: 0,
    ...(gm ? { gm } : {}),
    content: fixtureContent(),
    sessionDir,
    allowOrigin: (o) => o === PAGES_ORIGIN,
    newSession: () => ({
      ...fixture,
      sessionId: id,
      players: [
        {
          playerId: 'player-1',
          displayName: 'Player',
          characterIds: ['hero-1', 'hero-2'],
          isHost: true,
        },
      ],
    }),
    invitation: { key, hub, adventureId: fixture.adventureId },
  });
  games.push(game);
  return game;
}
async function welcome(socket: WebSocket) {
  const [raw] = (await once(socket, 'message')) as [Buffer];
  const msg = decodeServerMessage(raw.toString());
  if (!msg.success || msg.data.type !== 'welcome') throw new Error('Missing welcome');
  return msg.data.view;
}
it('isolates saves and commands, rejects an uninvited origin and rotates links on restart', async () => {
  await hub.listen();
  const one = makeInviteKey(),
    two = makeInviteKey();
  const dir = tempSessionDir();
  const a = await start(one, 'a', dir);
  const b = await start(two, 'b', tempSessionDir());
  const link = new URL(playLink('wss://test.invalid', two));
  expect(link.search).not.toContain(two);
  expect(link.hash).toBe('#btb=' + two);
  for (const rejected of [
    () => join(makeInviteKey()),
    () => join(one, 'https://wrong.invalid'),
    () => join(one, PAGES_ORIGIN, 'guest'),
  ]) {
    const [err] = (await once(rejected(), 'error')) as [Error];
    expect(err.message).toContain('403');
  }
  const c = join(one);
  expect((await welcome(c)).sessionId).toBe('a');
  expect(c.protocol).toBe('btb-v1');
  expect((await welcome(join(two))).sessionId).toBe('b');
  c.send(encodeMessage({ type: 'command', command: selectGm('alpha') }));
  await once(c, 'message');
  expect(a.session.projectFor('player-1').gameMasterId).toBe('alpha');
  expect(b.session.projectFor('player-1').gameMasterId).toBeNull();
  expect((await welcome(join(two))).gameMasterId).toBeNull();
  await a.close();
  const [err] = (await once(join(one), 'error')) as [Error];
  expect(err.message).toContain('403');
  await expect(
    startGameServer({
      port: 0,
      content: fixtureContent(),
      sessionDir: dir,
      newSession: fixtureSetup,
      invitation: { hub, key: makeInviteKey(), adventureId: 'wrong' },
    }),
  ).rejects.toThrow('different adventure');
  const fresh = makeInviteKey();
  await start(fresh, 'ignored', dir);
  expect((await welcome(join(fresh))).gameMasterId).toBe('alpha');
  const response = await fetch('http://127.0.0.1:' + hub.port + '/world/test/world.json', {
    headers: { Origin: PAGES_ORIGIN },
  });
  expect(response.status).toBe(404);
});

it('waits for an invited player before recovery or retry and settles in-flight work once', async () => {
  await hub.listen();
  const dir = tempSessionDir();
  const key = makeInviteKey();
  const first = await start(key, 'saved', dir);
  const owner = join(key);
  await welcome(owner);
  owner.send(encodeMessage({ type: 'command', command: selectGm('alpha') }));
  await vi.waitFor(() => expect(first.session.projectFor('player-1').gameMasterId).toBe('alpha'));
  owner.send(
    encodeMessage({
      type: 'command',
      command: {
        id: 'listen',
        type: 'DeclareIntent',
        payload: { actorId: 'hero-1', intentType: 'improvise', targetIds: [], text: 'I listen.' },
      },
    }),
  );
  await vi.waitFor(() => expect(first.session.getState().attention).not.toBeNull());
  await first.close();

  const loaded = loadGmConfig(DEFAULT_GM_CONFIG_PATH);
  if (!loaded.ok) throw Error('Test configuration invalid');
  const spend = memorySpendStore();
  const provider = new MockGmProvider();
  let finish!: () => void;
  const held = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const original = provider.adjudicate.bind(provider);
  const calls = vi.spyOn(provider, 'adjudicate').mockImplementationOnce(async (context) => {
    await held;
    // One recorded but unusable response. Retrying is a separate billable stage.
    return { ...(await original(context)), output: {} };
  });
  const gm = new ServerGm({
    config: loaded.config,
    spend,
    clock: realClock,
    unavailable: {},
    initialProfile: 'haiku',
    paidProvider: () => provider,
    log: () => {},
  });
  const next = makeInviteKey();
  await start(next, 'ignored', dir, gm);
  await gm.idle();
  expect(calls).not.toHaveBeenCalled();
  expect(spend.entries()).toHaveLength(0);
  const player = join(next);
  await welcome(player);
  await vi.waitFor(() => expect(calls).toHaveBeenCalledTimes(1));
  const closed = once(player, 'close');
  player.close();
  await closed;
  finish();
  await gm.idle();
  expect(calls).toHaveBeenCalledTimes(1);
  expect(spend.entries().map((e) => e.kind)).toEqual(['reserve', 'settle']);
  await welcome(join(next));
  await gm.idle();
  expect(calls).toHaveBeenCalledTimes(2);
  expect(spend.entries().map((e) => e.kind)).toEqual(['reserve', 'settle', 'reserve', 'settle']);
});

it('sends only this game’s figures to a guest', () => {
  const spend = inviteSpend({
    dayUsd: 3,
    monthUsd: 9,
    sessionUsd: 0.12,
    unknownUsd: 1,
    monthlyLimitUsd: 40,
    dailyLimitUsd: 5,
    sessionLimitUsd: 2,
    warnings: ['host account warning'],
  });
  expect(spend).toEqual({ sessionOnly: true, sessionUsd: 0.12, sessionLimitUsd: 2, warnings: [] });
});

it('applies reservations, releases and the round cap across independent GMs', () => {
  const store = memorySpendStore();
  const limits = SpendLimitsSchema.parse({
    round: { usd: 0.3, since: '2026-01-01T00:00:00Z' },
    concurrentRequests: 2,
  });
  const player = (id: string) =>
    new SpendLedger(store, limits, id, () => Date.parse('2026-12-01T12:00:00Z'));
  const a = player('a'),
    b = player('b'),
    owner = player('owner');
  const hold = a.reserve('one', 'test', 0.2);
  if (!hold.ok) throw new Error('Reservation failed');
  expect(b.reserve('two', 'test', 0.2).ok).toBe(false);
  expect(b.totals().sessionUsd).toBe(0);
  a.release(hold.id);
  expect(b.reserve('two', 'test', 0.2).ok).toBe(true);
  expect(a.reserve('three', 'test', 0.2).ok).toBe(false);
  expect(owner.totals().roundUsd).toBeCloseTo(0.2);
  expect(owner.totals().openRequests).toBe(1);
});
