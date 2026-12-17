import { applyPending } from '../src/adjudication/consequences';
import { loadContent, type ContentBundle } from '@btb/content';
import { custodyRawContent } from '@btb/content/testing';
import type { ConsequenceInput } from '@btb/rules';
import { describe, expect, it } from 'vitest';
import {
  availableInteractions,
  checkInvariants,
  createSaveFile,
  keyHoldersOf,
  playerIssuer,
  restoreSession,
  type GameSession,
} from '../src';
import { Table } from './table';

/**
 * R8 engine fixes on the neutral custody fixture (`custodyAdventureData`): lore found on an object
 * needs access to that object as it is now (never through a shut container), reach and discovery
 * follow custody wherever the object is carried, and an NPC whose `departsWhen` holds leaves the
 * board for good, also after a reload.
 */
function content(): ContentBundle {
  const result = loadContent(custodyRawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

function table(): Table {
  return new Table({ content: content() });
}

const d20 = (value: number, count = 1) => ({
  method: 'manual' as const,
  dice: Array.from({ length: count }, () => ({ sides: 20 as const, value })),
});

const READ: ConsequenceInput = { category: 'discovery', secretId: 'page-entry', knownBy: 'actor' };

/** The GM answers with no roll: these consequences, or an authored interaction by id. */
function rule(
  t: Table,
  adjudicationId: number,
  purpose: 'search' | 'operate' | 'acquire' | 'give' | 'other' | 'converse',
  consequences: ConsequenceInput[],
  interactionId?: string,
) {
  const ref = t.start(adjudicationId, 'adjudication');
  return t.gm({
    type: 'ResolveWithoutRoll',
    payload: { ref, consequences, purpose, ...(interactionId ? { interactionId } : {}) },
  });
}

/** One whole turn. Returns the ruling's result; a refused ruling is closed with no change. */
function turn(
  t: Table,
  actorId: string,
  intent: Parameters<Table['declare']>[2],
  targets: string[],
  purpose: Parameters<typeof rule>[2],
  consequences: ConsequenceInput[],
  interactionId?: string,
) {
  const player = actorId === 'hero-1' ? 'host' : 'guest';
  const a = t.declare(player, actorId, intent, targets)!;
  const result = rule(t, a, purpose, consequences, interactionId);
  if (result.outcome === 'rejected') t.ok(rule(t, a, 'other', []));
  t.narrateAndComplete(a);
  return result;
}

function walk(t: Table, characterId: string, col: number, row: number) {
  return t.ok(
    t.player(characterId === 'hero-1' ? 'host' : 'guest', {
      type: 'MoveCharacter',
      payload: { characterId, destination: { col, row } },
    }),
  );
}

function knows(t: Table, characterId: string): boolean {
  return [t.state.knowledge['party'], t.state.knowledge[`character:${characterId}`]].some(
    (record) => record?.discoveredSecrets.includes('page-entry') ?? false,
  );
}

function handouts(session: GameSession, playerId: string): string[] {
  return session.projectFor(playerId).handouts.map((handout) => handout.id);
}

/** The strongbox found shut, unlocked by a successful pick, still closed. */
function pickTheLock(t: Table) {
  const a = t.declare('host', 'hero-1', 'interact', ['strongbox'], 'I pick the lock.')!;
  const ref = t.start(a, 'adjudication');
  t.ok(t.gm({ type: 'CommitCheck', payload: { ref, interactionId: 'pick-strongbox' } }));
  // Thieves' tools with the skill: advantage, two dice.
  t.ok(t.roll('host', a, d20(20, 2)));
  t.narrateAndComplete(a);
  expect(t.state.objects['strongbox']!.state).toBe('closed');
}

function openTheBox(t: Table) {
  t.ok(
    turn(t, 'hero-1', 'interact', ['strongbox'], 'operate', [
      { category: 'environment', objectId: 'strongbox', state: 'open' },
    ]),
  );
  expect(t.state.objects['strongbox']!.state).toBe('open');
}

function takeThePage(t: Table, by = 'hero-1') {
  t.ok(
    turn(t, by, 'interact', ['ledger-page'], 'acquire', [
      { category: 'custody', item: { kind: 'object', objectId: 'ledger-page' }, to: by },
    ]),
  );
  expect(t.state.objects['ledger-page']!.carriedBy).toBe(by);
}

function nothingLearnt(t: Table) {
  expect(knows(t, 'hero-1')).toBe(false);
  expect(knows(t, 'hero-2')).toBe(false);
  expect(handouts(t.session, 'host')).not.toContain('ledger-page');
  expect(handouts(t.session, 'guest')).not.toContain('ledger-page');
  expect(t.state.objectivesCompleted).not.toContain('learn-entry');
}

describe('lore found on an object needs access to it (R8 engine fixes)', () => {
  for (const box of ['locked', 'unlocked but shut'] as const) {
    it(`a search finds nothing on a page in a ${box} box, and the authored read is not offered`, () => {
      const t = table();
      if (box === 'unlocked but shut') pickTheLock(t);
      expect(t.state.objects['strongbox']!.state).toBe(box === 'locked' ? 'locked' : 'closed');
      const searched = turn(t, 'hero-1', 'search', [], 'search', [READ]);
      expect(searched).toMatchObject({ outcome: 'rejected' });
      if (searched.outcome === 'rejected') {
        expect(searched.rejection.message).toMatch(/Ledger entry is found on the ledger page/);
        expect(searched.rejection.message).toMatch(/inside the strongbox/);
      }
      nothingLearnt(t);
      const offered = availableInteractions(t.session.world, t.state, 'hero-1', []).map(
        (interaction) => interaction.id,
      );
      expect(offered).not.toContain('read-page');
      expect(checkInvariants(t.session.world, t.state, t.session.getCommandLedger())).toEqual([]);
    });
  }

  for (const box of ['locked', 'unlocked but shut'] as const) {
    it('treats guesses as absent, including clarification: ' + box, () => {
      const t = table();
      if (box === 'unlocked but shut') pickTheLock(t);
      for (const answer of [false, true]) {
        let a = 0;
        if (answer) {
          a = t.declare('host', 'hero-1', 'improvise', [], 'I search.')!;
          const ref = t.start(a, 'adjudication');
          t.ok(t.gm({ type: 'RequestClarification', payload: { ref, question: 'Where?' } }));
        }
        const guess = (id: string) => {
          const payload = { text: 'This one.', targetIds: [id] };
          const r = answer
            ? t.player('host', {
                type: 'AnswerClarification',
                payload: { ...payload, adjudicationId: a },
              })
            : t.player('host', {
                type: 'DeclareIntent',
                payload: { ...payload, actorId: 'hero-1', intentType: 'interact' },
              });
          t.rejected(r, 'unknown-target');
          return r.outcome === 'rejected' ? JSON.stringify(r.rejection).replaceAll(id, 'X') : '';
        };
        expect(guess('ledger-page')).toBe(guess('absent'));
      }
      for (const viewer of ['host', 'guest'])
        expect(
          JSON.stringify([t.session.projectFor(viewer), t.session.eventsFor(viewer, 0)]),
        ).not.toContain('ledger-page');
    });
  }

  it('does not learn contents from a transient opening in one ruling', () => {
    const t = table();
    pickTheLock(t);
    t.ok(
      turn(t, 'hero-1', 'interact', ['strongbox'], 'operate', [
        { category: 'environment', objectId: 'strongbox', state: 'open' },
        { category: 'environment', objectId: 'strongbox', state: 'closed' },
      ]),
    );
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), content());
    if (!saved.ok) throw new Error('restore failed');
    for (const session of [t.session, saved.session]) {
      for (const viewer of ['host', 'guest'])
        expect(
          JSON.stringify([session.projectFor(viewer), session.eventsFor(viewer, 0)]),
        ).not.toContain('ledger-page');
      for (const id of ['ledger-page', 'absent'])
        t.rejected(
          session.submit(
            playerIssuer('host'),
            {
              id: 'guess-' + id,
              type: 'DeclareIntent',
              payload: {
                actorId: 'hero-1',
                intentType: 'interact',
                targetIds: [id],
                text: 'I take it.',
              },
            },
            t.now,
          ),
          'unknown-target',
        );
    }
  });

  it('remembers a visible page across closing and reload, without granting access', () => {
    const t = table();
    pickTheLock(t);
    openTheBox(t);
    const id = t.declare('host', 'hero-1', 'interact', ['strongbox'])!;
    const ref = t.start(id, 'adjudication');
    const before = t.state;
    const replay = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), content());
    if (!replay.ok) throw new Error('restore failed');
    const close = t.gm({
      type: 'ResolveWithoutRoll',
      payload: {
        ref,
        purpose: 'operate',
        consequences: [{ category: 'environment', objectId: 'strongbox', state: 'closed' }],
      },
    });
    t.ok(close);
    if (close.outcome !== 'accepted') throw new Error('close failed');
    for (const batch of close.batches) replay.session.replay(batch);
    expect(replay.session.getState()).toEqual(t.state);
    expect(
      applyPending(
        before,
        close.events.map(({ event, audience }) => ({ ...event, audience })),
      ).objects,
    ).toEqual(t.state.objects);
    t.narrateAndComplete(id);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), content());
    if (!saved.ok) throw new Error('restore failed');
    expect(saved.session.getState().objects['strongbox']?.seenContents).toContain('ledger-page');
    const resumed = Object.assign(t, { session: saved.session });
    const take = turn(resumed, 'hero-1', 'interact', ['ledger-page'], 'acquire', [
      { category: 'custody', item: { kind: 'object', objectId: 'ledger-page' }, to: 'hero-1' },
    ]);
    expect(take.outcome).toBe('rejected');
    if (take.outcome === 'rejected') expect(take.rejection.message).toMatch(/inside the strongbox/);
    expect(t.state.objects['ledger-page']!.carriedBy).toBeNull();
  });

  it('once the box is open, the reader alone learns it: knowledge, slip and objective', () => {
    const t = table();
    pickTheLock(t);
    openTheBox(t);
    t.ok(turn(t, 'hero-1', 'interact', ['ledger-page'], 'search', [], 'read-page'));
    expect(t.state.knowledge['character:hero-1']?.discoveredSecrets).toContain('page-entry');
    expect(t.state.knowledge['party']?.discoveredSecrets ?? []).not.toContain('page-entry');
    expect(knows(t, 'hero-2')).toBe(false);
    expect(handouts(t.session, 'host')).toContain('ledger-page');
    expect(handouts(t.session, 'guest')).not.toContain('ledger-page');
    expect(t.state.objectivesCompleted).toContain('learn-entry');
  });

  it('a forced box gives the same access as an opened one', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'interact', ['strongbox'], 'I smash the lock.')!;
    t.ok(
      t.commit(a, {
        ability: 'strength',
        skill: 'athletics',
        dc: 15,
        purpose: 'force',
        successText: 'The lock gives.',
        failureText: 'It holds.',
        permitted: [{ category: 'environment', objectId: 'strongbox', states: ['broken'] }],
        outcomes: {
          success: [{ category: 'environment', objectId: 'strongbox', state: 'broken' }],
          failure: [],
        },
      } as never),
    );
    t.ok(t.roll('host', a, d20(20)));
    t.ok(t.interpret(a, [{ category: 'environment', objectId: 'strongbox', state: 'broken' }]));
    t.narrateAndComplete(a);
    expect(t.state.objects['strongbox']!.state).toBe('broken');
    t.ok(turn(t, 'hero-1', 'search', [], 'search', [READ]));
    expect(knows(t, 'hero-1')).toBe(true);
  });
});

