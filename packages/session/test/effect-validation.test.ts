import { loadContent, type ContentBundle } from '@btb/content';
import { adventureData, rawContent } from '@btb/content/testing';
import type { ActionPurpose, CheckSpecInput, ConsequenceInput } from '@btb/rules';
import { describe, expect, it } from 'vitest';
import { createSaveFile, restoreSession } from '../src';
import { Table } from './table';

/**
 * ADR 0023, independent of the playtest scenario: the fixture cave with its own entities, wording
 * and relationships. Each rule is shown both ways: change one relevant fact, keep the request the
 * same, and the ruling changes. Replays of the recorded playtest live in packages/gm/test.
 *
 *   0123456789A
 * 0 ###########
 * 1 #AAAA#CCCC#   hall (A), arch (B), den (C); the gate sits on the arch-den edge
 * 2 #AAAABCCCC#   the winch that works the gate is in the hall at (1,3)
 * 3 #AAAA#CCCC#   the strongbox (locked, goblin has its key) is in the den at (9,1)
 * 4 ######SS###   the idol (portable) stands in the hall at (3,1)
 */
function caveContent(): ContentBundle {
  const raw = rawContent();
  const base = adventureData();
  const objects = [
    {
      id: 'gate',
      name: 'Gate',
      description: 'An iron gate between the arch and the den.',
      locationId: 'cave',
      place: {
        kind: 'door',
        between: [
          [5, 2],
          [6, 2],
        ],
      },
      state: 'closed',
      mechanism: {
        name: 'winch',
        verbs: ['turn', 'crank'],
        words: ['winch', 'handle'],
        opensTo: 'open',
        text: 'The chain rattles and the gate rises.',
        at: [1, 3],
      },
    },
    {
      id: 'strongbox',
      name: 'Strongbox',
      description: 'An iron-bound box bolted to the floor.',
      locationId: 'cave',
      place: { kind: 'feature', cell: [9, 1] },
      state: 'locked',
      keyHolders: ['goblin'],
    },
    {
      id: 'idol',
      name: 'Jade idol',
      description: 'A small green idol on a pedestal.',
      locationId: 'cave',
      place: { kind: 'feature', cell: [3, 1] },
      state: 'closed',
      portable: true,
    },
    ...(base['objects'] as Record<string, unknown>[]).filter((object) => object['id'] === 'chest'),
  ];
  const result = loadContent({
    ...raw,
    gameMasters: raw.gameMasters.map((file) =>
      file.path === 'gm/alpha.json'
        ? {
            ...file,
            data: {
              ...(file.data as Record<string, unknown>),
              defaultCampaignSettings: {
                ...((file.data as Record<string, unknown>)['defaultCampaignSettings'] as object),
                rulesLeniency: 'cinematic',
              },
            },
          }
        : file,
    ),
    adventures: [
      {
        path: 'adventures/test/adventure.json',
        data: adventureData({
          objects,
          objective: {
            text: 'Open the strongbox.',
            completeWhen: { objectId: 'strongbox', states: ['open', 'broken'] },
          },
        }),
      },
    ],
  });
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

function table(): Table {
  return new Table({ content: caveContent() });
}

function direct(
  t: Table,
  adjudicationId: number,
  consequences: ConsequenceInput[],
  purpose: ActionPurpose,
) {
  const ref = t.start(adjudicationId, 'adjudication');
  return t.gm({ type: 'ResolveWithoutRoll', payload: { ref, consequences, purpose } });
}

function message(result: ReturnType<Table['gm']>): string {
  return result.outcome === 'rejected' ? result.rejection.message : '';
}

function move(t: Table, characterId: string, col: number, row: number): void {
  t.ok(
    t.player(characterId === 'hero-1' ? 'host' : 'guest', {
      type: 'MoveCharacter',
      payload: { characterId, destination: { col, row } },
    }),
  );
}

/** Ends the current adjudication's presentation so the next action can be declared. */
function finish(t: Table, adjudicationId: number): void {
  t.narrateAndComplete(adjudicationId);
}

function count(t: Table, type: string): number {
  return t.session.getEventLog().filter((recorded) => recorded.event.type === type).length;
}

/** Opens the gate with the winch in the hall: a supported remote interaction. */
function openGate(t: Table): void {
  const a = t.declare('host', 'hero-1', 'interact', [], 'I crank the winch.')!;
  t.ok(direct(t, a, [{ category: 'environment', objectId: 'gate', state: 'open' }], 'operate'));
  finish(t, a);
}

describe('custody, condition and objectives stay distinct', () => {
  it('asking to take a locked box never opens it; the same request with the key does', () => {
    const t = table();
    openGate(t);
    move(t, 'hero-1', 5, 2);
    move(t, 'hero-1', 8, 1);
    const take = t.declare('host', 'hero-1', 'interact', ['strongbox'], 'Grab the box.')!;
    const opened = [
      { category: 'environment' as const, objectId: 'strongbox', state: 'open' as const },
    ];
    expect(message(direct(t, take, opened, 'acquire'))).toMatch(
      /^Does not follow from the action: environment strongbox -> open: To acquire something changes who holds it/,
    );
    // Labelled as anything else, the lock still holds: no key, no roll.
    expect(message(direct(t, take, opened, 'other'))).toMatch(
      /^Not possible now: environment strongbox -> open\. The strongbox \(strongbox\) is locked and hero does not carry its key/,
    );
    // Carrying it off cannot be represented: the box is not portable. Nothing changes.
    const carry = [
      {
        category: 'custody' as const,
        item: { kind: 'object' as const, objectId: 'strongbox' },
        to: 'hero-1',
      },
    ];
    expect(message(direct(t, take, carry, 'acquire'))).toMatch(/cannot be carried/);
    expect(t.state.objects['strongbox']).toMatchObject({ state: 'locked', carriedBy: null });
    expect(count(t, 'ObjectiveCompleted')).toBe(0);
    t.ok(direct(t, take, [], 'acquire'));
    finish(t, take);
    // Breaking a lock is never a no-roll side effect, even when force is what the player chose.
    const smash = t.declare('host', 'hero-1', 'improvise', ['strongbox'], 'Smash it.')!;
    expect(
      message(
        direct(
          t,
          smash,
          [{ category: 'environment', objectId: 'strongbox', state: 'broken' }],
          'force',
        ),
      ),
    ).toMatch(/locked: breaking it open is never automatic/);
    t.ok(direct(t, smash, [], 'force'));
    finish(t, smash);

    // The hostile goblin does not hand its key over for free...
    const ask = t.declare('host', 'hero-1', 'persuade', ['goblin'], 'Hand me that key.')!;
    const key = [
      {
        category: 'custody' as const,
        item: { kind: 'key' as const, objectId: 'strongbox' },
        to: 'hero-1',
      },
    ];
    expect(message(direct(t, ask, key, 'acquire'))).toMatch(/does not hand it over freely/);
    // ...but a won check can take it (here, a deft lift).
    t.ok(
      t.commit(ask, {
        ability: 'dexterity',
        skill: 'sleight-of-hand',
        purpose: 'acquire',
        permitted: [
          {
            category: 'custody',
            items: [{ kind: 'key', objectId: 'strongbox' }],
            recipients: ['hero-1'],
          },
        ],
        outcomes: { success: key, failure: [] },
      }),
    );
    t.ok(t.roll('host', ask, { method: 'manual', dice: [{ sides: 20, value: 20 }] }));
    t.ok(t.interpret(ask, key));
    expect(t.state.keys?.['strongbox']).toEqual(['hero-1']);
    // Receiving the key opened nothing.
    expect(t.state.objects['strongbox']?.state).toBe('locked');
    finish(t, ask);

    // The identical opening request now holds: the key opens its lock with no roll.
    const again = t.declare('host', 'hero-1', 'interact', ['strongbox'], 'Open the box.')!;
    t.ok(direct(t, again, opened, 'operate'));
    expect(t.state.objects['strongbox']?.state).toBe('open');
    expect(t.state.objectivesCompleted).toEqual(['objective']);
    expect(count(t, 'ObjectiveCompleted')).toBe(1);
    finish(t, again);
    // Completion is recorded once: shutting and reopening does not complete it again.
    const shut = t.declare('host', 'hero-1', 'interact', ['strongbox'], 'Shut it and open it.')!;
    t.ok(
      direct(
        t,
        shut,
        [
          { category: 'environment', objectId: 'strongbox', state: 'closed' },
          { category: 'environment', objectId: 'strongbox', state: 'open' },
        ],
        'operate',
      ),
    );
    expect(count(t, 'ObjectiveCompleted')).toBe(1);
    expect(t.session.projectFor('host').objectives).toMatchObject([
      { id: 'objective', complete: true },
    ]);
  });

  it('a pickup and a handover are tracked for every participant, in saves and on reconnect', () => {
    const t = table();
    const pick = t.declare('host', 'hero-1', 'interact', ['idol'], 'Pocket the idol.')!;
    t.ok(
      direct(
        t,
        pick,
        [{ category: 'custody', item: { kind: 'object', objectId: 'idol' }, to: 'hero-1' }],
        'acquire',
      ),
    );
    finish(t, pick);
    for (const player of ['host', 'guest']) {
      expect(t.session.projectFor(player).objects.find((o) => o.id === 'idol')).toMatchObject({
        carriedBy: 'hero-1',
        state: 'closed',
      });
    }
    const give = t.declare('host', 'hero-1', 'improvise', ['hero-2'], 'Catch!')!;
    t.ok(
      direct(
        t,
        give,
        [{ category: 'custody', item: { kind: 'object', objectId: 'idol' }, to: 'hero-2' }],
        'give',
      ),
    );
    finish(t, give);
    const restored = restoreSession(
      JSON.parse(JSON.stringify(createSaveFile(t.session))),
      caveContent(),
    );
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    expect(restored.session.getState().objects['idol']).toMatchObject({ carriedBy: 'hero-2' });
    expect(restored.session.projectFor('guest').objects.find((o) => o.id === 'idol')).toMatchObject(
      { carriedBy: 'hero-2' },
    );
  });
});

describe('knowledge is not access', () => {
  it('an object in a room the party has not seen cannot be picked: refused like an unknown id', () => {
    const t = table();
    // The strongbox is in the den, which the party has not seen from the hall (task #86).
    const pick = (targetId: string) =>
      t.player('host', {
        type: 'DeclareIntent',
        payload: {
          actorId: 'hero-1',
          intentType: 'improvise',
          targetIds: [targetId],
          text: 'Prise the lid.',
        },
      });
    const hidden = pick('strongbox');
    const unknown = pick('no-such-thing');
    t.rejected(hidden, 'unknown-target');
    t.rejected(unknown, 'unknown-target');
    if (hidden.outcome === 'rejected' && unknown.outcome === 'rejected') {
      expect(hidden.rejection.message.replace('strongbox', 'X')).toBe(
        unknown.rejection.message.replace('no-such-thing', 'X'),
      );
      expect(hidden.rejection.message).not.toMatch(/Den|den/);
    }
  });

  it('a control in this room works a door elsewhere: a supported remote interaction', () => {
    const t = table();
    const crank = t.declare('host', 'hero-1', 'interact', [], 'I crank the winch.')!;
    t.ok(
      direct(t, crank, [{ category: 'environment', objectId: 'gate', state: 'open' }], 'operate'),
    );
    expect(t.state.objects['gate']?.state).toBe('open');
  });

  it('an NPC helps only if they can do it and are willing; one fact changes the ruling', () => {
    const t = table();
    const ask = t.declare('host', 'hero-1', 'persuade', ['guard'], 'Would you work the winch?')!;
    const help = [
      { category: 'environment' as const, objectId: 'gate', state: 'open' as const, by: 'guard' },
    ];
    expect(message(direct(t, ask, help, 'operate'))).toMatch(
      /is indifferent: they do not do it for the actor with no roll/,
    );
    t.ok(
      direct(
        t,
        ask,
        [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }],
        'converse',
      ),
    );
    finish(t, ask);
    const again = t.declare('host', 'hero-1', 'persuade', ['guard'], 'Would you work the winch?')!;
    t.ok(direct(t, again, help, 'operate'));
    expect(t.state.objects['gate']?.state).toBe('open');
  });

  it('someone in another room is affected only when addressed and within earshot', () => {
    const t = table();
    openGate(t);
    move(t, 'hero-1', 5, 2);
    move(t, 'hero-1', 8, 1);
    const words = 'Anyone there? I have gold.';
    const unaddressed = t.declare('host', 'hero-1', 'talk', [], words)!;
    const calm = [
      { category: 'npc-attitude' as const, npcId: 'guard', attitude: 'friendly' as const },
    ];
    expect(message(direct(t, unaddressed, calm, 'converse'))).toMatch(
      /is not in the actor's room and the player did not address them/,
    );
    t.ok(direct(t, unaddressed, [], 'converse'));
    finish(t, unaddressed);
    // The same words, addressed to the guard in the hall, carry through the arch.
    const addressed = t.declare('host', 'hero-1', 'talk', ['guard'], words)!;
    t.ok(direct(t, addressed, calm, 'converse'));
    expect(t.state.creatures['guard']?.attitude).toBe('friendly');
  });

  it('an impossible check is refused before the roll: no roll, no alert, no fact', () => {
    const t = table();
    const shout = t.declare('host', 'hero-1', 'improvise', [], 'I bang my shield.')!;
    const check = {
      ability: 'strength' as const,
      skill: 'athletics' as const,
      purpose: 'other' as const,
      permitted: [
        {
          category: 'temporary-effect' as const,
          targetIds: ['goblin'],
          effects: ['distracted' as const],
        },
        { category: 'narrative-event' as const },
      ],
      outcomes: {
        success: [
          {
            category: 'temporary-effect' as const,
            targetId: 'goblin',
            effect: 'distracted' as const,
          },
        ],
        failure: [
          {
            category: 'narrative-event' as const,
            subjectIds: ['goblin'],
            text: 'The goblin is on alert.',
          },
        ],
      },
    };
    const refused = t.commit(shout, check);
    expect(message(refused)).toMatch(/^Not possible now: brute is not in the actor's room/);
    expect(t.record(shout).status).toBe('pending');
    expect(count(t, 'RollRequested')).toBe(0);
    expect(count(t, 'FactRecorded')).toBe(0);
    t.ok(
      t.gm({
        type: 'DeclineIntent',
        payload: {
          ref: { adjudicationId: shout, stage: 'adjudication', attempt: t.record(shout).attempt },
          reason: 'No.',
        },
      }),
    );
    finish(t, shout);
    // Aimed at the goblin, within earshot, the same check is fair.
    const aimed = t.declare('host', 'hero-1', 'improvise', ['goblin'], 'I bang my shield.')!;
    t.ok(t.commit(aimed, check));
    expect(t.record(aimed).status).toBe('awaiting-roll');
  });
});

describe('rolls need a changed approach to repeat', () => {
  it('the same failed check is refused; a changed circumstance allows it', () => {
    const t = table();
    const check = {
      ability: 'wisdom' as const,
      skill: 'insight' as const,
      purpose: 'search' as const,
      permitted: [{ category: 'discovery' as const, secretIds: ['guard-debt'] }],
      outcomes: {
        success: [{ category: 'discovery' as const, secretId: 'guard-debt' }],
        failure: [],
      },
    };
    const first = t.declare('host', 'hero-1', 'search', [], 'Study the room.')!;
    t.ok(t.commit(first, check));
    t.ok(t.roll('host', first, { method: 'manual', dice: [{ sides: 20, value: 1 }] }));
    t.ok(t.interpret(first, []));
    finish(t, first);
    const second = t.declare('host', 'hero-1', 'search', [], 'Look again, harder.')!;
    expect(message(t.commit(second, check))).toMatch(
      /^Repeats a settled check: hero-1 already tried this check/,
    );
    t.ok(t.commit(second, { ...check, advantage: 'advantage' }));
  });
});

/**
 * Post-R4b live regression: a failed check may be tried again only when something changed that
 * the check is about (the owner's review). The engine reads that from the world, never from words;
 * the GM shows a changed approach or cost through the check itself.
 */
describe('repeated checks compare what the check is about', () => {
  const plea = (failure: ConsequenceInput[] = []) => ({
    ability: 'charisma' as const,
    skill: 'persuasion' as const,
    purpose: 'converse' as const,
    dc: 13,
    permitted: [{ category: 'npc-attitude' as const, npcId: 'guard', maxSteps: 2 }],
    outcomes: {
      success: [
        { category: 'npc-attitude' as const, npcId: 'guard', attitude: 'friendly' as const },
      ],
      failure,
    },
  });

  /** Declares a plea to the guard, commits it, rolls a 1 and applies the failure outcome. */
  function failPlea(t: Table, failure: ConsequenceInput[] = []): number {
    const a = t.declare('host', 'hero-1', 'persuade', ['guard'], 'Please help me.')!;
    t.ok(t.commit(a, plea(failure)));
    t.ok(t.roll('host', a, { method: 'manual', dice: [{ sides: 20, value: 1 }] }));
    t.ok(t.interpret(a, failure));
    finish(t, a);
    return a;
  }

  const again = (t: Table) =>
    t.declare('host', 'hero-1', 'persuade', ['guard'], 'Please, I mean no harm.')!;

  it('the same plea right after it failed, with nothing changed, is refused', () => {
    const t = table();
    failPlea(t);
    expect(message(t.commit(again(t), plea()))).toMatch(/^Repeats a settled check/);
  });

  it('a different offer the GM rules as one (a modifier, another skill) is a new check', () => {
    const t = table();
    failPlea(t);
    const next = again(t);
    // A new label with the same modifier is the same check.
    expect(
      message(t.commit(next, { ...plea(), situational: { value: 0, label: 'a new plea' } })),
    ).toMatch(/^Repeats a settled check/);
    t.ok(t.commit(next, { ...plea(), situational: { value: 2, label: 'offers to be escorted' } }));
    expect(t.record(next).status).toBe('awaiting-roll');
  });

  it('a relevant change, the NPC turned hostile by the failure, allows a new attempt', () => {
    const t = table();
    failPlea(t, [{ category: 'npc-attitude', npcId: 'guard', attitude: 'hostile' }]);
    expect(t.state.creatures['guard']?.attitude).toBe('hostile');
    const next = again(t);
    t.ok(t.commit(next, { ...plea(), dc: 15 }));
    expect(t.record(next).status).toBe('awaiting-roll');
  });

  it('an unrelated change (the actor moves, an item changes hands) does not', () => {
    const t = table();
    failPlea(t);
    const guardRev = t.state.creatures['guard']!.rev;
    move(t, 'hero-1', 3, 2);
    const take = t.declare('host', 'hero-1', 'interact', [], 'I pick up the idol.')!;
    t.ok(
      direct(
        t,
        take,
        [{ category: 'custody', item: { kind: 'object', objectId: 'idol' }, to: 'hero-1' }],
        'acquire',
      ),
    );
    finish(t, take);
    // Handing the guard something bumps the guard's revision, but not what the plea is about.
    const give = t.declare('host', 'hero-1', 'interact', ['guard'], 'I give the guard the idol.')!;
    t.ok(
      direct(
        t,
        give,
        [{ category: 'custody', item: { kind: 'object', objectId: 'idol' }, to: 'guard' }],
        'give',
      ),
    );
    finish(t, give);
    expect(t.state.objects['idol']?.carriedBy).toBe('guard');
    expect(t.state.creatures['guard']!.rev).toBeGreaterThan(guardRev);
    expect(t.state.creatures['guard']?.attitude).toBe('indifferent');
    expect(message(t.commit(again(t), plea()))).toMatch(/^Repeats a settled check/);
  });

  it('an unchanged search and an unchanged lock stay refused, even after moving about', () => {
    const t = table();
    const search = {
      ability: 'wisdom' as const,
      skill: 'perception' as const,
      purpose: 'search' as const,
      permitted: [{ category: 'discovery' as const, secretIds: ['guard-debt'] }],
      outcomes: {
        success: [{ category: 'discovery' as const, secretId: 'guard-debt' }],
        failure: [],
      },
    };
    const look = t.declare('host', 'hero-1', 'search', [], 'I search the hall.')!;
    t.ok(t.commit(look, search));
    t.ok(t.roll('host', look, { method: 'manual', dice: [{ sides: 20, value: 1 }] }));
    t.ok(t.interpret(look, []));
    finish(t, look);
    move(t, 'hero-1', 2, 2);
    const lookAgain = t.declare('host', 'hero-1', 'search', [], 'I search the hall again.')!;
    expect(message(t.commit(lookAgain, search))).toMatch(/^Repeats a settled check/);
    t.ok(direct(t, lookAgain, [], 'search'));
    finish(t, lookAgain);

    openGate(t);
    move(t, 'hero-1', 5, 2);
    move(t, 'hero-1', 8, 1);
    const pick = {
      ability: 'dexterity' as const,
      skill: 'sleight-of-hand' as const,
      purpose: 'operate' as const,
      dc: 15,
      permitted: [
        { category: 'environment' as const, objectId: 'strongbox', states: ['closed' as const] },
      ],
      outcomes: {
        success: [
          { category: 'environment' as const, objectId: 'strongbox', state: 'closed' as const },
        ],
        failure: [],
      },
    };
    const first = t.declare('host', 'hero-1', 'interact', [], 'I pick the strongbox lock.')!;
    t.ok(t.commit(first, pick));
    t.ok(t.roll('host', first, { method: 'manual', dice: [{ sides: 20, value: 1 }] }));
    t.ok(t.interpret(first, []));
    finish(t, first);
    move(t, 'hero-1', 9, 2);
    const second = t.declare('host', 'hero-1', 'interact', [], 'I try the lock again.')!;
    expect(message(t.commit(second, pick))).toMatch(/^Repeats a settled check/);
  });

  describe('temporary effects: only the effects a bound names count', () => {
    // A check whose stakes are effects on two creatures: the guard and the second hero.
    const steady = {
      ability: 'charisma' as const,
      skill: 'performance' as const,
      purpose: 'other' as const,
      dc: 13,
      permitted: [
        {
          category: 'temporary-effect' as const,
          targetIds: ['guard', 'hero-2'],
          effects: ['distracted' as const, 'hindered' as const],
        },
      ],
      outcomes: {
        success: [
          {
            category: 'temporary-effect' as const,
            targetId: 'guard',
            effect: 'distracted' as const,
          },
        ],
        failure: [],
      },
    };

    /** Puts an effect on (or takes it off) a creature with a no-roll ruling. */
    function setEffect(t: Table, targetId: string, effect: string, apply = true): void {
      const a = t.declare('host', 'hero-1', 'improvise', [targetId], 'A moment passes.')!;
      t.ok(
        direct(
          t,
          a,
          [{ category: 'temporary-effect', targetId, effect, apply } as ConsequenceInput],
          'other',
        ),
      );
      finish(t, a);
    }

    function failSteady(t: Table): number {
      const a = t.declare('host', 'hero-1', 'improvise', ['guard'], 'I juggle for the guard.')!;
      t.ok(t.commit(a, steady));
      t.ok(t.roll('host', a, { method: 'manual', dice: [{ sides: 20, value: 1 }] }));
      t.ok(t.interpret(a, []));
      finish(t, a);
      return a;
    }

    const retry = (t: Table) =>
      t.commit(t.declare('host', 'hero-1', 'improvise', ['guard'], 'I juggle again.')!, steady);

    it('records each bounded effect on each bounded target, present or absent, in order', () => {
      const t = table();
      const failed = failSteady(t);
      expect(t.record(failed).stakes).toEqual([
        'effect:guard:distracted=off',
        'effect:guard:hindered=off',
        'effect:hero-2:distracted=off',
        'effect:hero-2:hindered=off',
      ]);
    });

    it('an unrelated effect coming and going on a bounded target does not reopen the check', () => {
      const t = table();
      failSteady(t);
      setEffect(t, 'guard', 'inspired');
      setEffect(t, 'hero-2', 'inspired');
      expect(t.state.creatures['guard']?.effects).toEqual(['inspired']);
      expect(message(retry(t))).toMatch(/^Repeats a settled check/);
    });

    it('the bounded effect changing on either bounded target reopens it', () => {
      const first = table();
      failSteady(first);
      setEffect(first, 'guard', 'hindered');
      first.ok(retry(first));

      const second = table();
      failSteady(second);
      setEffect(second, 'hero-2', 'hindered');
      second.ok(retry(second));
    });

    it('an effect that came and went again leaves the stakes as they were', () => {
      const t = table();
      failSteady(t);
      setEffect(t, 'hero-2', 'hindered');
      setEffect(t, 'hero-2', 'hindered', false);
      expect(t.state.creatures['hero-2']?.effects).toEqual([]);
      expect(message(retry(t))).toMatch(/^Repeats a settled check/);
    });

    /** The same check with other bounds, outcomes kept inside them. */
    function variant(
      targetIds: string[],
      effects: ('distracted' | 'hindered')[],
    ): Partial<CheckSpecInput> {
      return {
        ...steady,
        permitted: [{ category: 'temporary-effect' as const, targetIds, effects }],
        outcomes: {
          success: [
            {
              category: 'temporary-effect' as const,
              targetId: targetIds[0]!,
              effect: effects[0]!,
            },
          ],
          failure: [],
        },
      };
    }

    it('the same check against another target or with another effect is a new check', () => {
      const t = table();
      const first = t.declare('host', 'hero-1', 'improvise', ['guard'], 'I juggle for the guard.')!;
      const onGuard = variant(['guard'], ['distracted']);
      t.ok(t.commit(first, onGuard));
      t.ok(t.roll('host', first, { method: 'manual', dice: [{ sides: 20, value: 1 }] }));
      t.ok(t.interpret(first, []));
      finish(t, first);
      const next = t.declare('host', 'hero-1', 'improvise', ['hero-2'], 'I juggle for my friend.')!;
      expect(message(t.commit(next, onGuard))).toMatch(/^Repeats a settled check/);
      t.ok(t.commit(next, variant(['hero-2'], ['distracted'])));

      const u = table();
      const one = u.declare('host', 'hero-1', 'improvise', ['guard'], 'I juggle for the guard.')!;
      u.ok(u.commit(one, onGuard));
      u.ok(u.roll('host', one, { method: 'manual', dice: [{ sides: 20, value: 1 }] }));
      u.ok(u.interpret(one, []));
      finish(u, one);
      const other = u.declare('host', 'hero-1', 'improvise', ['guard'], 'I trip the guard.')!;
      u.ok(u.commit(other, variant(['guard'], ['hindered'])));
    });

    it('equivalent bounds in another order are still the same check', () => {
      const t = table();
      failSteady(t);
      const reordered = {
        ...steady,
        permitted: [
          {
            category: 'temporary-effect' as const,
            targetIds: ['hero-2', 'guard'],
            effects: ['hindered' as const, 'distracted' as const],
          },
        ],
      };
      expect(
        message(
          t.commit(t.declare('host', 'hero-1', 'improvise', ['guard'], 'Again.')!, reordered),
        ),
      ).toMatch(/^Repeats a settled check/);
    });

    it('save and restore keep the comparison', () => {
      const t = table();
      const failed = failSteady(t);
      setEffect(t, 'guard', 'inspired');
      const restored = restoreSession(
        JSON.parse(JSON.stringify(createSaveFile(t.session))),
        caveContent(),
      );
      if (!restored.ok) throw new Error(restored.problems.join('\n'));
      const state = restored.session.getState();
      expect(state.adjudications[String(failed)]?.stakes).toEqual(t.record(failed).stakes);
      expect(state.creatures['guard']?.effects).toEqual(['inspired']);
    });
  });

  it('a naming check about another creature is a new check', () => {
    const naming = (entityId: string) => ({
      ability: 'charisma' as const,
      skill: 'persuasion' as const,
      purpose: 'converse' as const,
      dc: 12,
      permitted: [{ category: 'rename-entity' as const, entityIds: [entityId] }],
      outcomes: {
        success: [{ category: 'rename-entity' as const, entityId, name: 'Old Friend' }],
        failure: [],
      },
    });
    const t = table();
    const first = t.declare('host', 'hero-1', 'talk', ['guard'], 'Tell me your name.')!;
    t.ok(t.commit(first, naming('guard')));
    t.ok(t.roll('host', first, { method: 'manual', dice: [{ sides: 20, value: 1 }] }));
    t.ok(t.interpret(first, []));
    finish(t, first);
    const next = t.declare('host', 'hero-1', 'talk', ['hero-2'], 'And you, friend?')!;
    expect(message(t.commit(next, naming('guard')))).toMatch(/^Repeats a settled check/);
    t.ok(t.commit(next, naming('hero-2')));
  });

  it('save and restore keep what the failed check was about', () => {
    const t = table();
    failPlea(t);
    const failed = Object.values(t.state.adjudications).find((record) => record.roll !== null)!;
    expect(failed.stakes).toEqual(['attitude:guard=indifferent']);
    const restored = restoreSession(
      JSON.parse(JSON.stringify(createSaveFile(t.session))),
      caveContent(),
    );
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    const after = Object.values(restored.session.getState().adjudications).find(
      (record) => record.id === failed.id,
    );
    expect(after?.stakes).toEqual(['attitude:guard=indifferent']);
  });

  it('a save from before stakes were recorded keeps the earlier rule', () => {
    const t = table();
    failPlea(t, [{ category: 'npc-attitude', npcId: 'guard', attitude: 'hostile' }]);
    const save = JSON.parse(JSON.stringify(createSaveFile(t.session))) as {
      state: { adjudications: Record<string, { stakes?: unknown }> };
    };
    for (const record of Object.values(save.state.adjudications)) delete record.stakes;
    const restored = restoreSession(save, caveContent());
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    const failed = Object.values(restored.session.getState().adjudications).find(
      (record) => record.roll !== null,
    );
    expect(failed?.stakes).toBeNull();
  });
});
