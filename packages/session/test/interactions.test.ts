import { loadContent, type ContentBundle } from '@btb/content';
import { interactionRawContent } from '@btb/content/testing';
import type { ConsequenceInput } from '@btb/rules';
import { describe, expect, it } from 'vitest';
import { availableInteractions, createSaveFile, restoreSession } from '../src';
import { Table } from './table';

/**
 * ADR 0024 R3 on the fixture cave (`interactionAdventureData`): authored interactions on objects,
 * an NPC and a room; checked and automatic resolutions; authored outcomes and text; conditional
 * availability; a hidden container found and then opened as a separate action. Neutral content.
 */
function content(overrides: Record<string, unknown> = {}): ContentBundle {
  const result = loadContent(interactionRawContent(overrides));
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

function table(gm = 'alpha'): Table {
  return new Table({ content: content(), gm });
}

function message(result: ReturnType<Table['gm']>): string {
  return result.outcome === 'rejected' ? result.rejection.message : '';
}

function count(t: Table, type: string): number {
  return t.session.getEventLog().filter((recorded) => recorded.event.type === type).length;
}

/** The GM applies an authored no-roll interaction. */
function useInteraction(
  t: Table,
  adjudicationId: number,
  interactionId: string,
  consequences: ConsequenceInput[] = [],
  purpose: 'operate' | 'question' | 'other' = 'operate',
) {
  const ref = t.start(adjudicationId, 'adjudication');
  return t.gm({
    type: 'ResolveWithoutRoll',
    payload: { ref, consequences, purpose, interactionId },
  });
}

/** The GM commits an authored interaction's check, by id (and optionally a check to match). */
function commitInteraction(
  t: Table,
  adjudicationId: number,
  interactionId: string,
  check?: Record<string, unknown>,
) {
  const ref = t.start(adjudicationId, 'adjudication');
  return t.gm({
    type: 'CommitCheck',
    payload: { ref, interactionId, ...(check ? { check: check as never } : {}) },
  });
}

const d20 = (value: number) => ({
  method: 'manual' as const,
  dice: [{ sides: 20 as const, value }],
});

describe('authored interactions (ADR 0024 R3)', () => {
  it('lists what is available to the actor now: reach, discovery and requirements', () => {
    const t = table();
    const ids = (targets: string[] = []) =>
      availableInteractions(t.session.world, t.state, 'hero-1', targets).map((i) => i.id);
    // The loose stone is hidden; the den's interaction needs someone in the den.
    expect(ids()).toEqual(['oil-winch', 'force-winch', 'pick-strongbox', 'bribe-guard']);
  });

  it('resolves an automatic interaction with exactly its authored outcome and records it', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'interact', ['winch'], 'I oil the winch.')!;
    const result = t.ok(useInteraction(t, a, 'oil-winch'));
    expect(t.eventTypes(result)).toEqual(
      expect.arrayContaining(['AdventureStateChanged', 'InteractionResolved', 'AdjudicationEnded']),
    );
    expect(t.state.adventureState['winch']?.value).toBe('freed');
    expect(t.state.interactionsSucceeded).toEqual(['oil-winch']);
    expect(t.record(a)).toMatchObject({ interactionId: 'oil-winch', interactionResult: 'success' });
    const resolved = t.session
      .getEventLog()
      .find((recorded) => recorded.event.type === 'InteractionResolved')!;
    expect(resolved.audience).toEqual({ kind: 'server' });
    t.narrateAndComplete(a);
  });

  it('offers alternative solutions to one problem: a check that succeeds also frees the winch', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'interact', ['winch'], 'I heave on the crank.')!;
    const committed = t.ok(commitInteraction(t, a, 'force-winch'));
    expect(t.eventTypes(committed)).toEqual(['CheckCommitted', 'RollRequested']);
    const check = t.record(a).check!;
    expect(check).toMatchObject({
      ability: 'strength',
      skill: 'athletics',
      dc: 14,
      interpretation: 'committed',
      outcomes: {
        success: [{ category: 'set-state', id: 'winch', value: 'freed' }],
        failure: [{ category: 'set-state', id: 'winch', value: 'broken' }],
      },
    });
    // Nothing authored about the failure is on the table before the roll.
    expect(JSON.stringify(t.session.eventsFor('guest', 0))).not.toContain('broken');
    t.ok(t.roll('host', a, d20(18)));
    expect(t.state.adventureState['winch']?.value).toBe('freed');
    expect(t.state.interactionsSucceeded).toEqual(['force-winch']);
    expect(t.record(a).status).toBe('resolved');
  });

  it('adjusts an authored DC by the campaign difficulty and by nothing else', () => {
    for (const [difficulty, dc] of [
      ['story', 11],
      ['normal', 14],
      ['hard', 16],
      ['brutal', 18],
    ] as const) {
      const t = table();
      t.ok(
        t.player('host', {
          type: 'ChangeCampaignSettings',
          payload: { overrides: { difficulty } },
        }),
      );
      const a = t.declare('host', 'hero-1', 'interact', ['winch'], 'I heave on the crank.')!;
      t.ok(commitInteraction(t, a, 'force-winch'));
      expect(t.record(a).check?.dc).toBe(dc);
    }
  });

  it('applies the authored failure, after which the interactions that needed a jam are gone', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'interact', ['winch'], 'I wrench the winch.')!;
    t.ok(commitInteraction(t, a, 'force-winch'));
    t.ok(t.roll('host', a, d20(1)));
    expect(t.state.adventureState['winch']?.value).toBe('broken');
    expect(t.state.interactionsSucceeded).toEqual([]);
    expect(t.record(a).interactionResult).toBe('failure');
    t.narrateAndComplete(a);
    // Conditional availability: both need the winch jammed.
    const b = t.declare('host', 'hero-1', 'interact', ['winch'], 'I oil the winch.')!;
    const refused = useInteraction(t, b, 'oil-winch');
    expect(refused).toMatchObject({ rejection: { code: 'precondition-failed' } });
    expect(message(refused)).toMatch(/^Not possible now: .*oil-winch.*not available now/);
    expect(message(commitInteraction(t, b, 'force-winch'))).toMatch(/not available now/);
    expect(t.state.adventureState['winch']?.value).toBe('broken');
  });

  it('rejects unauthorized outcomes and changed authored checks', () => {
    // Each refusal uses an attempt; a fresh table per few keeps within the attempt limit.
    let t = table();
    let a = t.declare('host', 'hero-1', 'interact', ['winch'], 'I work at the winch.')!;
    const fresh = () => {
      t = table();
      a = t.declare('host', 'hero-1', 'interact', ['winch'], 'I work at the winch.')!;
    };
    // Extra or substituted outcomes with an interaction.
    expect(
      message(
        useInteraction(t, a, 'oil-winch', [
          { category: 'set-state', id: 'winch', value: 'freed' },
          { category: 'narrative-event', text: 'A bonus.', subjectIds: [] },
        ]),
      ),
    ).toMatch(/^Not permitted: oil-winch applies exactly its authored outcomes/);
    // A checked interaction resolved with no roll, and a no-roll one rolled.
    expect(message(useInteraction(t, a, 'force-winch'))).toMatch(
      /decided by its authored check \(DC 14\)/,
    );
    expect(message(commitInteraction(t, a, 'oil-winch'))).toMatch(/needs no roll/);
    fresh();
    // A lower DC, another skill, advantage or other outcomes are all refused, never adjusted.
    const authored = {
      ability: 'strength',
      skill: 'athletics',
      dc: 14,
      successText: 'It gives.',
      failureText: 'It holds.',
      permitted: [],
      outcomes: { success: [], failure: [] },
    };
    for (const [change, pattern] of [
      [{ dc: 11 }, /changes its dc \(11, authored 14\)/],
      [{ skill: 'acrobatics' }, /changes its skill/],
      [{ advantage: 'advantage' }, /changes its advantage/],
      [{ situational: { value: 2, label: 'Clever' } }, /changes its situational modifier/],
      [
        {
          outcomes: {
            success: [{ category: 'narrative-event', text: 'A bonus.', subjectIds: [] }],
            failure: [],
          },
        },
        /changes its outcomes/,
      ],
    ] as const) {
      fresh();
      expect(message(commitInteraction(t, a, 'force-winch', { ...authored, ...change }))).toMatch(
        pattern,
      );
    }
    // Authored state never moves by a GM's own ruling.
    fresh();
    const ref = t.start(a, 'adjudication');
    expect(
      message(
        t.gm({
          type: 'ResolveWithoutRoll',
          payload: {
            ref,
            consequences: [{ category: 'set-state', id: 'winch', value: 'freed' }],
            purpose: 'operate',
          },
        }),
      ),
    ).toMatch(/changes only through the adventure's own interactions/);
    // The exact authored check by id, with a matching proposal, is fine.
    fresh();
    t.ok(commitInteraction(t, a, 'force-winch', authored));
    expect(t.record(a).check?.dc).toBe(14);
    expect(t.state.adventureState['winch']?.value).toBe('jammed');
  });

  it('tells an authored check in disguise from a different approach with the same skill', () => {
    const rejected = (
      object: string,
      text: string,
      check: Parameters<Table['commit']>[1],
      type: 'interact' | 'improvise' | 'persuade' = 'interact',
    ) => {
      const t = table();
      const a = t.declare('host', 'hero-1', type, [object], text)!;
      return { t, a, result: t.commit(a, check) };
    };
    const lock = { ability: 'dexterity', skill: 'sleight-of-hand', tool: 'thieves-tools', dc: 10 };
    // The authored check's own effect (the strongbox unlocked) at a GM DC: refused, whether the
    // effect is an outcome or only within the bounds interpretation could use.
    for (const shape of [
      {
        permitted: [{ category: 'environment', objectId: 'strongbox', states: ['closed'] }],
        outcomes: {
          success: [{ category: 'environment', objectId: 'strongbox', state: 'closed' }],
          failure: [],
        },
      },
      {
        permitted: [{ category: 'environment', objectId: 'strongbox', states: ['closed'] }],
        outcomes: { success: [], failure: [] },
      },
    ] as const) {
      const { result } = rejected('strongbox', 'I work the lock with a bent nail.', {
        ...lock,
        purpose: 'operate',
        ...shape,
      } as never);
      expect(message(result)).toMatch(
        /^Not permitted: This is the authored interaction pick-strongbox .*DC 15\). Request it with interactionId pick-strongbox/,
      );
    }
    // Winning the guard over with the authored skill is the authored check, whatever its label.
    expect(message(rejected('guard', 'I flatter the guard.', {}, 'persuade').result)).toMatch(
      /authored interaction bribe-guard .*DC 12/,
    );

    // The same skill on the same object for another purpose: climbing onto the winch to reach a
    // ledge is Strength (Athletics), but it frees nothing, so it is the GM's ruling at the GM's DC.
    const climb = rejected(
      'winch',
      'I climb onto the winch to reach the ledge.',
      {
        ability: 'strength',
        skill: 'athletics',
        dc: 10,
        purpose: 'other',
        permitted: [{ category: 'narrative-event' }],
        outcomes: {
          success: [{ category: 'narrative-event', text: 'You reach the ledge.', subjectIds: [] }],
          failure: [],
        },
      },
      'improvise',
    );
    let t = climb.t;
    t.ok(climb.result);
    expect(t.record(climb.a)).toMatchObject({ interactionId: null, check: { dc: 10 } });
    t.ok(t.roll('host', climb.a, d20(15)));
    t.ok(
      t.interpret(climb.a, [
        { category: 'narrative-event', text: 'You reach the ledge.', subjectIds: [] },
      ]),
    );
    // Nothing authored happened, and forcing the winch is still there to try at its own DC.
    expect(t.state.adventureState['winch']?.value).toBe('jammed');
    expect(t.state.interactionsSucceeded).toEqual([]);
    t.narrateAndComplete(climb.a);
    const force = t.declare('host', 'hero-1', 'interact', ['winch'], 'I heave on the winch.')!;
    t.ok(commitInteraction(t, force, 'force-winch'));
    expect(t.record(force).check?.dc).toBe(14);

    // Talking with the authored skill that wins nothing lasting is the GM's too.
    const chat = rejected(
      'guard',
      'I chat with the guard about the weather.',
      {
        dc: 8,
        purpose: 'converse',
        permitted: [{ category: 'narrative-event' }],
        outcomes: {
          success: [
            {
              category: 'narrative-event',
              text: 'The guard grumbles about the damp.',
              subjectIds: ['guard'],
            },
          ],
          failure: [],
        },
      },
      'persuade',
    );
    t = chat.t;
    t.ok(chat.result);
    expect(t.record(chat.a).interactionId).toBeNull();
  });

  it('never performs an interaction that the player only asks about', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'interact', ['winch'], 'Could I oil the winch?')!;
    expect(message(useInteraction(t, a, 'oil-winch', [], 'question'))).toMatch(
      /^Does not follow from the action: A question about an action does not perform it/,
    );
    expect(t.state.adventureState['winch']?.value).toBe('jammed');
    expect(message(useInteraction(t, a, 'no-such-interaction'))).toMatch(
      /no interaction "no-such-interaction"/,
    );
  });

  it('keeps creative improvisation outside authored interactions', () => {
    const t = table();
    // A different approach to the same winch (climbing it to look around) is the GM's to rule.
    const a = t.declare('host', 'hero-1', 'improvise', ['winch'], 'I climb the winch to look.')!;
    t.ok(
      t.commit(a, {
        ability: 'dexterity',
        skill: 'acrobatics',
        dc: 10,
        purpose: 'other',
        permitted: [{ category: 'narrative-event' }],
        outcomes: {
          success: [
            { category: 'narrative-event', text: 'From up high you see the den.', subjectIds: [] },
          ],
          failure: [],
        },
      }),
    );
    t.ok(t.roll('host', a, d20(15)));
    t.ok(
      t.interpret(a, [
        { category: 'narrative-event', text: 'From up high you see the den.', subjectIds: [] },
      ]),
    );
    expect(t.record(a).interactionId).toBeNull();
    expect(t.state.interactionsSucceeded).toEqual([]);
  });

  it('uses tool proficiency: the bonus once, and advantage with the skill as well', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'interact', ['strongbox'], 'I pick the lock.')!;
    t.ok(commitInteraction(t, a, 'pick-strongbox'));
    const record = t.record(a);
    expect(record.check).toMatchObject({ tool: 'thieves-tools', skill: 'sleight-of-hand' });
    expect(record.request?.modifiers.map((m) => m.label)).toEqual([
      'Dexterity',
      "Proficiency (Thieves' Tools)",
    ]);
    expect(record.request?.terms[0]).toMatchObject({ count: 2, keep: { which: 'highest' } });
    const rolled = t.session.getEventLog().find((r) => r.event.type === 'RollRequested')!;
    expect(rolled.event.payload).toMatchObject({ tool: 'thieves-tools' });
    t.ok(
      t.roll('host', a, {
        method: 'manual',
        dice: [
          { sides: 20, value: 15 },
          { sides: 20, value: 3 },
        ],
      }),
    );
    expect(t.state.objects['strongbox']?.state).toBe('closed');
  });

  it('works an NPC interaction and a room interaction, each only where it can be done', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'persuade', ['guard'], 'Here, for your trouble.')!;
    t.ok(commitInteraction(t, a, 'bribe-guard'));
    t.ok(t.roll('host', a, d20(17)));
    expect(t.state.creatures['guard']?.attitude).toBe('friendly');
    t.narrateAndComplete(a);
    const b = t.declare('host', 'hero-1', 'interact', [], 'I put my ear to the floor.')!;
    expect(message(useInteraction(t, b, 'listen-den', [], 'other'))).toMatch(
      /can be done only in the Den/,
    );
  });

  it('keeps an accomplished check accomplished, across save and restore', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'persuade', ['guard'], 'A coin for you.')!;
    t.ok(commitInteraction(t, a, 'bribe-guard'));
    t.ok(t.roll('host', a, d20(17)));
    t.narrateAndComplete(a);
    const b = t.declare('host', 'hero-1', 'interact', ['winch'], 'I oil the winch.')!;
    t.ok(useInteraction(t, b, 'oil-winch'));
    t.narrateAndComplete(b);

    const save = createSaveFile(t.session);
    const restored = restoreSession(JSON.parse(JSON.stringify(save)), content());
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    const state = restored.session.getState();
    expect(state.interactionsSucceeded).toEqual(['bribe-guard', 'oil-winch']);
    expect(state.adventureState['winch']?.value).toBe('freed');
    expect(state.creatures['guard']?.attitude).toBe('friendly');

    // Saves from before R3 restore with nothing accomplished.
    const legacy = JSON.parse(JSON.stringify(save)) as { state: Record<string, unknown> };
    delete legacy.state['interactionsSucceeded'];
    const old = restoreSession(legacy, content());
    if (!old.ok) throw new Error(old.problems.join('\n'));
    expect(old.session.getState().interactionsSucceeded).toEqual([]);

    // A succeeded check is never rolled again, even when its requirement still holds.
    const c = t.declare('host', 'hero-1', 'persuade', ['guard'], 'Another coin?')!;
    expect(message(commitInteraction(t, c, 'bribe-guard'))).toMatch(
      /^Repeats a settled check: .*already succeeded and stays accomplished/,
    );
  });
});