describe('reach and discovery follow custody (R8 engine fixes)', () => {
  it('the carrier reads the page in another room; others are refused; it survives a reload', () => {
    const t = table();
    pickTheLock(t);
    openTheBox(t);
    takeThePage(t);
    walk(t, 'hero-1', 5, 2);
    walk(t, 'hero-1', 6, 1);

    // Hero 2, left in the hall, cannot get at a page carried into the den.
    const far = turn(t, 'hero-2', 'search', [], 'search', [READ]);
    expect(far).toMatchObject({ outcome: 'rejected' });
    if (far.outcome === 'rejected') expect(far.rejection.message).toMatch(/which hero carries/);
    expect(knows(t, 'hero-2')).toBe(false);

    // The carrier reads it where it is now, with the authored read on the object itself.
    const offered = availableInteractions(t.session.world, t.state, 'hero-1', ['ledger-page']);
    expect(offered.map((interaction) => interaction.id)).toContain('read-page');
    t.ok(turn(t, 'hero-1', 'interact', ['ledger-page'], 'search', [], 'read-page'));
    expect(t.state.knowledge['character:hero-1']?.discoveredSecrets).toContain('page-entry');
    expect(knows(t, 'hero-2')).toBe(false);

    const back = restoreSession(
      JSON.parse(JSON.stringify(createSaveFile(t.session))),
      t.session.world.content,
    );
    if (!back.ok) throw new Error(back.problems.join('\n'));
    expect(back.session.getState().objects['ledger-page']!.carriedBy).toBe('hero-1');
    expect(back.session.getState().knowledge).toEqual(t.state.knowledge);
    expect(handouts(back.session, 'host')).toContain('ledger-page');
    expect(handouts(back.session, 'guest')).not.toContain('ledger-page');
  });

  it('someone standing beside the carrier is refused until it is handed over', () => {
    const t = table();
    pickTheLock(t);
    openTheBox(t);
    takeThePage(t);
    walk(t, 'hero-1', 5, 2);
    walk(t, 'hero-1', 6, 1);
    walk(t, 'hero-2', 5, 2);
    walk(t, 'hero-2', 6, 2);
    const beside = turn(t, 'hero-2', 'search', [], 'search', [READ]);
    expect(beside).toMatchObject({ outcome: 'rejected' });
    if (beside.outcome === 'rejected') {
      expect(beside.rejection.message).toMatch(/carries: it would be handed over first/);
    }
    expect(
      availableInteractions(t.session.world, t.state, 'hero-2', ['ledger-page']).map((i) => i.id),
    ).not.toContain('read-page');
    expect(knows(t, 'hero-2')).toBe(false);

    t.ok(
      turn(t, 'hero-1', 'interact', ['hero-2'], 'give', [
        { category: 'custody', item: { kind: 'object', objectId: 'ledger-page' }, to: 'hero-2' },
      ]),
    );
    t.ok(turn(t, 'hero-2', 'interact', ['ledger-page'], 'search', [], 'read-page'));
    expect(t.state.knowledge['character:hero-2']?.discoveredSecrets).toContain('page-entry');
    expect(knows(t, 'hero-1')).toBe(false);
  });

  it('reach to a carried object is measured from its carrier, not from where it lay', () => {
    const t = table();
    pickTheLock(t);
    openTheBox(t);
    takeThePage(t);
    walk(t, 'hero-1', 5, 2);
    walk(t, 'hero-1', 9, 3);
    // Beside the page's old place in the box, hero 2 cannot handle it: it is in the den.
    walk(t, 'hero-2', 2, 2);
    const refused = t.player('guest', {
      type: 'DeclareIntent',
      payload: {
        actorId: 'hero-2',
        intentType: 'interact',
        targetIds: ['ledger-page'],
        text: 'I pick up the page.',
      },
    });
    expect(refused).toMatchObject({ outcome: 'rejected' });
    if (refused.outcome === 'rejected') {
      expect(refused.rejection.message).toMatch(/cannot reach the ledger page/);
    }
  });
});

