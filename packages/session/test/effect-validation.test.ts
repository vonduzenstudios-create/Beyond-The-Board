import { loadContent, type ContentBundle } from '@btb/content';
import { adventureData, rawContent } from '@btb/content/testing';
import type { ActionPurpose, ConsequenceInput } from '@btb/rules';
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
  it('an object in another room is out of reach; the same change works from beside it', () => {
    const t = table();
    // The strongbox is known (the den is in view through the arch) but across the hall.
    const far = t.declare('host', 'hero-1', 'improvise', ['strongbox'], 'Prise the lid.')!;
    expect(
      message(
        direct(
          t,
          far,
          [{ category: 'environment', objectId: 'strongbox', state: 'closed' }],
          'operate',
        ),
      ),
    ).toMatch(/^Not possible now: .*hero in the Hall cannot reach the strongbox in the Den/);
    t.ok(direct(t, far, [], 'operate'));
    finish(t, far);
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
