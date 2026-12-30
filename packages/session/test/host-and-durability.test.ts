import {
  decodeServerMessage,
  encodeMessage,
  type Command,
  type ServerMessage,
} from '@btb/protocol';
import { describe, expect, it } from 'vitest';
import {
  checkInvariants,
  type CommittedBatch,
  type SubmitResult,
  createGameSession,
  createSaveFile,
  createSessionHost,
  GM_ISSUER,
  playerIssuer,
  projectEventFor,
  restoreSession,
  type RecordedEvent,
} from '../src';
import { fixtureContent } from './helpers';
import { Table } from './table';

class Client {
  readonly inbox: ServerMessage[] = [];
  receive = (raw: string): void => {
    const decoded = decodeServerMessage(raw);
    if (!decoded.success) throw new Error(`Invalid message: ${raw}`);
    this.inbox.push(decoded.data);
  };
  ofType<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }>[] {
    return this.inbox.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
  }
  events(): string[] {
    return this.ofType('update').flatMap((update) => update.events.map((event) => event.type));
  }
}

function hosted() {
  const table = new Table();
  let clock = table.now;
  const errors: unknown[] = [];
  const host = createSessionHost(table.session, {
    onInternalError: (error) => errors.push(error),
    now: () => clock,
    disconnectGraceMs: 10_000,
  });
  const alice = new Client();
  const bob = new Client();
  const aliceConnection = host.connect('host', alice.receive);
  const bobConnection = host.connect('guest', bob.receive);
  const send = (connection: { receive(raw: string): void }, command: Command): void =>
    connection.receive(encodeMessage({ type: 'command', command }));
  return {
    table,
    host,
    alice,
    bob,
    aliceConnection,
    bobConnection,
    send,
    errors,
    setClock: (time: number) => {
      clock = time;
      table.now = time;
    },
  };
}

describe('host: queued commands, narration streaming and disconnects', () => {
  it('answers queued, then sends the final outcome when the queued command runs', () => {
    const { table, host, bob, bobConnection, send } = hosted();
    const a1 = table.declare('host', 'hero-1', 'improvise', [])!;
    send(bobConnection, {
      id: 'b-1',
      type: 'DeclareIntent',
      payload: { actorId: 'hero-2', intentType: 'improvise', targetIds: [], text: 'I listen.' },
    });
    expect(bob.ofType('command-result').at(-1)).toMatchObject({
      commandId: 'b-1',
      outcome: 'queued',
    });
    const ref = table.start(a1, 'adjudication');
    host.submitAs(GM_ISSUER, { id: 'd-1', type: 'DeclineIntent', payload: { ref, reason: 'No.' } });
    host.submitAs(GM_ISSUER, {
      id: 'c-1',
      type: 'CompletePresentation',
      payload: { adjudicationId: a1 },
    });
    expect(bob.ofType('command-result').at(-1)).toMatchObject({
      commandId: 'b-1',
      outcome: 'accepted',
    });
    expect(bob.events()).toContain('IntentDeclared');
  });

  it('streams narration only to those who may hear it', () => {
    const { host, alice, bob } = hosted();
    host.streamNarration(
      7,
      { kind: 'character', characterId: 'hero-1' },
      'A secret for you.',
      true,
    );
    host.streamNarration(7, { kind: 'party' }, 'For everyone.', true);
    expect(alice.ofType('narration').map((m) => m.delta)).toEqual([
      'A secret for you.',
      'For everyone.',
    ]);
    expect(bob.ofType('narration').map((m) => m.delta)).toEqual(['For everyone.']);
  });

  it('rolls for a player who stays disconnected past the grace period', () => {
    const { table, host, aliceConnection, setClock } = hosted();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1));
    aliceConnection.close();
    setClock(table.now + 5_000);
    host.tick();
    expect(table.record(a1).status).toBe('awaiting-roll');
    setClock(table.now + 10_000);
    host.tick();
    expect(table.record(a1)).toMatchObject({ status: 'rolled', roll: { initiatedBy: 'system' } });
  });

  it('after a restart, rolls for a player who never reconnects', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1));
    // A new host over the same session, as after a server restart: nobody has connected.
    let clock = table.now;
    const host = createSessionHost(table.session, {
      onInternalError: (error) => {
        throw error;
      },
      now: () => clock,
      disconnectGraceMs: 10_000,
    });
    host.connect('guest', new Client().receive);
    clock += 10_000;
    table.now = clock;
    host.tick();
    expect(table.record(a1)).toMatchObject({ status: 'rolled', roll: { initiatedBy: 'system' } });
  });

  it('runs due timers on tick', () => {
    const { table, host, setClock } = hosted();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    setClock(table.now + table.state.timing.startMs);
    host.tick();
    expect(table.record(a1).status).toBe('timed-out');
  });
});

