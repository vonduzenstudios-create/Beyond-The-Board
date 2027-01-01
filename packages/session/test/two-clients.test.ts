import { createSeededRng, randomInt, rngStateFromSeed } from '@btb/core';
import {
  decodeServerMessage,
  encodeMessage,
  type Command,
  type PlayerView,
  type ServerMessage,
} from '@btb/protocol';
import { describe, expect, it } from 'vitest';
import {
  createSessionHost,
  checkInvariants,
  createSaveFile,
  restoreSession,
  type GameSession,
} from '../src';
import { fixtureSession, move, selectGm } from './helpers';

/**
 * Early multiplayer check (owner amendment): two simulated clients against one authoritative
 * session through the real wire codec. No networking, matchmaking or accounts involved.
 */
class SimulatedClient {
  readonly inbox: ServerMessage[] = [];
  readonly raw: string[] = [];
  view: PlayerView | undefined;
  receive = (raw: string): void => {
    this.raw.push(raw);
    const decoded = decodeServerMessage(raw);
    if (!decoded.success) throw new Error(`Client received an invalid message: ${raw}`);
    this.inbox.push(decoded.data);
    if (decoded.data.type === 'welcome' || decoded.data.type === 'update')
      this.view = decoded.data.view;
  };
  last(): ServerMessage | undefined {
    return this.inbox.at(-1);
  }
  ofType<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }>[] {
    return this.inbox.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
  }
}

function setup() {
  const session = fixtureSession(31337);
  const internalErrors: unknown[] = [];
  const host = createSessionHost(session, {
    onInternalError: (error) => internalErrors.push(error),
  });
  const alice = new SimulatedClient();
  const bob = new SimulatedClient();
  const aliceConnection = host.connect('host', alice.receive);
  const bobConnection = host.connect('guest', bob.receive);
  const send = (connection: { receive(raw: string): void }, command: Command): void =>
    connection.receive(encodeMessage({ type: 'command', command }));
  return { session, alice, bob, aliceConnection, bobConnection, send, internalErrors };
}

const shared = (view: PlayerView | undefined) => {
  if (!view) return undefined;
  const { you: _you, ...rest } = view;
  return rest;
};

