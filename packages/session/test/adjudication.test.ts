import { describe, expect, it } from 'vitest';
import {
  decodeServerMessage,
  encodeMessage,
  TERMINAL_STATUSES,
  type ServerMessage,
} from '@btb/protocol';
import { createSessionHost, dueTimers, SYSTEM_ISSUER } from '../src';
import { contentWithGate, Table } from './table';

/**
 * ADR 0016 scenarios as regression tests, with a scripted GM in place of the orchestrator.
 * S21 and S22 need the spend ledger and are tested with the orchestrator.
 */

describe('S1 the guard: attention, the shared queue and revalidation', () => {
  it('queues the second player and runs their intent after presentation, against the new state', () => {
    const table = new Table({ content: contentWithGate('locked') });
    const a1 = table.declare(
      'host',
      'hero-1',
      'persuade',
      ['guard'],
      'Please open the gate for us.',
    )!;
    expect(table.state.attention).toMatchObject({
      adjudicationId: a1,
      actorId: 'hero-1',
      phase: 'adjudicating',
    });

    table.rejected(
      table.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 2, row: 1 }, immediateOnly: true },
      }),
      'movement-frozen',
    );
    expect(table.state.actionQueue).toEqual([]);
    const queued = table.ok(
      table.player('guest', {
        type: 'DeclareIntent',
        payload: {
          actorId: 'hero-2',
          intentType: 'intimidate',
          targetIds: ['guard'],
          text: 'Boo!',
        },
      }),
    );
    expect(queued.outcome).toBe('queued');
    const guestView = table.session.projectFor('guest');
    expect(guestView.queue).toHaveLength(1);
    expect(guestView.queue[0]).toMatchObject({ characterId: 'hero-2' });
    expect(typeof guestView.queue[0]?.queueId).toBe('number');
    expect(table.session.projectFor('host').queue).toEqual([{ characterId: 'hero-2' }]);
    expect(guestView.attention).toMatchObject({ characterId: 'hero-1' });

    table.ok(
      table.commit(a1, {
        permitted: [
          { category: 'npc-attitude', npcId: 'guard', maxSteps: 1 },
          { category: 'environment', objectId: 'gate', states: ['open'] },
        ],
      }),
    );
    table.ok(table.roll('host', a1, { method: 'manual', dice: [{ sides: 20, value: 15 }] }));
    table.ok(
      table.interpret(a1, [
        { category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' },
        // The guard stands by the gate; the hero across the hall could not reach it (ADR 0023).
        { category: 'environment', objectId: 'gate', state: 'open', by: 'guard' },
      ]),
    );
    expect(table.state.attention?.phase).toBe('presenting');
    expect(table.state.actionQueue).toHaveLength(1);
    // The gate is open: it no longer blocks the way on the map clients receive.
    const view = table.session.projectFor('host');
    expect(view.objects.find((object) => object.id === 'gate')?.state).toBe('open');
    expect(view.location.map.walls).not.toContain('5,2:e');
    const before = new Table({ content: contentWithGate('locked') }).session.projectFor('host');
    expect(before.location.map.walls).toContain('5,2:e');

    const completed = table.narrateAndComplete(a1);
    expect(table.eventTypes(completed)).toEqual([
      'PresentationEnded',
      'QueuedActionReleased',
      'IntentDeclared',
    ]);
    const a2 = table.state.attention!.adjudicationId;
    expect(table.record(a2)).toMatchObject({ actorId: 'hero-2', intentType: 'intimidate' });
    expect(table.state.creatures['guard']!.attitude).toBe('friendly');
    // The guest's command reached its final outcome in the ledger.
    const guestEntries = table.session.getCommandLedger().players['guest']!;
    expect(guestEntries.at(-1)?.outcome.status).toBe('accepted');
  });
});

