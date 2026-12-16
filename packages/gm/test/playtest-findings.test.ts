import { loadContent, type ContentBundle } from '@btb/content';
import { roomsRawContent } from '@btb/content/testing';
import { describe, expect, it } from 'vitest';
import {
  adjudicationContext,
  groundingProblem,
  localRuling,
  Playtest,
  type NarrationContext,
} from '../src';
import { GM_IDS, realContent } from './content';
import { answer, says, ScriptedProvider } from './scripted';

/**
 * Live playtest findings folded into R4b (owner, 2026-12-16), reproduced on the neutral rooms
 * fixture with no adventure or character names in the engine: repeated description in dialogue,
 * an NPC narrated still holding what it handed over, a lock check that ignored the key in hand,
 * and a hostile NPC volunteering a guarded secret.
 */
function fixture(): ContentBundle {
  const result = loadContent(roomsRawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

function playtest(gameMasterId = 'alpha', content = fixture()) {
  const provider = new ScriptedProvider();
  const t = new Playtest({
    content,
    gameMasterId,
    adventureId: 'test-rooms',
    characterIds: ['hero-1'],
    provider,
  });
  return { t, provider };
}

const cellKey = { kind: 'key', objectId: 'cell-door' } as const;

async function receiveKey(t: Playtest, provider: ScriptedProvider): Promise<number> {
  provider.adjudicateOnce.push(
    answer({
      kind: 'resolve_without_roll',
      purpose: 'acquire',
      consequences: [{ category: 'custody', item: cellKey, from: 'porter', to: 'hero-1' }],
      narration: 'The porter works a key off his ring and hands it over.',
    }),
  );
  const id = t.declare('Could I have the key to the cell?', 'talk', ['porter'], 'hero-1');
  await t.settle();
  return id;
}

async function walkTo(t: Playtest, col: number): Promise<void> {
  for (const step of [5, 8].filter((c) => c <= col)) {
    t.move(step, 2, 'hero-1');
    await t.settle();
  }
}

/** A check to pick the cell lock, as the live GM proposed it. */
function pickCheck(purpose: 'operate' | 'force') {
  return answer({
    kind: 'request_check',
    check: {
      ability: 'dexterity',
      skill: 'sleight-of-hand',
      dc: 15,
      purpose,
      advantage: 'none',
      revealDc: true,
      successText: 'The lock gives.',
      failureText: 'The lock holds.',
      permitted: [{ category: 'environment', objectId: 'cell-door', states: ['closed'] }],
      outcomes: {
        success: [{ category: 'environment', objectId: 'cell-door', state: 'closed' }],
        failure: [],
      },
      interpretation: 'committed',
      preconditions: [],
    },
  });
}

describe('ownership in prose (finding 2)', () => {
  it('a pronoun sentence or the authored look of the item is caught after a handover', async () => {
    const { t, provider } = playtest();
    const id = await receiveKey(t, provider);
    const record = t.state.adjudications[String(id)] ?? Object.values(t.state.adjudications)[0]!;
    const problem = (text: string) => groundingProblem(t.session.world, t.state, record, text);
    expect(
      problem('The porter nods. He tightens his grip on the ring of iron keys.'),
    ).toBeDefined();
    expect(problem('The porter jangles his keys and frowns.')).toBeDefined();
    // Not about the porter holding it: the hero holds it, or the porter only looks at it.
    expect(problem('The porter watches as your hand closes on the key.')).toBeUndefined();
    expect(problem('The porter smiles. "Mind the step."')).toBeUndefined();
  });

  it('earlier lines the ownership record now contradicts are left out of the conversation', async () => {
    const { t, provider } = playtest();
    // An earlier turn narrated the porter holding his keys (true then, or simply wrong).
    provider.narrateOnce.push(says('The porter smiles. He jangles his ring of iron keys.'));
    t.declare('Good evening.', 'talk', ['porter'], 'hero-1');
    await t.settle();
    await receiveKey(t, provider);
    const id = t.declare('Thank you.', 'talk', ['porter'], 'hero-1');
    const record = t.state.adjudications[String(id)]!;
    const { context } = adjudicationContext(t.session.world, t.state, record, 1, 'A');
    const heard = context.recent.map((exchange) => exchange.heard).join(' ');
    expect(heard).toContain('The porter smiles.');
    expect(heard).not.toContain('jangles');
    const porter = context.scene.creatures.find((c) => c.id === 'porter')!;
    expect(porter.handedOver?.[0]?.lookedLike).toBe('a ring of iron keys on a cord');
  });
});

describe('dialogue presentation (finding 1)', () => {
  it('an NPC the table has met is not described again in later narration', async () => {
    const { t, provider } = playtest();
    const contexts: NarrationContext[] = [];
    const capture = (context: NarrationContext) => {
      contexts.push(context);
      return says('"Evening."')();
    };
    provider.narrateOnce.push(capture, capture);
    t.declare('Good evening.', 'talk', ['porter'], 'hero-1');
    await t.settle();
    t.declare('Busy night?', 'talk', ['porter'], 'hero-1');
    await t.settle();
    const [first, second] = contexts.map((c) => c.scene.creatures.find((x) => x.id === 'porter')!);
    expect(first!.description).toContain('CANARY-PORTER-LOOKS');
    expect(second!.description).toBeUndefined();
    expect(second!.introduced).toBe(true);
  });
});

describe('a lock its key settles (finding 3)', () => {
  it('unlocking with the key in hand needs no check and no GM call', async () => {
    const { t, provider } = playtest();
    await receiveKey(t, provider);
    await walkTo(t, 8);
    const calls = provider.calls.length;
    const id = t.declare('I attempt to unlock the cell door.', 'interact', ['cell-door'], 'hero-1');
    await t.settle();
    expect(provider.calls.length).toBe(calls);
    expect(t.state.objects['cell-door']!.state).toBe('closed');
    expect(t.state.adjudications[String(id)]?.check ?? null).toBeNull();
  });

  it('without the key, or after giving it back, unlocking is the GM’s to rule', async () => {
    const { t } = playtest();
    await walkTo(t, 8);
    const id = t.declare('I unlock the cell door.', 'interact', ['cell-door'], 'hero-1');
    const record = t.state.adjudications[String(id)]!;
    expect(localRuling(t.session.world, t.state, record)).toBeUndefined();

    const back = playtest();
    await receiveKey(back.t, back.provider);
    back.provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'give',
        consequences: [{ category: 'custody', item: cellKey, from: 'hero-1', to: 'porter' }],
      }),
    );
    back.t.declare('I give the key back.', 'interact', ['porter'], 'hero-1');
    await back.t.settle();
    await walkTo(back.t, 8);
    const again = back.t.declare('I unlock the cell door.', 'interact', ['cell-door'], 'hero-1');
    expect(
      localRuling(back.t.session.world, back.t.state, back.t.state.adjudications[String(again)]!),
    ).toBeUndefined();
  });

  it('the key to another lock does not count', async () => {
    const { t, provider } = playtest();
    await receiveKey(t, provider);
    // The oak door has no key: "unlocking" it is not settled by the cell key.
    const id = t.declare('I unlock the oak door.', 'interact', ['oak-door'], 'hero-1');
    expect(
      localRuling(t.session.world, t.state, t.state.adjudications[String(id)]!),
    ).toBeUndefined();
  });

  it('a lock out of reach is not unlocked from across the house', async () => {
    const { t, provider } = playtest();
    await receiveKey(t, provider);
    // Aimed at the door, the session refuses it outright; said without aiming, it is the GM's.
    expect(() => t.declare('I unlock the cell door.', 'interact', ['cell-door'], 'hero-1')).toThrow(
      /Get closer/,
    );
    const id = t.declare('I unlock the cell door.', 'improvise', [], 'hero-1');
    expect(
      localRuling(t.session.world, t.state, t.state.adjudications[String(id)]!),
    ).toBeUndefined();
  });

  it('the engine refuses a check to open a lock the actor holds the key to', async () => {
    const { t, provider } = playtest();
    await receiveKey(t, provider);
    await walkTo(t, 8);
    let retry: readonly string[] = [];
    provider.adjudicateOnce.push(pickCheck('operate'), (context) => {
      retry = context.retry?.problems ?? [];
      return answer({ kind: 'resolve_without_roll', purpose: 'operate', consequences: [] })();
    });
    t.declare('I work at the cell door.', 'interact', ['cell-door'], 'hero-1');
    await t.settle();
    expect(retry.join('\n')).toContain('needs no check');
    expect(t.state.objects['cell-door']!.state).toBe('locked');
  });

  it('a player who chooses to pick or force the lock still gets a check', async () => {
    const { t, provider } = playtest();
    await receiveKey(t, provider);
    await walkTo(t, 8);
    const pick = t.declare('I pick the cell door lock.', 'interact', ['cell-door'], 'hero-1');
    expect(
      localRuling(t.session.world, t.state, t.state.adjudications[String(pick)]!),
    ).toBeUndefined();
    provider.adjudicateOnce.push(pickCheck('force'));
    await t.settle();
    expect(t.state.adjudications[String(pick)]?.check?.purpose).toBe('force');
  });
});