describe('two clients, one authoritative session', () => {
  it('gives each client its own view on connect', () => {
    const { alice, bob } = setup();
    expect(alice.view?.you.playerId).toBe('host');
    expect(bob.view?.you.playerId).toBe('guest');
    expect(alice.view?.you.isHost).toBe(true);
    expect(bob.view?.you.isHost).toBe(false);
    expect(shared(alice.view)).toEqual(shared(bob.view));
  });

  it('broadcasts accepted commands to every client and keeps views in sync', () => {
    const { alice, bob, aliceConnection, send } = setup();
    send(aliceConnection, move('hero-1', 5, 2));
    expect(alice.ofType('command-result').at(-1)?.outcome).toBe('accepted');
    for (const client of [alice, bob]) {
      const update = client.ofType('update').at(-1);
      expect(update?.events.map((e) => e.type)).toEqual(['CreatureMoved', 'RegionsRevealed']);
      expect(client.view?.creatures.map((c) => c.entityId)).toContain('goblin');
    }
    expect(shared(alice.view)).toEqual(shared(bob.view));
  });

  it('sends a rejection only to the client that issued the command', () => {
    const { alice, bob, bobConnection, send } = setup();
    const aliceBefore = alice.inbox.length;
    send(bobConnection, move('hero-1', 3, 3));
    expect(bob.last()).toMatchObject({
      type: 'command-result',
      outcome: 'rejected',
      rejection: { code: 'not-authorized' },
    });
    expect(alice.inbox.length).toBe(aliceBefore);
    send(bobConnection, selectGm('alpha'));
    expect(bob.last()).toMatchObject({
      outcome: 'rejected',
      rejection: { code: 'not-authorized' },
    });
  });

  it('resolves simultaneous conflicting commands deterministically', () => {
    const { alice, bob, aliceConnection, bobConnection, send } = setup();
    // Both players race their characters to the same square in the same tick.
    send(aliceConnection, move('hero-1', 3, 3));
    send(bobConnection, move('hero-2', 3, 3));
    expect(alice.ofType('command-result').at(-1)?.outcome).toBe('accepted');
    expect(bob.ofType('command-result').at(-1)).toMatchObject({
      outcome: 'rejected',
      rejection: { code: 'occupied' },
    });
    // Independent commands from both players in the same tick both succeed.
    send(aliceConnection, move('hero-1', 4, 1));
    send(bobConnection, move('hero-2', 3, 3));
    expect(bob.ofType('command-result').at(-1)?.outcome).toBe('accepted');
    expect(shared(alice.view)).toEqual(shared(bob.view));
    expect(alice.view?.seq).toBe(bob.view?.seq);
  });

  it('never sends hidden information to any client', () => {
    const { session, alice, bob, aliceConnection, bobConnection, send } = setup();
    send(aliceConnection, selectGm('beta'));
    send(aliceConnection, move('hero-1', 5, 2));
    send(bobConnection, move('hero-2', 6, 3));
    send(bobConnection, move('hero-2', 6, 4));
    const everything = [...alice.raw, ...bob.raw].join('\n');
    expect(everything).not.toContain('lurker');
    expect(everything).not.toContain('vault');
    expect(everything).not.toContain('"rng"');
    for (const value of session.getState().rng) expect(everything).not.toContain(String(value));
  });

  it('answers malformed or forged messages with an error and changes nothing', () => {
    const { session, alice, aliceConnection } = setup();
    const before = session.getState();
    aliceConnection.receive('not json');
    aliceConnection.receive(
      JSON.stringify({ type: 'command', command: { id: 'x', type: 'GrantGold', payload: {} } }),
    );
    expect(alice.ofType('error')).toHaveLength(2);
    expect(session.getState()).toBe(before);
  });

  it('shares the break over the wire and only a host can resume after sync (#465)', () => {
    const { alice, bob, aliceConnection, bobConnection, send, internalErrors } = setup();
    send(aliceConnection, selectGm('alpha'));
    const command = (id: string, paused: boolean): Command => ({
      id,
      type: 'SetSessionPaused',
      payload: { revision: alice.view!.pauseRevision ?? 0, paused },
    });
    send(bobConnection, command('guest-pause', true));
    expect(bob.last()).toMatchObject({
      outcome: 'rejected',
      rejection: { code: 'not-authorized' },
    });
    send(aliceConnection, command('host-pause', true));
    for (const player of [alice, bob]) {
      expect(player.view?.pausedByHost).toBe(true);
      expect(player.ofType('update').at(-1)?.events).toMatchObject([
        { type: 'SessionPauseChanged', payload: { paused: true } },
      ]);
    }
    bobConnection.receive(encodeMessage({ type: 'sync' }));
    expect(bob.last()).toMatchObject({ type: 'welcome', view: { pausedByHost: true } });
    send(bobConnection, command('guest-resume', false));
    expect(bob.last()).toMatchObject({
      outcome: 'rejected',
      rejection: { code: 'not-authorized' },
    });
    send(bobConnection, move('hero-2', 3, 3));
    expect(bob.last()).toMatchObject({ outcome: 'rejected', rejection: { code: 'not-now' } });
    send(aliceConnection, command('host-resume', false));
    expect(alice.view?.pausedByHost).toBeUndefined();
    expect(bob.view?.pausedByHost).toBeUndefined();
    send(bobConnection, move('hero-2', 3, 3));
    expect(bob.ofType('command-result').at(-1)?.outcome).toBe('accepted');
    expect(internalErrors).toEqual([]);
  });

  it('resends the full view on a sync request (reconnect path)', () => {
    const { alice, aliceConnection, bobConnection, send } = setup();
    send(bobConnection, move('hero-2', 3, 3));
    aliceConnection.receive(encodeMessage({ type: 'sync' }));
    expect(alice.last()?.type).toBe('welcome');
    expect(alice.view?.creatures.find((c) => c.entityId === 'hero-2')?.position).toEqual({
      x: 2100,
      y: 0,
      z: 2100,
    });
  });

  it('replays the original result to a client that resends a command', () => {
    const { session, alice, bob, aliceConnection, bobConnection, send } = setup();
    const accepted = move('hero-1', 3, 3);
    send(aliceConnection, accepted);
    const seq = session.getState().lastSeq;
    const bobInbox = bob.inbox.length;
    send(aliceConnection, accepted);
    expect(alice.last()).toEqual({
      type: 'command-result',
      commandId: accepted.id,
      outcome: 'accepted',
      replayed: true,
    });
    expect(session.getState().lastSeq).toBe(seq);
    expect(bob.inbox.length).toBe(bobInbox);

    const refused = move('hero-1', 3, 3);
    send(bobConnection, refused);
    send(bobConnection, refused);
    expect(bob.last()).toMatchObject({
      outcome: 'rejected',
      rejection: { code: 'not-authorized' },
      replayed: true,
    });
  });

  it('never lets a client message act as the GM, even from the host', () => {
    const { session, alice, aliceConnection } = setup();
    aliceConnection.receive(
      JSON.stringify({
        type: 'command',
        issuer: { kind: 'gm' },
        command: { ...move('hero-1', 3, 3), issuer: { kind: 'gm' } },
      }),
    );
    expect(alice.ofType('command-result').at(-1)?.outcome).toBe('accepted');
    expect(session.getEventLog().map((recorded) => recorded.issuer)).toEqual([
      { kind: 'player', playerId: 'host' },
    ]);
    expect(session.getCommandLedger().gm).toEqual([]);
  });

  it('shows each client the command ids of its own commands only', () => {
    const { alice, bob, aliceConnection, send } = setup();
    const command = move('hero-1', 5, 2);
    send(aliceConnection, command);
    const aliceEvents = alice.ofType('update').at(-1)?.events ?? [];
    const bobEvents = bob.ofType('update').at(-1)?.events ?? [];
    expect(aliceEvents.length).toBeGreaterThan(0);
    expect(aliceEvents.every((event) => event.causedBy === command.id)).toBe(true);
    expect(bobEvents.length).toBe(aliceEvents.length);
    expect(bobEvents.every((event) => event.causedBy === undefined)).toBe(true);
    expect(bob.raw.join('\n')).not.toContain(command.id);
  });
});