describe('S2 the guard flees anyway: the revision and precondition safeguard', () => {
  it('ends the adjudication stale when a participant changes the guard before the answer', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    const ref = table.start(a1, 'adjudication');
    table.ok(
      table.gm({
        type: 'RequestParticipation',
        payload: { ref, characterIds: ['hero-2'], prompt: 'Does anyone interrupt?' },
      }),
    );
    table.ok(
      table.player('guest', {
        type: 'Participate',
        payload: {
          adjudicationId: a1,
          characterId: 'hero-2',
          text: 'I shout that the goblin is coming!',
        },
      }),
    );
    const guardRev = table.state.creatures['guard']!.rev;
    table.ok(
      table.gm({
        type: 'ResolveParticipation',
        payload: {
          ref,
          characterId: 'hero-2',
          consequences: [{ category: 'temporary-effect', targetId: 'guard', effect: 'fleeing' }],
        },
      }),
    );
    expect(table.state.creatures['guard']!.rev).toBe(guardRev + 1);

    const result = table.ok(
      table.gm({
        type: 'CommitCheck',
        payload: {
          ref,
          check: {
            ability: 'charisma',
            skill: 'persuasion',
            dc: 13,
            successText: 'He agrees.',
            failureText: 'He refuses.',
            permitted: [{ category: 'npc-attitude', npcId: 'guard', maxSteps: 1 }],
            outcomes: { success: [], failure: [] },
            preconditions: [{ kind: 'not-effect', entityId: 'guard', effect: 'fleeing' }],
          },
        },
      }),
    );
    expect(result.outcome).toBe('accepted');
    const ended = result.batches[0]!.events.find(
      (r) => r.event.type === 'AdjudicationEnded',
    )!.event;
    expect(ended.type === 'AdjudicationEnded' && ended.payload).toMatchObject({
      status: 'stale',
      changedSinceBasis: ['guard'],
    });
    expect(table.record(a1).status).toBe('stale');
    expect(table.state.creatures['guard']!.attitude).toBe('indifferent');
  });
});

describe('S3 free exploration', () => {
  it('runs consequential commands immediately when nobody has the GM’s attention', () => {
    const table = new Table();
    expect(
      table.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 3, row: 2 } },
      }).outcome,
    ).toBe('accepted');
    expect(
      table.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 1, row: 3 } },
      }).outcome,
    ).toBe('accepted');
    expect(table.state.actionQueue).toEqual([]);
  });
});

describe('S4 a frozen move never runs later', () => {
  it('refuses the move and checks the new door state on a fresh request', () => {
    const table = new Table();
    // In free exploration the guest walks to the arch and can see into the den.
    table.ok(
      table.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 5, row: 2 } },
      }),
    );
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    const queued = table.player('guest', {
      type: 'MoveCharacter',
      payload: { characterId: 'hero-2', destination: { col: 7, row: 2 } },
    });
    table.rejected(queued, 'movement-frozen');
    expect(table.state.actionQueue).toEqual([]);
    table.ok(
      table.commit(a1, {
        permitted: [{ category: 'environment', objectId: 'gate', states: ['closed'] }],
        outcomes: { success: [], failure: [] },
      }),
    );
    table.ok(table.roll('host', a1));
    // The guard by the gate swings it shut (ADR 0023: someone must reach it).
    table.ok(
      table.interpret(a1, [
        { category: 'environment', objectId: 'gate', state: 'closed', by: 'guard' },
      ]),
    );
    const completed = table.narrateAndComplete(a1);
    expect(completed.batches).toHaveLength(1);
    table.rejected(
      table.player('guest', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-2', destination: { col: 7, row: 2 } },
      }),
      'unreachable',
    );
    expect(table.state.attention).toBeNull();
    expect(table.state.actionQueue).toEqual([]);
  });
});

