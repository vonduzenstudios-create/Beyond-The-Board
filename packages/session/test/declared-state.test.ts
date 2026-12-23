import { loadContent, type ContentBundle } from '@btb/content';
import { adventureData, rawContent } from '@btb/content/testing';
import type { ConsequenceInput } from '@btb/rules';
import { describe, expect, it } from 'vitest';
import { checkInvariants, createSaveFile, restoreSession } from '../src';
import { Table } from './table';

/**
 * ADR 0024 R2 on the fixture cave, independent of any real adventure: declared state with both
 * visibilities and both setters, conditions of every kind the engine reads, several objectives
 * (one GM-only, one waiting on others) and an ending.
 *
 *   0123456789A
 * 0 ###########
 * 1 #AAAA#CCCC#   hall (A), arch (B), den (C); the gate between arch and den starts open
 * 2 #AAAABCCCC#   hero-1 (1,1) and hero-2 (2,1) start in the hall, the guard at (4,3)
 * 3 #AAAA#CCCC#
 */
const DECLARED = {
  schemaVersion: 2,
  objective: undefined,
  state: [
    {
      id: 'bell',
      label: 'Bell',
      values: ['silent', 'rung', 'cracked'],
      initial: 'silent',
      visibility: 'party',
      setBy: 'gm',
      transitions: [
        ['silent', 'rung'],
        ['silent', 'cracked'],
      ],
    },
    {
      id: 'guard-deal',
      label: 'Deal with the guard',
      values: ['none', 'agreed', 'refused'],
      authoredValues: ['refused'],
      initial: 'none',
      visibility: 'gm',
      setBy: 'gm',
    },
    {
      id: 'lever',
      label: 'Lever',
      values: ['up', 'down'],
      initial: 'up',
      visibility: 'party',
      setBy: 'authored',
    },
  ],
  objectives: [
    { id: 'ring-bell', text: 'Ring the bell.', completeWhen: { 'state-is': ['bell', 'rung'] } },
    {
      id: 'reach-den',
      text: 'Reach the den.',
      optional: true,
      completeWhen: {
        'present-in-region': { who: 'party', locationId: 'cave', regionId: 'den' },
      },
    },
    {
      id: 'strike-deal',
      text: 'The guard agrees to look away.',
      visibility: 'gm',
      completeWhen: { 'state-is': ['guard-deal', 'agreed'] },
    },
    {
      id: 'both',
      text: 'Ring the bell and reach the den.',
      completeWhen: {
        all: [{ 'objective-done': 'ring-bell' }, { 'objective-done': 'reach-den' }],
      },
    },
  ],
  endings: [
    {
      id: 'betrayed',
      when: { all: [{ 'objective-done': 'both' }, { 'state-is': ['guard-deal', 'refused'] }] },
      text: 'The guard shouts for help as the bell fades.',
    },
    {
      id: 'quiet',
      when: { 'objective-done': 'both' },
      text: 'The bell fades and the cave falls quiet.',
    },
  ],
};