describe('disclosure follows willingness, not availability (finding 4)', () => {
  const tell = (topic: string) =>
    answer({
      kind: 'resolve_without_roll',
      purpose: 'converse',
      consequences: [{ category: 'tell', npcId: 'scribe', topic, knownBy: 'party' }],
    });

  async function nearScribe() {
    const { t, provider } = playtest();
    await walkTo(t, 5);
    t.move(7, 2, 'hero-1');
    await t.settle();
    return { t, provider };
  }

  it('a hostile NPC does not give up a guarded secret for the asking', async () => {
    const { t, provider } = await nearScribe();
    provider.adjudicateOnce.push(tell('ledger'), tell('ledger'), tell('ledger'));
    t.declare('Do you remember anything?', 'talk', ['scribe'], 'hero-1');
    await t.settle();
    expect(JSON.stringify(t.session.getEventLog())).not.toContain('CANARY-SCRIBE-LEDGER');
    expect(t.state.knowledge['party']?.discoveredSecrets ?? []).not.toContain('ledger-forgery');
  });

  it('the same NPC still shares what it would share freely', async () => {
    const { t, provider } = await nearScribe();
    provider.adjudicateOnce.push(tell('weather'));
    t.declare('Has it rained long?', 'talk', ['scribe'], 'hero-1');
    await t.settle();
    expect(t.state.knowledge['party']?.told.map((told) => told.topic)).toEqual(['weather']);
  });

  it('a successful persuasion check may carry the guarded topic', async () => {
    const { t, provider } = await nearScribe();
    provider.adjudicateOnce.push(
      answer({
        kind: 'request_check',
        check: {
          ability: 'charisma',
          skill: 'persuasion',
          dc: 15,
          purpose: 'converse',
          advantage: 'none',
          revealDc: false,
          successText: 'The scribe gives in.',
          failureText: 'The scribe turns away.',
          permitted: [{ category: 'tell', npcId: 'scribe', topics: ['ledger'] }],
          outcomes: {
            success: [{ category: 'tell', npcId: 'scribe', topic: 'ledger', knownBy: 'party' }],
            failure: [],
          },
          interpretation: 'committed',
          preconditions: [],
        },
      }),
    );
    const id = t.declare('Tell me the truth about the ledger.', 'talk', ['scribe'], 'hero-1');
    await t.settle();
    t.rollManual(id, 20);
    await t.settle();
    expect(t.state.knowledge['party']?.told.map((told) => told.topic)).toContain('ledger');
  });
});

describe('every GM profile', () => {
  it.each(GM_IDS)('%s: the key in hand settles the lock, with no model call', async (gm) => {
    const real = realContent();
    const content = {
      ...fixture(),
      gameMasters: real.gameMasters,
      comparisonScenarios: real.comparisonScenarios,
    };
    const { t, provider } = playtest(gm, content);
    await receiveKey(t, provider);
    await walkTo(t, 8);
    const calls = provider.calls.length;
    t.declare('I unlock the cell door.', 'interact', ['cell-door'], 'hero-1');
    await t.settle();
    expect(provider.calls.length).toBe(calls);
    expect(t.state.objects['cell-door']!.state).toBe('closed');
  });
});