describe('S5 cancelling and replacing queued actions', () => {
  it('never runs a cancelled action and keeps one queued action per character', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    const first = table.player('guest', {
      id: 'q-1',
      type: 'DeclareIntent',
      payload: { actorId: 'hero-2', intentType: 'improvise', targetIds: [], text: 'I listen.' },
    });
    expect(first.outcome).toBe('queued');
    const queueId = first.outcome === 'queued' ? first.queueId : 0;
    table.ok(table.player('guest', { type: 'CancelQueuedAction', payload: { queueId } }));
    expect(table.state.actionQueue).toEqual([]);
    expect(
      table.player('guest', {
        id: 'q-1',
        type: 'DeclareIntent',
        payload: { actorId: 'hero-2', intentType: 'improvise', targetIds: [], text: 'I listen.' },
      }),
    ).toMatchObject({
      outcome: 'duplicate',
      original: { status: 'cancelled' },
    });

    table.player('guest', {
      id: 'q-2',
      type: 'DeclareIntent',
      payload: { actorId: 'hero-2', intentType: 'improvise', targetIds: [], text: 'I listen.' },
    });
    const replacing = table.player('guest', {
      id: 'q-3',
      type: 'DeclareIntent',
      payload: { actorId: 'hero-2', intentType: 'search', text: 'I look around.' },
    });
    expect(table.eventTypes(replacing)).toEqual(['QueuedActionCancelled', 'ActionQueued']);
    expect(table.state.actionQueue.map((entry) => entry.commandId)).toEqual(['q-3']);
    const guestLedger = table.session.getCommandLedger().players['guest']!;
    expect(guestLedger.find((entry) => entry.commandId === 'q-2')?.outcome.status).toBe(
      'cancelled',
    );
    // Another player cannot cancel it.
    table.rejected(
      table.player('host', {
        type: 'CancelQueuedAction',
        payload: { queueId: table.state.actionQueue[0]!.queueId },
      }),
      'not-authorized',
    );
    expect(a1).toBeGreaterThan(0);
  });
});

describe('S6 non-consequential activity while the GM is busy', () => {
  it('lets another player look, resync and read the table in every phase without queueing or waiting', () => {
    const table = new Table();
    const host = createSessionHost(table.session, {
      onInternalError: (error) => {
        throw error;
      },
      now: () => table.now,
    });
    const inbox: ServerMessage[] = [];
    const guest = host.connect('guest', (raw) => {
      const decoded = decodeServerMessage(raw);
      if (!decoded.success) throw new Error(`invalid message: ${raw}`);
      inbox.push(decoded.data);
    });

    /**
     * What the guest can do that changes nothing in the session: ask for the table as it stands.
     * Board rotation, zoom and camera moves never leave the client (applyBoardIntent takes only
     * the board), so the session must not even notice them; a resync is the only message a
     * passive client sends.
     */
    const lookAround = (phase: string): void => {
      const before = {
        seq: table.session.getEventLog().length,
        queue: table.state.actionQueue.length,
        ledger: table.session.getCommandLedger().players['guest']?.length ?? 0,
        attention: table.state.attention,
      };
      inbox.length = 0;
      guest.receive(encodeMessage({ type: 'sync' }));
      // Answered at once, in the same call: nothing waits for the GM.
      expect(
        inbox.map((message) => message.type),
        phase,
      ).toEqual(['welcome']);
      const welcome = inbox[0];
      if (welcome?.type !== 'welcome') throw new Error('expected a welcome');
      // The guest sees who has the GM's attention (the subtle indicator), and nothing is queued.
      expect(welcome.view.attention, phase).toEqual(
        before.attention && {
          adjudicationId: before.attention.adjudicationId,
          characterId: before.attention.actorId,
          phase: before.attention.phase,
        },
      );
      expect(welcome.view.queue, phase).toEqual([]);
      expect(table.session.getEventLog().length, phase).toBe(before.seq);
      expect(table.state.actionQueue.length, phase).toBe(before.queue);
      expect(table.session.getCommandLedger().players['guest']?.length ?? 0, phase).toBe(
        before.ledger,
      );
    };

    /**
     * The commands that do reach the session but must never wait (ADR 0016 section 1): cancelling
     * your own queued action. A declared action queues; its cancellation is accepted at once.
     */
    const freeCommands = (phase: string): void => {
      const queued = table.player('guest', {
        type: 'DeclareIntent',
        payload: { actorId: 'hero-2', intentType: 'improvise', targetIds: [], text: 'I listen.' },
      });
      expect(queued.outcome, phase).toBe('queued');
      const queueId = queued.outcome === 'queued' ? queued.queueId : 0;
      expect(
        table.player('guest', { type: 'CancelQueuedAction', payload: { queueId } }).outcome,
        phase,
      ).toBe('accepted');
      expect(table.state.actionQueue, phase).toEqual([]);
    };
    const busy = (phase: string): void => {
      lookAround(phase);
      freeCommands(phase);
    };

    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    expect(table.record(a1).status).toBe('pending');
    busy('pending');

    const ref = table.start(a1, 'adjudication');
    table.ok(
      table.gm({ type: 'RequestClarification', payload: { ref, question: 'How, exactly?' } }),
    );
    expect(table.record(a1).status).toBe('clarifying');
    busy('clarifying');
    table.ok(
      table.player('host', {
        type: 'AnswerClarification',
        payload: { adjudicationId: a1, text: 'Politely.' },
      }),
    );

    table.ok(table.commit(a1));
    expect(table.record(a1).status).toBe('awaiting-roll');
    busy('awaiting-roll');

    table.ok(table.roll('host', a1));
    expect(table.record(a1).status).toBe('rolled');
    busy('rolled');

    table.ok(
      table.interpret(a1, [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }]),
    );
    expect(table.state.attention?.phase).toBe('presenting');
    busy('presenting');

    table.ok(
      table.gm({ type: 'DeliverNarration', payload: { adjudicationId: a1, text: 'Done.' } }),
    );
    busy('narrated');

    table.ok(table.gm({ type: 'CompletePresentation', payload: { adjudicationId: a1 } }));
    expect(table.state.attention).toBeNull();
    lookAround('free');
  });

  it('runs the host’s skip at once while the GM is narrating', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1));
    table.ok(table.roll('host', a1));
    table.ok(
      table.interpret(a1, [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }]),
    );
    expect(table.state.attention?.phase).toBe('presenting');
    expect(table.player('host', { type: 'SkipPresentation', payload: {} }).outcome).toBe(
      'accepted',
    );
    expect(table.state.attention).toBeNull();
  });
});