describe('per-recipient event projection (F7)', () => {
  it('does not tell clients about changes to creatures the party cannot see', () => {
    const { table, alice, bob } = hosted();
    const a1 = table.declare('host', 'hero-1', 'improvise', [])!;
    // A participant's answer (or later, an NPC schedule) changes the hidden goblin.
    const ref = table.start(a1, 'adjudication');
    table.ok(
      table.gm({
        type: 'RequestParticipation',
        payload: { ref, characterIds: ['hero-2'], prompt: 'Anyone?' },
      }),
    );
    table.ok(
      table.player('guest', {
        type: 'Participate',
        payload: { adjudicationId: a1, characterId: 'hero-2', text: 'Hm.' },
      }),
    );
    expect(table.state.creatures['goblin']!.effects).toEqual([]);
    const hidden: RecordedEvent = {
      event: {
        seq: 99,
        type: 'NpcAttitudeChanged',
        payload: { entityId: 'goblin', from: 'hostile', to: 'indifferent' },
      },
      audience: { kind: 'party' },
      issuer: GM_ISSUER,
    };
    expect(projectEventFor(table.session.world, table.state, hidden, 'host')).toBeUndefined();
    const moved: RecordedEvent = {
      event: {
        seq: 100,
        type: 'CreatureMoved',
        payload: {
          entityId: 'lurker',
          locationId: 'cave',
          from: { x: 0, y: 0, z: 0 },
          to: { x: 0, y: 0, z: 0 },
          path: [{ col: 7, row: 4 }],
          distanceFeet: 5,
          fromRegions: ['vault'],
          toRegions: ['vault'],
        },
      },
      audience: { kind: 'party' },
      issuer: GM_ISSUER,
    };
    expect(projectEventFor(table.session.world, table.state, moved, 'host')).toBeUndefined();
    expect(alice.events()).not.toContain('NpcAttitudeChanged');
    expect(bob.events()).not.toContain('NpcAttitudeChanged');
  });

  it('shows other players who is waiting, not what they queued', () => {
    const { table, alice, bob, bobConnection, send } = hosted();
    table.declare('host', 'hero-1', 'improvise', []);
    send(bobConnection, {
      id: 'b-1',
      type: 'DeclareIntent',
      payload: { actorId: 'hero-2', intentType: 'improvise', targetIds: [], text: 'I listen.' },
    });
    const forAlice = alice
      .ofType('update')
      .at(-1)!
      .events.find((event) => event.type === 'ActionQueued');
    const forBob = bob
      .ofType('update')
      .at(-1)!
      .events.find((event) => event.type === 'ActionQueued');
    expect(forAlice && 'command' in forAlice.payload).toBe(false);
    expect(forBob?.type === 'ActionQueued' && forBob.payload.command?.type).toBe('DeclareIntent');
  });
});