// F12. Keep the command source separate from the authoritative dice generator.
// The fixture's secret room cannot be discovered by a walk or a settings change.
it.each([71, 254, 31337])(
  'keeps both clients private and replayable through mixed commands (seed %i)',
  (seed) => {
    const random = createSeededRng(rngStateFromSeed(seed));
    const draw = (max: number) => randomInt(random, 0, max);
    const replay = fixtureSession(seed);
    let live = fixtureSession(seed);
    let now = 0;
    function join(session: GameSession) {
      // Capture at submit, since a ledger-only refusal is not a broadcast.
      const host = createSessionHost(
        {
          ...session,
          submit(issuer, command, at) {
            const result = session.submit(issuer, command, at);
            for (const batch of result.batches) replay.replay(batch);
            return result;
          },
        },
        {
          now: () => now,
          onInternalError(error) {
            throw error;
          },
        },
      );
      function connect(player: string, actor: string) {
        const client = new SimulatedClient();
        return { player, actor, client, connection: host.connect(player, client.receive) };
      }
      return [connect('host', 'hero-1'), connect('guest', 'hero-2')] as const;
    }
    let players = join(live);
    const outcomes = new Set<string>();
    function send(index: number, command: Command, repeat = false) {
      const sender = players[index]!;
      const other = players[1 - index]!;
      const before = live.getState();
      const received = other.client.inbox.length;
      const previous = sender.client.ofType('command-result').length;
      now += 250;
      sender.connection.receive(encodeMessage({ type: 'command', command }));
      const results = sender.client.ofType('command-result');
      expect(results).toHaveLength(previous + 1);
      const ack = results.at(-1);
      expect(ack?.commandId).toBe(command.id);
      expect(!!ack?.replayed).toBe(repeat);
      outcomes.add(sender.player + '-' + ack!.outcome);
      if (repeat || ack!.outcome === 'rejected') {
        expect(live.getState()).toEqual(before);
        expect(other.client.inbox).toHaveLength(received);
      }
      expect(checkInvariants(live.world, live.getState(), live.getCommandLedger())).toEqual([]);
      expect(replay.getState()).toEqual(live.getState());
      expect(replay.getCommandLedger()).toEqual(live.getCommandLedger());
      for (const { player, client } of players) {
        const wire = client.raw.splice(0).join('\n');
        const forbidden = player === 'host' ? 'private-guest-' : 'private-host-';
        expect(wire).not.toContain(forbidden);
        expect(wire).not.toMatch(/lurker|vault|"rng"|"fingerprint"/i);
        expect(client.view).toEqual(replay.projectFor(player));
      }
    }
    const first: Command = { ...move('hero-1', 5, 2), id: 'private-host-first' };
    const denied: Command = { ...move('hero-1', 4, 2), id: 'private-guest-denied' };
    send(0, first);
    send(1, denied);
    send(0, { ...move('hero-2', 3, 3), id: 'private-host-denied' });
    send(1, { ...move('hero-2', 3, 2), id: 'private-guest-first' });
    for (let step = 0; step < 24; step++) {
      if (step === 12) {
        const saved: unknown = JSON.parse(JSON.stringify(createSaveFile(live)));
        const restored = restoreSession(saved, live.world.content);
        if (!restored.ok) throw Error(restored.problems.join(', '));
        for (const { connection } of players) connection.close();
        live = restored.session;
        players = join(live);
        send(0, first, true);
        send(1, denied, true);
      }
      const index = draw(1);
      const { player, actor } = players[index]!;
      const id = 'private-' + player + '-' + step;
      const creature = live.getState().creatures[actor]!;
      const from = creature.position;
      let command: Command;
      switch (draw(4)) {
        case 0:
          command = {
            id,
            type: 'ChangeCampaignSettings',
            payload: { overrides: { rollTimeoutSeconds: 30 + draw(90) } },
          };
          break;
        case 1:
          command = {
            id,
            type: 'StepCharacter',
            payload: {
              characterId: actor,
              locationId: creature.locationId,
              from,
              destination: { ...from, x: from.x + (draw(1) ? 120 : -120) },
            },
          };
          break;
        case 2:
          command = { ...move(players[1 - index]!.actor, 1 + draw(3), 2), id };
          break;
        default:
          command = { ...move(actor, 1 + draw(8), 1 + draw(3)), id };
      }
      send(index, command);
      if (draw(4) === 0) send(index, command, true);
    }
    expect(outcomes).toEqual(
      new Set(['host-accepted', 'host-rejected', 'guest-accepted', 'guest-rejected']),
    );
    expect(replay.getEventLog()).toEqual(live.getEventLog());
  },
);