describe('S7 assistance', () => {
  it('accepts help while pending, requires it in the basis, gives advantage, and closes after the commit', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(
      table.player('guest', {
        type: 'Assist',
        payload: {
          adjudicationId: a1,
          characterId: 'hero-2',
          kind: 'assist',
          text: 'I vouch for my friend.',
        },
      }),
    );
    // A basis that omits the helper is refused.
    const basis = table.basis(a1);
    delete basis.entities['hero-2'];
    table.rejected(
      table.gm({
        type: 'StartAdjudicationAttempt',
        payload: { adjudicationId: a1, stage: 'adjudication', attempt: 1, basis },
      }),
      'invalid-message',
    );
    table.ok(table.commit(a1));
    // The helper is proficient in Persuasion: advantage (SRD 5.2.1 Help).
    expect(table.record(a1).request?.terms).toEqual([
      { count: 2, sides: 20, keep: { which: 'highest', count: 1 } },
    ]);
    table.rejected(
      table.player('guest', {
        type: 'Assist',
        payload: { adjudicationId: a1, characterId: 'hero-2', kind: 'cooperate', text: 'Me too!' },
      }),
      'window-closed',
    );
  });
});

describe('S8 to S10 the player rolls', () => {
  it('S8 draws nothing at commit and rolls only when the player presses Roll', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    const rngBefore = table.state.rng;
    table.ok(table.commit(a1));
    expect(table.record(a1).status).toBe('awaiting-roll');
    expect(table.state.rng).toEqual(rngBefore);
    const view = table.session.projectFor('host').adjudication!;
    expect(view.roll).toMatchObject({ yours: true, ability: 'charisma', skill: 'persuasion' });
    expect(table.session.projectFor('guest').adjudication!.roll?.yours).toBe(false);
    expect(JSON.stringify(table.session.projectFor('guest'))).not.toContain('The guard scoffs');

    const rolled = table.ok(table.roll('host', a1));
    expect(table.eventTypes(rolled)).toEqual(['RngAdvanced', 'CheckRolled']);
    expect(table.state.rng).not.toEqual(rngBefore);
    expect(table.record(a1)).toMatchObject({
      status: 'rolled',
      roll: { method: 'virtual', initiatedBy: 'player' },
    });
  });

  it('S9 a repeated roll replays the original result and a new roll is refused', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1));
    table.ok(table.roll('host', a1, { method: 'virtual' }, 'roll-1'));
    const rngAfter = table.state.rng;
    const roll = table.record(a1).roll;
    expect(table.roll('host', a1, { method: 'virtual' }, 'roll-1')).toMatchObject({
      outcome: 'duplicate',
      original: { status: 'accepted' },
    });
    table.rejected(table.roll('host', a1, { method: 'virtual' }, 'roll-2'), 'not-awaiting-roll');
    table.rejected(
      table.roll('host', a1, { method: 'manual', dice: [{ sides: 20, value: 20 }] }),
      'not-awaiting-roll',
    );
    expect(table.state.rng).toEqual(rngAfter);
    expect(table.record(a1).roll).toEqual(roll);
  });

  it('S10 manual entry: advantage with +5, entered 8 and 17, total 22, recorded as manual', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1, { advantage: 'advantage' }));
    const rng = table.state.rng;
    // Wrong count, wrong die, out of range: rejected and still awaiting the roll.
    for (const dice of [
      [{ sides: 20, value: 8 }],
      [
        { sides: 20, value: 8 },
        { sides: 6, value: 3 },
      ],
      [
        { sides: 20, value: 0 },
        { sides: 20, value: 17 },
      ],
      [
        { sides: 20, value: 21 },
        { sides: 20, value: 17 },
      ],
    ] as const) {
      table.rejected(
        table.roll('host', a1, { method: 'manual', dice: [...dice] }),
        'invalid-dice-entry',
      );
      expect(table.record(a1).status).toBe('awaiting-roll');
    }
    const rolled = table.ok(
      table.roll('host', a1, {
        method: 'manual',
        dice: [
          { sides: 20, value: 8 },
          { sides: 20, value: 17 },
        ],
      }),
    );
    const event = rolled.batches[0]!.events[0]!.event;
    expect(event).toMatchObject({
      type: 'CheckRolled',
      payload: { method: 'manual', kept: [17], modifierTotal: 5, total: 22, success: true },
    });
    expect(table.state.rng).toEqual(rng);
    table.rejected(table.roll('host', a1, { method: 'virtual' }), 'not-awaiting-roll');
    expect(table.session.projectFor('guest').adjudication?.result).toMatchObject({
      method: 'manual',
      total: 22,
    });
  });

  it('only the acting character’s player may roll', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1));
    table.rejected(table.roll('guest', a1), 'not-authorized');
  });
});