describe('an NPC who departs leaves the board for good (R8 engine fixes)', () => {
  function dismiss(t: Table) {
    const a = t.declare('host', 'hero-1', 'talk', ['guard'], 'Go home, the night is quiet.')!;
    const result = t.ok(rule(t, a, 'other', [], 'dismiss-guard'));
    t.narrateAndComplete(a);
    return result;
  }

  it('is gone from occupancy, the player view, targets and interactions, with its key', () => {
    const t = table();
    expect(keyHoldersOf(t.session.world, t.state, 'strongbox')).toEqual(['guard']);
    const result = dismiss(t);
    const types = t.eventTypes(result);
    expect(types.indexOf('NpcDeparted')).toBeGreaterThan(types.indexOf('AdventureStateChanged'));
    expect(t.state.creatures['guard']).toBeUndefined();
    expect(t.state.departed?.['guard']?.entityId).toBe('guard');
    expect(checkInvariants(t.session.world, t.state, t.session.getCommandLedger())).toEqual([]);

    for (const player of ['host', 'guest']) {
      const view = t.session.projectFor(player);
      expect(view.creatures.map((creature) => creature.entityId)).not.toContain('guard');
    }
    // Its square is free.
    walk(t, 'hero-1', 4, 3);
    // Nobody can address it, and nothing authored on it is offered.
    const talk = t.player('host', {
      type: 'DeclareIntent',
      payload: { actorId: 'hero-1', intentType: 'talk', targetIds: ['guard'], text: 'Wait!' },
    });
    expect(talk).toMatchObject({ outcome: 'rejected', rejection: { code: 'unknown-target' } });
    const offered = availableInteractions(t.session.world, t.state, 'hero-1', ['guard']).map(
      (interaction) => interaction.id,
    );
    expect(offered).not.toContain('bribe-guard');
    expect(offered).not.toContain('dismiss-guard');
    // The key went with it.
    expect(keyHoldersOf(t.session.world, t.state, 'strongbox')).toEqual([]);

    const back = restoreSession(
      JSON.parse(JSON.stringify(createSaveFile(t.session))),
      t.session.world.content,
    );
    if (!back.ok) throw new Error(back.problems.join('\n'));
    expect(back.session.getState().creatures['guard']).toBeUndefined();
    expect(back.session.getState().departed?.['guard']).toEqual(t.state.departed?.['guard']);
    expect(back.session.projectFor('host')).toEqual(t.session.projectFor('host'));
    // After the reload it is still no target, and nothing authored on it comes back.
    const restored = back.session;
    expect(
      availableInteractions(restored.world, restored.getState(), 'hero-1', ['guard']).map(
        (interaction) => interaction.id,
      ),
    ).not.toContain('dismiss-guard');
    expect(
      restored.submit(
        playerIssuer('host'),
        {
          type: 'DeclareIntent',
          id: 'talk-after-reload',
          payload: { actorId: 'hero-1', intentType: 'talk', targetIds: ['guard'], text: 'Wait!' },
        },
        t.now,
      ),
    ).toMatchObject({ outcome: 'rejected', rejection: { code: 'unknown-target' } });
  });

  it('takes what it carries off the board, and ends an escort first', () => {
    const t = table();
    t.ok(
      turn(t, 'hero-1', 'talk', ['guard'], 'converse', [
        { category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' },
      ]),
    );
    pickTheLock(t);
    openTheBox(t);
    takeThePage(t);
    t.ok(
      turn(t, 'hero-1', 'interact', ['guard'], 'give', [
        { category: 'custody', item: { kind: 'object', objectId: 'ledger-page' }, to: 'guard' },
      ]),
    );
    t.ok(
      turn(t, 'hero-1', 'talk', ['guard'], 'other', [
        { category: 'escort', npcId: 'guard', leaderId: 'hero-1' },
      ]),
    );
    expect(t.state.creatures['guard']!.escortedBy).toBe('hero-1');
    const result = dismiss(t);
    const types = t.eventTypes(result);
    expect(types.indexOf('EscortEnded')).toBeLessThan(types.indexOf('NpcDeparted'));
    const ended = result.batches
      .flatMap((batch) => batch.events)
      .find((recorded) => recorded.event.type === 'EscortEnded')!;
    expect(ended.event.payload).toMatchObject({ npcId: 'guard', reason: 'departed' });
    expect(t.state.departed?.['guard']?.escortedBy).toBeUndefined();

    // The page left with the guard: nobody sees, reaches or reads it.
    expect(t.state.objects['ledger-page']!.carriedBy).toBe('guard');
    expect(t.session.projectFor('host').objects.map((object) => object.id)).not.toContain(
      'ledger-page',
    );
    walk(t, 'hero-1', 2, 2);
    const searched = turn(t, 'hero-1', 'search', [], 'search', [READ]);
    expect(searched).toMatchObject({ outcome: 'rejected' });
    expect(knows(t, 'hero-1')).toBe(false);
    expect(checkInvariants(t.session.world, t.state, t.session.getCommandLedger())).toEqual([]);
  });
});