describe('discovering is not interacting (ADR 0024 R3)', () => {
  function find(t: Table): number {
    const a = t.declare('host', 'hero-1', 'search', [], 'I search the corners.')!;
    const ref = t.start(a, 'adjudication');
    t.ok(
      t.gm({
        type: 'ResolveWithoutRoll',
        payload: {
          ref,
          consequences: [{ category: 'discovery', secretId: 'stone-cache' }],
          purpose: 'search',
        },
      }),
    );
    t.narrateAndComplete(a);
    return a;
  }

  it('hides a concealed container and its contents until found, then shows it closed and full', () => {
    const t = table();
    const objects = (playerId: string) =>
      t.session.projectFor(playerId).objects.map((object) => object.id);
    expect(objects('host')).not.toContain('loose-stone');
    expect(objects('host')).not.toContain('coin');
    // Unfound: nobody can open it or take what is in it.
    const a = t.declare('host', 'hero-1', 'interact', [], 'I lift a flagstone.')!;
    expect(message(useInteraction(t, a, 'open-cache'))).toMatch(/has not been found/);
    const ref = t.start(a, 'adjudication');
    expect(
      message(
        t.gm({
          type: 'ResolveWithoutRoll',
          payload: {
            ref,
            consequences: [
              { category: 'custody', item: { kind: 'object', objectId: 'coin' }, to: 'hero-1' },
            ],
            purpose: 'acquire',
          },
        }),
      ),
    ).toMatch(/has not been found/);
    t.ok(
      t.gm({
        type: 'DeclineIntent',
        payload: { ref: t.start(a, 'adjudication'), reason: 'Nothing obvious.' },
      }),
    );
    t.narrateAndComplete(a);

    // Inside an unfound container: refused exactly as an id that does not exist.
    t.rejected(
      t.player('host', {
        type: 'DeclareIntent',
        payload: {
          actorId: 'hero-1',
          intentType: 'interact',
          targetIds: ['coin'],
          text: 'I take it.',
        },
      }),
      'unknown-target',
    );

    find(t);
    // Found: the stone is seen, closed; the coin is still inside, unseen and untaken.
    expect(t.state.objects['loose-stone']?.state).toBe('closed');
    expect(objects('guest')).toContain('loose-stone');
    expect(objects('guest')).not.toContain('coin');
    expect(t.state.objects['coin']?.carriedBy).toBeNull();
    expect(count(t, 'ObjectStateChanged')).toBe(0);
    expect(count(t, 'ItemTransferred')).toBe(0);

    // Taking the coin is a separate action: refused while the stone is shut.
    const b = t.declare('host', 'hero-1', 'interact', ['loose-stone'], 'I grab the coin.')!;
    const ref2 = t.start(b, 'adjudication');
    expect(
      message(
        t.gm({
          type: 'ResolveWithoutRoll',
          payload: {
            ref: ref2,
            consequences: [
              { category: 'custody', item: { kind: 'object', objectId: 'coin' }, to: 'hero-1' },
            ],
            purpose: 'acquire',
          },
        }),
      ),
    ).toMatch(/inside the loose stone \(loose-stone\), which is closed/);
    // Opening it is its own choice.
    t.ok(useInteraction(t, b, 'open-cache'));
    t.narrateAndComplete(b);
    expect(t.state.objects['loose-stone']?.state).toBe('open');
    expect(objects('guest')).toContain('coin');
    expect(t.state.objects['coin']?.carriedBy).toBeNull();

    const c = t.declare('host', 'hero-1', 'interact', ['coin'], 'I take the coin.')!;
    const ref3 = t.start(c, 'adjudication');
    t.ok(
      t.gm({
        type: 'ResolveWithoutRoll',
        payload: {
          ref: ref3,
          consequences: [
            { category: 'custody', item: { kind: 'object', objectId: 'coin' }, to: 'hero-1' },
          ],
          purpose: 'acquire',
        },
      }),
    );
    expect(t.state.objects['coin']?.carriedBy).toBe('hero-1');
  });

  it('keeps unfound interactions, requirements, outcomes and authored text out of every client', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'interact', ['winch'], 'I heave at the winch.')!;
    t.ok(commitInteraction(t, a, 'force-winch'));
    t.ok(t.roll('host', a, d20(18)));
    t.narrateAndComplete(a);
    for (const playerId of ['host', 'guest']) {
      const seen = JSON.stringify([
        t.session.projectFor(playerId),
        t.session.eventsFor(playerId, 0),
      ]);
      for (const canary of [
        'force-winch',
        'oil-winch',
        'open-cache',
        'stone-cache',
        'loose-stone',
        'SECRET-FAILURE-TEXT',
        'broken',
        'interactionId',
        'InteractionResolved',
        'CheckCommitted',
        'Bribe the guard',
      ]) {
        expect(seen).not.toContain(canary);
      }
    }
  });
});