describe('durability support (ADR 0017)', () => {
  it('replaying the batches rebuilds the same state and ledger, including ledger-only rejections', () => {
    const table = new Table();
    const batches: CommittedBatch[] = [];
    const record = (result: SubmitResult) => batches.push(...result.batches);
    const original = table.session;
    // Collect every batch from a run with rejections, queueing and an adjudication.
    const base = createGameSession(
      original.world,
      original.getState(),
      original.getEventLog(),
      original.getCommandLedger(),
    );
    const run = (issuer: Parameters<typeof base.submit>[0], command: Command) => {
      const result = base.submit(issuer, command, table.now);
      record(result);
      return result;
    };
    const snapshot = {
      state: base.getState(),
      log: [...base.getEventLog()],
      ledger: base.getCommandLedger(),
    };
    run(playerIssuer('guest'), {
      id: 'r-1',
      type: 'MoveCharacter',
      payload: { characterId: 'hero-1', destination: { col: 1, row: 3 } },
    });
    run(playerIssuer('host'), {
      id: 'r-2',
      type: 'DeclareIntent',
      payload: { actorId: 'hero-1', intentType: 'improvise', targetIds: [], text: 'Hm.' },
    });
    run(playerIssuer('guest'), {
      id: 'r-3',
      type: 'DeclareIntent',
      payload: { actorId: 'hero-2', intentType: 'improvise', targetIds: [], text: 'I listen.' },
    });
    expect(batches.filter((batch) => batch.events.length === 0)).toHaveLength(1);

    const recovered = createGameSession(
      original.world,
      snapshot.state,
      snapshot.log,
      snapshot.ledger,
    );
    for (const batch of batches) recovered.replay(batch);
    expect(recovered.getState()).toEqual(base.getState());
    expect(recovered.getCommandLedger()).toEqual(base.getCommandLedger());
    // The rejected command is still rejected on resend after recovery.
    expect(
      recovered.submit(
        playerIssuer('guest'),
        {
          id: 'r-1',
          type: 'MoveCharacter',
          payload: { characterId: 'hero-1', destination: { col: 1, row: 3 } },
        },
        table.now,
      ),
    ).toMatchObject({ outcome: 'duplicate', original: { status: 'rejected' } });
  });

  it('refuses to commit a prepared submission after another was committed', () => {
    const table = new Table();
    const first = table.session.prepare(
      playerIssuer('host'),
      {
        id: 'p-1',
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 1, row: 3 } },
      },
      0,
    );
    table.session.submit(
      playerIssuer('guest'),
      {
        id: 'p-2',
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 3, row: 1 } },
      },
      0,
    );
    expect(() => first.commit()).toThrow();
  });

  it('refuses corrupted saves and lists every violation', () => {
    const table = new Table();
    const save = createSaveFile(table.session);
    const corrupted = {
      ...save,
      state: {
        ...save.state,
        creatures: {
          ...save.state.creatures,
          'hero-2': {
            ...save.state.creatures['hero-2']!,
            position: save.state.creatures['hero-1']!.position,
            controlledBy: 'nobody',
          },
        },
        knowledge: {
          party: { ...save.state.knowledge['party']!, revealedRegions: { cave: ['nowhere'] } },
        },
      },
    };
    const result = restoreSession(corrupted, fixtureContent());
    expect(result.ok).toBe(false);
    const problems = result.ok ? [] : result.problems.join('\n');
    expect(problems).toContain('share');
    expect(problems).toContain('unknown player nobody');
    expect(problems).toContain('unknown region nowhere');

    const lagging = restoreSession(
      { ...save, state: { ...save.state, lastSeq: save.state.lastSeq + 3 } },
      fixtureContent(),
    );
    expect(!lagging.ok && lagging.problems.join()).toContain('event log ends');
  });

  it('round-trips a session in the middle of an adjudication', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1));
    table.player('guest', {
      type: 'DeclareIntent',
      payload: { actorId: 'hero-2', intentType: 'improvise', targetIds: [], text: 'I listen.' },
    });
    const restored = restoreSession(
      JSON.parse(JSON.stringify(createSaveFile(table.session))),
      fixtureContent(),
    );
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.session.getState()).toEqual(table.state);
    expect(
      checkInvariants(
        restored.session.world,
        restored.session.getState(),
        restored.session.getCommandLedger(),
      ),
    ).toEqual([]);
    const rolled = restored.session.submit(
      playerIssuer('host'),
      {
        id: 'roll',
        type: 'RollCheck',
        payload: { adjudicationId: a1, input: { method: 'virtual' } },
      },
      table.now,
    );
    expect(rolled.outcome).toBe('accepted');
  });

  it('migrates a version 2 save to the current format', () => {
    const table = new Table();
    const save = createSaveFile(table.session);
    const {
      knowledge,
      objects: _o,
      presence: _p,
      attention: _a,
      actionQueue: _q,
      adjudications: _j,
      adjudicationWatermark: _w,
      chronicle: _c,
      timing: _t,
      ...rest
    } = save.state;
    const creatures = Object.fromEntries(
      Object.entries(save.state.creatures).map(
        ([id, { rev: _r, effects: _e, memory: _m, attitude: _at, ...creature }]) => [id, creature],
      ),
    );
    const v2 = {
      ...save,
      schemaVersion: 2,
      state: {
        ...rest,
        schemaVersion: 1,
        creatures,
        partyKnowledge: { revealedRegions: knowledge['party']!.revealedRegions },
      },
      commandLedger: { players: save.commandLedger.players, gm: save.commandLedger.gm },
    };
    const restored = restoreSession(v2, fixtureContent());
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.session.getState().creatures['guard']!.attitude).toBe('indifferent');
    expect(restored.session.getState().objects['gate']!.state).toBe('open');
  });
});