describe('S11 and S12 the check cannot be escaped', () => {
  it('S11 rolls for a player who does not roll, and refuses cancellation after the commit', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1));
    table.rejected(
      table.player('host', { type: 'CancelIntent', payload: { adjudicationId: a1 } }),
      'not-now',
    );
    expect(dueTimers(table.state, table.now)).toEqual([]);
    table.advance(table.state.adjudications[String(a1)]!.rollDeadlineAt! - table.now);
    const [timer] = dueTimers(table.state, table.now);
    expect(timer).toMatchObject({ type: 'AutoRoll', payload: { reason: 'timeout' } });
    table.ok(table.system(timer!));
    expect(table.record(a1)).toMatchObject({
      status: 'rolled',
      roll: { method: 'virtual', initiatedBy: 'system' },
    });
    // The same timer again is answered from the ledger.
    expect(table.system(timer!).outcome).toBe('duplicate');
  });

  it('S12 rolls virtually for a disconnected player; interpretation still follows', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1));
    const result = table.ok(
      table.system({
        id: 'sys:disconnect:host:1',
        type: 'HandleDisconnect',
        payload: { playerId: 'host' },
      }),
    );
    expect(table.eventTypes(result)).toEqual(['RngAdvanced', 'CheckRolled']);
    expect(table.record(a1)).toMatchObject({ status: 'rolled', roll: { initiatedBy: 'system' } });
    table.ok(
      table.interpret(a1, [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }]),
    );
  });
});