function declaredContent(overrides: Record<string, unknown> = {}): ContentBundle {
  const raw = rawContent();
  const result = loadContent({
    ...raw,
    adventures: [
      {
        path: 'adventures/test/adventure.json',
        data: adventureData({ ...DECLARED, ...overrides }),
      },
    ],
  });
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

/** The version 1 fixture with the chest (the shorthand objective's object) in another state. */
function contentWithChest(state: string): ContentBundle {
  const raw = rawContent();
  const base = adventureData();
  const objects = (base['objects'] as Record<string, unknown>[]).map((object) =>
    object['id'] === 'chest' ? { ...object, state } : object,
  );
  const result = loadContent({
    ...raw,
    adventures: [{ path: 'adventures/test/adventure.json', data: adventureData({ objects }) }],
  });
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

function table(): Table {
  return new Table({ content: declaredContent() });
}

function direct(t: Table, adjudicationId: number, consequences: ConsequenceInput[]) {
  const ref = t.start(adjudicationId, 'adjudication');
  return t.gm({
    type: 'ResolveWithoutRoll',
    payload: { ref, consequences, purpose: 'other' },
  });
}

function message(result: ReturnType<Table['gm']>): string {
  return result.outcome === 'rejected' ? result.rejection.message : '';
}

function count(t: Table, type: string): number {
  return t.session.getEventLog().filter((recorded) => recorded.event.type === type).length;
}

function ringBell(t: Table): void {
  const a = t.declare('host', 'hero-1', 'improvise', [], 'I ring the bell.')!;
  t.ok(direct(t, a, [{ category: 'set-state', id: 'bell', value: 'rung' }]));
  t.narrateAndComplete(a);
}

function moveTo(t: Table, characterId: string, col: number, row: number): void {
  t.ok(
    t.player(characterId === 'hero-1' ? 'host' : 'guest', {
      type: 'MoveCharacter',
      payload: { characterId, destination: { col, row } },
    }),
  );
}

describe('declared state (ADR 0024)', () => {
  it('starts at the declared initial values, and players see only party state', () => {
    const t = table();
    expect(t.state.adventureState).toEqual({
      bell: { value: 'silent', rev: 0 },
      'guard-deal': { value: 'none', rev: 0 },
      lever: { value: 'up', rev: 0 },
    });
    const view = t.session.projectFor('host');
    expect(view.adventureState).toEqual([
      { id: 'bell', label: 'Bell', value: 'silent' },
      { id: 'lever', label: 'Lever', value: 'up' },
    ]);
    expect(view.objectives.map((objective) => objective.id)).toEqual([
      'ring-bell',
      'reach-den',
      'both',
    ]);
    expect(view.objectives[1]).toMatchObject({ optional: true, complete: false });
    expect(view.ending).toBeNull();
  });

  it('a ruling sets declared state along its transitions, and completes the objective once', () => {
    const t = table();
    ringBell(t);
    expect(t.state.adventureState['bell']).toEqual({ value: 'rung', rev: 1 });
    expect(t.state.objectivesCompleted).toEqual(['ring-bell']);
    const changed = t.session
      .getEventLog()
      .find((recorded) => recorded.event.type === 'AdventureStateChanged')!;
    expect(changed.audience).toEqual({ kind: 'party' });
    expect(changed.event.payload).toEqual({ id: 'bell', from: 'silent', to: 'rung' });
    const view = t.session.projectFor('guest');
    expect(view.adventureState[0]).toEqual({ id: 'bell', label: 'Bell', value: 'rung' });
    expect(view.objectives[0]).toMatchObject({ id: 'ring-bell', complete: true });

    // rung -> cracked is not a declared transition: the whole ruling is refused.
    const again = t.declare('host', 'hero-1', 'improvise', [], 'I hit it with a hammer.')!;
    expect(
      message(direct(t, again, [{ category: 'set-state', id: 'bell', value: 'cracked' }])),
    ).toMatch(
      /^Not possible now: set-state bell -> cracked\. "bell" cannot go from "rung" to "cracked"/,
    );
    // Setting it to what it already is changes nothing and records nothing.
    t.ok(direct(t, again, [{ category: 'set-state', id: 'bell', value: 'rung' }]));
    t.narrateAndComplete(again);
    expect(t.state.adventureState['bell']).toEqual({ value: 'rung', rev: 1 });
    expect(count(t, 'AdventureStateChanged')).toBe(1);
    expect(count(t, 'ObjectiveCompleted')).toBe(1);
  });

  it('refuses undeclared state, undeclared values and state only the adventure may set', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'improvise', [], 'I try.')!;
    expect(
      message(direct(t, a, [{ category: 'set-state', id: 'weather', value: 'rain' }])),
    ).toMatch(/declares no state "weather"/);
    expect(message(direct(t, a, [{ category: 'set-state', id: 'bell', value: 'gone' }]))).toMatch(
      /"bell" has no value "gone"/,
    );
    expect(message(direct(t, a, [{ category: 'set-state', id: 'lever', value: 'down' }]))).toMatch(
      /"lever" changes only through the adventure's own interactions/,
    );
    expect(t.state.adventureState['lever']?.value).toBe('up');
    expect(count(t, 'AdventureStateChanged')).toBe(0);
  });

  it('keeps GM-only state and objectives out of every client projection', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'persuade', ['guard'], 'Look the other way?')!;
    t.ok(direct(t, a, [{ category: 'set-state', id: 'guard-deal', value: 'agreed' }]));
    t.narrateAndComplete(a);
    expect(t.state.adventureState['guard-deal']).toEqual({ value: 'agreed', rev: 1 });
    expect(t.state.objectivesCompleted).toEqual(['strike-deal']);
    for (const type of ['AdventureStateChanged', 'ObjectiveCompleted']) {
      const recorded = t.session.getEventLog().find((r) => r.event.type === type)!;
      expect(recorded.audience).toEqual({ kind: 'server' });
    }
    for (const playerId of ['host', 'guest']) {
      const seen = JSON.stringify([
        t.session.projectFor(playerId),
        t.session.eventsFor(playerId, 0),
      ]);
      for (const canary of ['guard-deal', 'agreed', 'strike-deal', 'look away']) {
        expect(seen).not.toContain(canary);
      }
    }
  });

  it('checks objectives after every command: walking in completes one, and chained ones follow', () => {
    const t = table();
    ringBell(t);
    moveTo(t, 'hero-1', 5, 2);
    expect(t.state.objectivesCompleted).toEqual(['ring-bell']);
    const result = t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 6, row: 2 } },
      }),
    );
    expect(t.eventTypes(result)).toEqual(
      expect.arrayContaining(['CreatureMoved', 'ObjectiveCompleted', 'EndingReached']),
    );
    expect(t.state.objectivesCompleted).toEqual(['ring-bell', 'reach-den', 'both']);
    // The first ending whose condition holds: the deal was never refused.
    expect(t.state.endingId).toBe('quiet');
    expect(t.session.projectFor('guest').ending).toEqual({
      id: 'quiet',
      text: 'The bell fades and the cave falls quiet.',
    });
    // Leaving the den does not undo anything, and nothing is recorded twice.
    moveTo(t, 'hero-1', 5, 2);
    moveTo(t, 'hero-1', 6, 2);
    expect(count(t, 'ObjectiveCompleted')).toBe(3);
    expect(count(t, 'EndingReached')).toBe(1);
  });

  it('rejects a mixed bound containing an interaction-only value before rolling', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'persuade', ['guard'], 'A bargain?')!;
    expect(
      t.commit(a, {
        ability: 'charisma',
        skill: 'persuasion',
        permitted: [{ category: 'set-state', id: 'guard-deal', values: ['agreed', 'refused'] }],
        outcomes: { success: [], failure: [] },
      }),
    ).toMatchObject({
      outcome: 'rejected',
      rejection: { code: 'out-of-bounds' },
    });
  });

  it('commits checks with set-state bounds and state-is preconditions', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'improvise', [], 'I swing the clapper hard.')!;
    const ring: ConsequenceInput[] = [{ category: 'set-state', id: 'bell', value: 'rung' }];
    // A bound on state only the adventure sets is refused before anyone rolls.
    expect(
      t.commit(a, {
        ability: 'strength',
        skill: 'athletics',
        permitted: [{ category: 'set-state', id: 'lever', values: ['down'] }],
        outcomes: { success: [], failure: [] },
      }),
    ).toMatchObject({ outcome: 'rejected', rejection: { code: 'out-of-bounds' } });
    // A precondition already false, with nothing it names changed, is a malformed answer.
    expect(
      t.commit(a, {
        ability: 'strength',
        skill: 'athletics',
        permitted: [{ category: 'set-state', id: 'bell', values: ['rung'] }],
        outcomes: { success: ring, failure: [] },
        preconditions: [{ kind: 'state-is', id: 'bell', values: ['rung'] }],
      }),
    ).toMatchObject({ outcome: 'rejected', rejection: { code: 'precondition-failed' } });
    // An outcome outside the bound is refused.
    expect(
      t.commit(a, {
        ability: 'strength',
        skill: 'athletics',
        permitted: [{ category: 'set-state', id: 'bell', values: ['rung'] }],
        outcomes: {
          success: ring,
          failure: [{ category: 'set-state', id: 'bell', value: 'cracked' }],
        },
      }),
    ).toMatchObject({ outcome: 'rejected', rejection: { code: 'out-of-bounds' } });
    t.ok(
      t.commit(a, {
        ability: 'strength',
        skill: 'athletics',
        permitted: [{ category: 'set-state', id: 'bell', values: ['rung'] }],
        outcomes: { success: ring, failure: [] },
        preconditions: [{ kind: 'state-is', id: 'bell', values: ['silent'] }],
      }),
    );
    t.ok(t.roll('host', a, { method: 'manual', dice: [{ sides: 20, value: 20 }] }));
    t.ok(t.interpret(a, ring));
    expect(t.state.adventureState['bell']?.value).toBe('rung');
    expect(t.state.objectivesCompleted).toEqual(['ring-bell']);
  });

  it('saves and restores declared state, objectives and the ending', () => {
    const t = table();
    ringBell(t);
    moveTo(t, 'hero-1', 5, 2);
    moveTo(t, 'hero-1', 6, 2);
    const save = createSaveFile(t.session);
    const restored = restoreSession(JSON.parse(JSON.stringify(save)), declaredContent());
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    const state = restored.session.getState();
    expect(state.adventureState['bell']).toEqual({ value: 'rung', rev: 1 });
    expect(state.objectivesCompleted).toEqual(['ring-bell', 'reach-den', 'both']);
    expect(state.endingId).toBe('quiet');
  });

  it('restores recorded progress exactly and records what is unrecorded with events, once', () => {
    const t = table();
    ringBell(t);
    moveTo(t, 'hero-1', 5, 2);
    moveTo(t, 'hero-1', 6, 2);
    // A save whose record lags the world (content gained objectives after it was made): restore
    // changes nothing it did not record; the next accepted command records the rest, in order.
    const save = JSON.parse(JSON.stringify(createSaveFile(t.session))) as {
      state: Record<string, unknown>;
    };
    save.state['objectivesCompleted'] = ['ring-bell'];
    save.state['endingId'] = null;
    const restored = restoreSession(save, declaredContent());
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    const session = restored.session;
    expect(session.getState().objectivesCompleted).toEqual(['ring-bell']);
    expect(session.getState().endingId).toBeNull();
    const before = session.getEventLog().length;
    session.submit(
      { kind: 'player', playerId: 'host' },
      {
        id: 'after-restore',
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 7, row: 2 } },
      },
      t.now,
    );
    const added = session
      .getEventLog()
      .slice(before)
      .map((recorded) => recorded.event)
      .filter((event) => event.type === 'ObjectiveCompleted' || event.type === 'EndingReached');
    expect(added.map((event) => event.payload)).toEqual([
      { objectiveId: 'reach-den', text: 'Reach the den.' },
      { objectiveId: 'both', text: 'Ring the bell and reach the den.' },
      { endingId: 'quiet', text: 'The bell fades and the cave falls quiet.' },
    ]);
    expect(session.getState().objectivesCompleted).toEqual(['ring-bell', 'reach-den', 'both']);
  });

  it('a restored session never records completed outcomes again', () => {
    const t = table();
    ringBell(t);
    moveTo(t, 'hero-1', 5, 2);
    moveTo(t, 'hero-1', 6, 2);
    const restored = restoreSession(
      JSON.parse(JSON.stringify(createSaveFile(t.session))),
      declaredContent(),
    );
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    const session = restored.session;
    const before = session.getEventLog().length;
    session.submit(
      { kind: 'player', playerId: 'host' },
      {
        id: 'after-restore',
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 7, row: 2 } },
      },
      t.now,
    );
    const types = session
      .getEventLog()
      .slice(before)
      .map((recorded) => recorded.event.type);
    expect(types).toContain('CreatureMoved');
    expect(types).not.toContain('ObjectiveCompleted');
    expect(types).not.toContain('EndingReached');
  });

  it('a legacy save under version 2 content gains no progress it never recorded', () => {
    const t = table();
    ringBell(t);
    const save = JSON.parse(JSON.stringify(createSaveFile(t.session))) as {
      state: Record<string, unknown>;
    };
    // As a save from before ADR 0024 would read: no list, no ending.
    delete save.state['objectivesCompleted'];
    delete save.state['endingId'];
    save.state['objectiveComplete'] = false;
    const restored = restoreSession(save, declaredContent());
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    // "ring-bell" holds, but only the version 1 shorthand is ever re-derived on load.
    expect(restored.session.getState().objectivesCompleted).toEqual([]);
    expect(restored.session.getState().endingId).toBeNull();
  });

  it('restores saves from before declared state with content defaults', () => {
    const t = table();
    const save = JSON.parse(JSON.stringify(createSaveFile(t.session))) as {
      state: Record<string, unknown>;
    };
    delete save.state['adventureState'];
    delete save.state['objectivesCompleted'];
    delete save.state['endingId'];
    const restored = restoreSession(save, declaredContent());
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    expect(restored.session.getState().adventureState['bell']).toEqual({
      value: 'silent',
      rev: 0,
    });
    expect(restored.session.getState().endingId).toBeNull();
  });

  it('reports undeclared values as invariant violations', () => {
    const t = table();
    const state = {
      ...t.state,
      adventureState: { ...t.state.adventureState, bell: { value: 'gone', rev: 1 } },
      objectivesCompleted: ['nope'],
    };
    expect(checkInvariants(t.session.world, state, t.session.getCommandLedger())).toEqual(
      expect.arrayContaining([
        'State bell holds undeclared value gone',
        'Unknown objective nope is complete',
      ]),
    );
  });
});

describe('the single objective shorthand (version 1 adventures)', () => {
  it('counts a holding shorthand objective in saves from before it was recorded, as before', () => {
    const t = new Table({ content: contentWithChest('open') });
    const save = JSON.parse(JSON.stringify(createSaveFile(t.session))) as {
      state: Record<string, unknown>;
    };
    delete save.state['objectivesCompleted'];
    delete save.state['objectiveComplete'];
    const restored = restoreSession(save, t.session.world.content);
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    expect(restored.session.getState().objectivesCompleted).toEqual(['objective']);
  });

  it('restores a legacy completion flag as the shorthand objective', () => {
    const t = new Table();
    const save = JSON.parse(JSON.stringify(createSaveFile(t.session))) as {
      state: Record<string, unknown>;
    };
    delete save.state['objectivesCompleted'];
    save.state['objectiveComplete'] = true;
    const restored = restoreSession(save, t.session.world.content);
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    const state = restored.session.getState();
    expect(state.objectivesCompleted).toEqual(['objective']);
    expect('objectiveComplete' in state).toBe(false);
    expect(restored.session.projectFor('host').objectives).toEqual([
      { id: 'objective', text: 'Open the chest.', optional: false, complete: true },
    ]);
  });
});