describe('S13 a change after the roll', () => {
  it('keeps the roll but applies nothing when the adjudication’s preconditions fail', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(
      table.commit(a1, {
        permitted: [
          { category: 'npc-attitude', npcId: 'guard', maxSteps: 1 },
          { category: 'temporary-effect', targetIds: ['guard'], effects: ['knocked-out'] },
        ],
      }),
    );
    table.ok(table.roll('host', a1, { method: 'manual', dice: [{ sides: 20, value: 17 }] }));
    const ref = table.start(a1, 'interpretation');
    table.ok(
      table.gm({
        type: 'RequestParticipation',
        payload: { ref, characterIds: ['hero-2'], prompt: 'Anyone?' },
      }),
    );
    table.ok(
      table.player('guest', {
        type: 'Participate',
        payload: { adjudicationId: a1, characterId: 'hero-2', text: 'I bonk the guard.' },
      }),
    );
    table.ok(
      table.gm({
        type: 'ResolveParticipation',
        payload: {
          ref,
          characterId: 'hero-2',
          consequences: [
            { category: 'temporary-effect', targetId: 'guard', effect: 'knocked-out' },
          ],
        },
      }),
    );
    const result = table.ok(
      table.gm({
        type: 'ResolveAdjudication',
        payload: {
          ref,
          consequences: [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }],
        },
      }),
    );
    expect(table.eventTypes(result)).toEqual(['ConsequenceNotApplied', 'AdjudicationEnded']);
    expect(table.record(a1)).toMatchObject({ status: 'stale', roll: { success: true } });
    expect(table.state.creatures['guard']!.attitude).toBe('indifferent');
  });
});

describe('S14 to S16 presentation', () => {
  function resolved(table: Table): number {
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1));
    table.ok(table.roll('host', a1));
    table.ok(table.interpret(a1, []));
    return a1;
  }

  it('S14 holds attention during narration; a move made meanwhile is refused', () => {
    const table = new Table();
    const a1 = resolved(table);
    const move = table.player('guest', {
      type: 'MoveCharacter',
      payload: { characterId: 'hero-2', destination: { col: 1, row: 3 } },
    });
    table.rejected(move, 'movement-frozen');
    table.ok(
      table.gm({
        type: 'DeliverNarration',
        payload: { adjudicationId: a1, text: 'The guard shrugs.' },
      }),
    );
    expect(table.state.actionQueue).toEqual([]);
    const done = table.ok(
      table.gm({ type: 'CompletePresentation', payload: { adjudicationId: a1 } }),
    );
    expect(table.eventTypes(done)).toEqual(['PresentationEnded']);
    expect(table.session.projectFor('guest').chronicle).toEqual([
      {
        adjudicationId: a1,
        text: 'The guard shrugs.',
        private: false,
        seq: expect.any(Number) as number,
      },
    ]);
  });

  it('S15 the host can skip; a silent client cannot stall presentation', () => {
    const table = new Table();
    const a1 = resolved(table);
    table.rejected(
      table.player('guest', { type: 'SkipPresentation', payload: {} }),
      'not-authorized',
    );
    table.ok(table.player('host', { type: 'SkipPresentation', payload: {} }));
    expect(table.state.attention).toBeNull();

    const other = new Table();
    const a2 = resolved(other);
    other.advance(other.state.timing.presentationMs);
    const [timer] = dueTimers(other.state, other.now);
    expect(timer).toMatchObject({ type: 'ExpirePresentation', payload: { adjudicationId: a2 } });
    other.ok(other.system(timer!));
    expect(other.state.attention).toBeNull();
    expect(a1).toBeGreaterThan(0);
  });

  it('S16 a failed narration still ends presentation; the outcome stands', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1));
    table.ok(table.roll('host', a1, { method: 'manual', dice: [{ sides: 20, value: 18 }] }));
    table.ok(
      table.interpret(a1, [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }]),
    );
    table.ok(table.gm({ type: 'CompletePresentation', payload: { adjudicationId: a1 } }));
    expect(table.state.creatures['guard']!.attitude).toBe('friendly');
    expect(table.state.attention).toBeNull();
  });
});

describe('S17 and S18 timeouts', () => {
  it('S17 expires an adjudication before any check and rejects the late answer', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    const ref = table.start(a1, 'adjudication');
    table.advance(table.state.timing.stageMs);
    const [timer] = dueTimers(table.state, table.now);
    expect(timer).toMatchObject({
      type: 'ExpireAdjudication',
      payload: { status: 'pending', attempt: 1 },
    });
    table.ok(table.system(timer!));
    expect(table.record(a1).status).toBe('timed-out');
    table.rejected(
      table.gm({ type: 'DeclineIntent', payload: { ref, reason: 'Too late.' } }),
      'not-now',
    );
  });

  it('S18 a clarification nobody answers times out and attention moves on', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'improvise', [])!;
    const ref = table.start(a1, 'adjudication');
    table.ok(
      table.gm({ type: 'RequestClarification', payload: { ref, question: 'How, exactly?' } }),
    );
    expect(table.session.projectFor('host').adjudication?.clarification?.question).toBe(
      'How, exactly?',
    );
    table.advance(table.state.timing.clarificationMs);
    table.ok(table.system(dueTimers(table.state, table.now)[0]!));
    expect(table.record(a1).status).toBe('timed-out');
    table.advance(table.state.timing.presentationMs);
    table.ok(table.system(dueTimers(table.state, table.now)[0]!));
    expect(table.state.attention).toBeNull();
  });

  it('applies the committed default outcome when interpretation never arrives', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1));
    table.ok(table.roll('host', a1, { method: 'manual', dice: [{ sides: 20, value: 19 }] }));
    table.advance(table.state.timing.startMs);
    table.ok(table.system(dueTimers(table.state, table.now)[0]!));
    expect(table.record(a1)).toMatchObject({
      status: 'resolved',
      terminal: { reason: 'default-outcome' },
    });
    expect(table.state.creatures['guard']!.attitude).toBe('friendly');
  });
});

describe('S19 and S20 no duplicate consequences', () => {
  it('S19 replays a resubmitted GM answer and refuses a different one under the same id', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1));
    table.ok(table.roll('host', a1));
    const ref = table.start(a1, 'interpretation');
    const id = `adj:${a1}:interpretation:1:resolve`;
    const consequences = [
      { category: 'npc-attitude' as const, npcId: 'guard', attitude: 'friendly' as const },
    ];
    table.ok(table.gm({ id, type: 'ResolveAdjudication', payload: { ref, consequences } }));
    expect(
      table.gm({ id, type: 'ResolveAdjudication', payload: { ref, consequences } }).outcome,
    ).toBe('duplicate');
    table.rejected(
      table.gm({ id, type: 'ResolveAdjudication', payload: { ref, consequences: [] } }),
      'command-id-conflict',
    );

    const queued = table.player('guest', {
      id: 'intent-q',
      type: 'DeclareIntent',
      payload: { actorId: 'hero-2', intentType: 'improvise', targetIds: [], text: 'I listen.' },
    });
    expect(queued.outcome).toBe('queued');
    expect(
      table.player('guest', {
        id: 'intent-q',
        type: 'DeclareIntent',
        payload: { actorId: 'hero-2', intentType: 'improvise', targetIds: [], text: 'I listen.' },
      }),
    ).toMatchObject({
      outcome: 'duplicate',
      original: { status: 'queued' },
    });
    expect(table.state.actionQueue).toHaveLength(1);
  });

  it('S20 rejects commands for an adjudication pruned below the watermark', () => {
    const table = new Table();
    const first = table.declare('host', 'hero-1', 'improvise', [])!;
    const firstRef = table.start(first, 'adjudication');
    table.ok(table.gm({ type: 'DeclineIntent', payload: { ref: firstRef, reason: 'No.' } }));
    table.ok(table.player('host', { type: 'SkipPresentation', payload: {} }));
    for (let i = 0; i < 20; i += 1) {
      const id = table.declare('host', 'hero-1', 'improvise', [])!;
      const ref = table.start(id, 'adjudication');
      table.ok(table.gm({ type: 'DeclineIntent', payload: { ref, reason: 'No.' } }));
      table.ok(table.player('host', { type: 'SkipPresentation', payload: {} }));
    }
    expect(table.state.adjudications[String(first)]).toBeUndefined();
    expect(table.state.adjudicationWatermark).toBeGreaterThanOrEqual(first);
    table.rejected(
      table.gm({ type: 'DeclineIntent', payload: { ref: firstRef, reason: 'Again.' } }),
      'not-now',
    );
  });
});

describe('S23 invalid AI output', () => {
  const checkWith = (preconditions: unknown[]) => ({
    ability: 'charisma' as const,
    skill: 'persuasion' as const,
    dc: 13,
    successText: 'He agrees.',
    failureText: 'He refuses.',
    permitted: [{ category: 'npc-attitude' as const, npcId: 'guard', maxSteps: 1 }],
    outcomes: { success: [], failure: [] },
    preconditions: preconditions as never,
  });

  it('rejects a check whose precondition names a place that is not a location (live Haiku, 2026-12-15)', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    const ref = table.start(a1, 'adjudication');
    table.rejected(
      table.gm({
        type: 'CommitCheck',
        payload: {
          ref,
          check: checkWith([{ kind: 'present', entityId: 'hero-1', locationId: 'a-region-id' }]),
        },
      }),
      'unknown-target',
    );
    expect(table.record(a1).status).toBe('pending');
  });

  it('rejects, not stales, a check whose own precondition is false while nothing changed', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    const ref1 = table.start(a1, 'adjudication');
    table.rejected(
      table.gm({
        type: 'CommitCheck',
        payload: {
          ref: ref1,
          check: checkWith([{ kind: 'attitude-at-least', npcId: 'guard', attitude: 'friendly' }]),
        },
      }),
      'precondition-failed',
    );
    expect(table.record(a1).status).toBe('pending');
    // The GM tries again with a sound answer, and the action goes on.
    const ref2 = table.start(a1, 'adjudication');
    const here = table.state.creatures['hero-1']!.locationId;
    table.ok(
      table.gm({
        type: 'CommitCheck',
        payload: {
          ref: ref2,
          check: checkWith([{ kind: 'present', entityId: 'hero-1', locationId: here }]),
        },
      }),
    );
    expect(table.record(a1).status).toBe('awaiting-roll');
  });

  it('rejects a ruling outside the bounds with nothing changed, then accepts attempt 2 and refuses attempt 1', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    const ref1 = table.start(a1, 'adjudication');
    const bad = table.gm({
      type: 'CommitCheck',
      payload: {
        ref: ref1,
        check: {
          ability: 'charisma',
          dc: 10,
          successText: 'Yes.',
          failureText: 'No.',
          permitted: [{ category: 'npc-attitude', npcId: 'guard', maxSteps: 2 }],
          outcomes: { success: [], failure: [] },
        },
      },
    });
    table.rejected(bad, 'out-of-bounds');
    expect(table.record(a1).status).toBe('pending');
    const ref2 = table.start(a1, 'adjudication');
    expect(ref2.attempt).toBe(2);
    table.rejected(
      table.gm({ type: 'DeclineIntent', payload: { ref: ref1, reason: 'Late.' } }),
      'not-now',
    );
    table.ok(table.gm({ type: 'DeclineIntent', payload: { ref: ref2, reason: 'No.' } }));
    expect(TERMINAL_STATUSES.has(table.record(a1).status)).toBe(true);
    expect(SYSTEM_ISSUER.kind).toBe('system');
  });
});
