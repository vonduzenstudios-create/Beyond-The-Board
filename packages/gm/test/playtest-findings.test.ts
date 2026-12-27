import { loadContent, type ContentBundle } from '@btb/content';
import { roomsAdventureData, roomsRawContent } from '@btb/content/testing';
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
      /cannot reach the cell door|unknown-target/,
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

describe('review: a discovery cannot bypass willingness (PR 25 review, finding 1)', () => {
  const discover = (purpose: string) =>
    answer({
      kind: 'resolve_without_roll',
      purpose,
      consequences: [{ category: 'discovery', secretId: 'ledger-forgery', knownBy: 'party' }],
    });
  const giveUp = (problems: string[]) => (context: { retry?: { problems: readonly string[] } }) => {
    problems.push(...(context.retry?.problems ?? []));
    return answer({ kind: 'resolve_without_roll', purpose: 'converse', consequences: [] })();
  };
  const knows = (t: Playtest) =>
    t.state.knowledge['party']?.discoveredSecrets.includes('ledger-forgery') ?? false;

  it('a hostile NPC does not reveal it as a discovery, even where it could be found', async () => {
    const { t, provider } = playtest();
    t.move(5, 2, 'hero-1');
    await t.settle();
    const problems: string[] = [];
    provider.adjudicateOnce.push(discover('converse'), giveUp(problems));
    t.declare('Do you remember anything?', 'talk', ['scribe'], 'hero-1');
    await t.settle();
    expect(knows(t)).toBe(false);
    expect(problems.join('\n')).toContain('hostile');
  });

  it('talking to no one does not find what is hidden in the room', async () => {
    const { t, provider } = playtest();
    t.move(5, 2, 'hero-1');
    await t.settle();
    const problems: string[] = [];
    provider.adjudicateOnce.push(discover('question'), giveUp(problems));
    t.declare('Is anything odd about this place?', 'talk', [], 'hero-1');
    await t.settle();
    expect(knows(t)).toBe(false);
    expect(problems.join('\n')).toContain('Talking does not find');
  });

  it('looking finds it independently, though an unwilling NPC also knows it', async () => {
    const { t, provider } = playtest();
    t.move(5, 2, 'hero-1');
    await t.settle();
    provider.adjudicateOnce.push(discover('search'));
    t.declare('I study the ledger figures closely.', 'search', ['ledger'], 'hero-1');
    await t.settle();
    expect(knows(t)).toBe(true);
  });

  it('a persuasion check may still carry the discovery', async () => {
    const { t, provider } = playtest();
    await walkTo(t, 5);
    t.move(7, 2, 'hero-1');
    await t.settle();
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
          permitted: [{ category: 'discovery', secretIds: ['ledger-forgery'] }],
          outcomes: {
            success: [{ category: 'discovery', secretId: 'ledger-forgery', knownBy: 'party' }],
            failure: [],
          },
          interpretation: 'committed',
          preconditions: [],
        },
      }),
    );
    const id = t.declare('Tell me the truth.', 'talk', ['scribe'], 'hero-1');
    await t.settle();
    t.rollManual(id, 20);
    await t.settle();
    expect(knows(t)).toBe(true);
  });
});

describe('asking a present witness about a tactic', () => {
  function question(text: string) {
    const { t } = playtest();
    const id = t.declare(text, 'talk', ['porter'], 'hero-1');
    return localRuling(t.session.world, t.state, t.state.adjudications[String(id)]!);
  }
  it.each([
    'Porter, my family runs a bakery.',
    'Porter, I grew up by the sea.',
    'Porter, I grew up near a mill.',
    'Porter, I always carry a bit of flour for luck.',
    'Porter, I prefer to avoid a fight.',
    'Porter, my brother thinks we should wait.',
    'Porter, I’m more worried about the missing man.',
    "Porter, I don't think every animal down there is a threat.",
    'Porter, I want to leave everyone a way out.',
    'Porter, I once rescued an injured bird.',
    "Porter, I don't have a sword.",
  ])('records a personal statement as dialogue without changing the world for %s', (text) => {
    expect(question(text)).toEqual({
      rule: 'personal-statement',
      decision: { kind: 'resolve_without_roll', purpose: 'converse', consequences: [] },
    });
  });
  it.each([
    "Porter, I don't have a sword lend me yours.",
    "Porter, I don't have any doubts I can help tomorrow.",
    "I don't have a sword pass yours over.",
    'My family runs a shop let us through.',
    'I grew up by a river unlock the gate.',
    'I once rescued a bird help me.',
    'I grew up by the sea. I open the gate.',
    'My family runs a shop and I take the key.',
    'I grew up thinking you should open this gate.',
    'I always carry a key, so I unlock the gate.',
    'I think I will pay you now.',
    'I want to buy your horse.',
    'I want to leave.',
    'I’m worried. Attack the guard.',
    'I grew up by a river. Did you?',
    'I once promised you a sword.',
    'I grew up by the sea, and I promise to help.',
  ])('keeps actual actions or ambiguous statements in adjudication for %s', (text) => {
    expect(question(text)?.rule).not.toBe('personal-statement');
  });
  it.each([
    'Call me Ash.',
    'Porter, call me Ash. I want to avoid a fight.',
    'Porter, actually, call me Brook instead.',
  ])('keeps a simple introduction free of world changes for %s', (text) => {
    expect(question(text)).toEqual({
      rule: 'introduction',
      decision: { kind: 'resolve_without_roll', purpose: 'converse', consequences: [] },
    });
  });
  it.each([
    'Baker, call me Ash.',
    'Porter, I go by Ash. Will you help me?',
    'Call me Ash. I will bring you a coat.',
    'Call me Ash and open the door.',
    'Call me Ash. I open the door.',
  ])('leaves other requests and promises for adjudication for %s', (text) => {
    expect(question(text)?.rule).not.toBe('introduction');
  });
  it.each([
    'Porter, suppose the scribe mends the lock. Would you let him go?',
    "If the scribe fixes the gate, will you free him and call the dogs back? I'm only asking.",
    'What if I promise you wood instead? Could we trade that for his freedom?',
    'If I agree, will you search the cart and open the gate?',
  ])('leaves a tentative exchange for an answer without settling it for %s', (text) => {
    expect(question(text)).toEqual({
      rule: 'bargain-question',
      decision: { kind: 'resolve_without_roll', purpose: 'question', consequences: [] },
    });
  });
  it.each([
    'If you know, will you tell me who was there?',
    'If I bring the map, could you show me the house?',
    'If I ask nicely, could you explain the offer?',
    'Suppose we agree. Would you open the gate? I sign the contract.',
    'If you let him go, I promise to pay you.',
    'I agree. Will you let him go?',
    'What if he refuses? Then I search the cart.',
    'If she lets me, I open the gate and ask if you will help?',
    'Would you take this? I hand you the money.',
    'I offer to keep watch. Will you let him go?',
  ])('preserves decisions and additional actions for %s', (text) =>
    expect(question(text)?.rule).not.toBe('bargain-question'),
  );
  it.each([
    'Porter, what name did I give you and what did I promise you?',
    'What did I promise you, and what name should you use now?',
    'What should you call me now and what did I promise?',
    'Did I promise you anything? What name did I give you?',
    'Did I ever ask you to call me Wren?',
  ])('keeps a complete memory question free of disclosures for %s', (text) => {
    expect(question(text)).toEqual({
      rule: 'recall-question',
      decision: { kind: 'resolve_without_roll', purpose: 'question', consequences: [] },
    });
  });
  it.each([
    'What name did I give you and will you open the gate?',
    'What did I promise you? I open the gate.',
    'Did I ever ask you to call me Wren and hand over the key?',
    'Did I promise you anything in exchange for the gate?',
  ])('preserves a separate request or negotiation for %s', (text) => {
    expect(question(text)?.rule).not.toBe('recall-question');
  });
  it.each([
    'Porter, what can I check right here?',
    'What can I inspect without leaving this room?',
    'What can I check without going downstairs?',
    'What can I search here?',
    'Porter, if it costs me the reward, I’d still rather not hurt anyone. What can I check right here?',
    "I won't hurt them. What can we check here before we go downstairs?",
    'Could a trail of fruit draw them away without hurting them?',
    'Porter, could we lure the hounds away with food instead?',
    'What if we distract them with a bell?',
    'Would a line of crumbs lure them out instead of killing them?',
    'Could a bell distract them without anyone getting hurt?',
    'Would some music calm them without a fight?',
    'Could the sound of a flute lead them outside without a fight?',
    'Porter, instead of hurting anyone, could we use a blanket?',
    'Could we leave a trail of fruit instead of fighting?',
    'Can we avoid a fight and just offer them fruit first?',
    'If we use a blanket without hurting anyone, would that work?',
  ])('leaves the reply to the narrator and takes no action for %s', (text) => {
    expect(question(text)).toEqual({
      rule: 'tactic-question',
      decision: { kind: 'resolve_without_roll', purpose: 'question', consequences: [] },
    });
  });
  it.each([
    'Would a line of fruit lure them away without hurting them, and what did you see?',
    'Could we distract them with music and get the key?',
    'Could we lure them away with fruit instead? I throw it.',
    'I lure the hounds away with food instead.',
    'Could we distract them with music for a fee?',
    'Could a bell distract them without hurting them? I ring it.',
    'I inspect right here.',
    'What can I check here and what does that pay?',
    'What can we inspect here before I accept the fee?',
    'What can we check downstairs?',
    'What did you see? What can I check right here?',
    'Hand it over, what can we check here?',
    'What can I check without leaving? I open the gate.',
    'Who else, what can we check here?',
    'Hopper, what can we check right here?',
    'Could your bell distract them instead of fighting?',
    'I use a bell to draw them away without hurting them.',
    'Could a bell distract them instead of fighting for a reward?',
    'Could a bell distract them without hurting them and will you come with me?',
    'Could a bell distract them without fighting if I accept the contract?',
    'I leave the fruit instead of fighting.',
    'Can we avoid a fight and just offer them fruit, and what is the job worth?',
    'Can we avoid a fight and offer them fruit for the key?',
    'Can we avoid a fight and offer them my share?',
    'Can we avoid a fight and offer to repair it?',
    'Could you use your key instead of fighting?',
    'Could we leave some fruit instead of fighting, and how much will you pay?',
    'Instead of fighting, could we use a blanket? I open the door.',
    'I open the door. Could we use a blanket instead of fighting?',
    'Could we use a blanket instead of fighting and then take the key?',
    'Could we use your blanket instead of fighting?',
  ])('preserves a separate request or action for %s', (text) => {
    expect(question(text)?.rule).not.toBe('tactic-question');
  });
});

describe('review: a method the player names is kept (PR 25 review, finding 2)', () => {
  async function atTheCell() {
    const { t, provider } = playtest();
    await receiveKey(t, provider);
    await walkTo(t, 8);
    return { t, provider };
  }
  const ruling = (t: Playtest, text: string) => {
    const id = t.declare(text, 'interact', ['cell-door'], 'hero-1');
    return localRuling(t.session.world, t.state, t.state.adjudications[String(id)]!);
  };

  it.each([
    'I unlock the cell door using my lockpicks.',
    'I unlock the cell door with an improvised tool.',
    'I unlock the cell door by force.',
  ])('"%s" goes to the GM', async (text) => {
    const { t } = await atTheCell();
    expect(ruling(t, text)).toBeUndefined();
  });

  it('"with the key" is still the ordinary unlock', async () => {
    const { t } = await atTheCell();
    expect(ruling(t, 'I unlock the cell door with my key.')?.rule).toBe('unlock');
  });

  const checkWith = (permitted: unknown[], purpose = 'operate') =>
    answer({
      kind: 'request_check',
      check: {
        ability: 'dexterity',
        skill: 'sleight-of-hand',
        dc: 15,
        purpose,
        advantage: 'none',
        revealDc: true,
        successText: 'It gives.',
        failureText: 'It holds.',
        permitted,
        outcomes: { success: [], failure: [] },
        interpretation: 'gm',
        preconditions: [],
      },
    });

  it('a check that would only unlock it through its bounds is refused too', async () => {
    const { t, provider } = await atTheCell();
    let retry: readonly string[] = [];
    provider.adjudicateOnce.push(
      checkWith([{ category: 'environment', objectId: 'cell-door', states: ['closed', 'open'] }]),
      (context) => {
        retry = context.retry?.problems ?? [];
        return answer({ kind: 'resolve_without_roll', purpose: 'operate', consequences: [] })();
      },
    );
    t.declare('I work at the cell door.', 'interact', ['cell-door'], 'hero-1');
    await t.settle();
    expect(retry.join('\n')).toContain('needs no check');
  });

  it('a check that also decides something else stands', async () => {
    const { t, provider } = await atTheCell();
    provider.adjudicateOnce.push(
      checkWith([
        { category: 'environment', objectId: 'cell-door', states: ['closed'] },
        { category: 'narrative-event' },
      ]),
    );
    const id = t.declare('I work at the cell door quietly.', 'interact', ['cell-door'], 'hero-1');
    await t.settle();
    expect(t.state.adjudications[String(id)]?.check).toBeDefined();
  });
});

describe('review: the primer never reaches combined narration (PR 25 review, finding 3)', () => {
  /**
   * A quiet study with nothing GM-only in view (no NPC, no secret, no room notes), so the scene
   * qualifies for path D apart from the primer.
   */
  function withPrimer(primer: Record<string, unknown> | undefined) {
    const base = roomsAdventureData();
    const result = loadContent({
      ...roomsRawContent(),
      adventures: [
        {
          path: 'adventures/rooms/adventure.json',
          data: {
            ...base,
            primer,
            gmBriefing: undefined,
            secrets: [],
            rooms: [],
            placements: [
              {
                entityId: 'hero-1',
                templateId: 'hero',
                locationId: 'house',
                cell: [5, 2],
                faction: 'party',
              },
            ],
            objects: (base['objects'] as Record<string, unknown>[]).map(
              ({ keyHolders: _keys, ...object }) => object,
            ),
            objective: {
              text: 'Look around.',
              completeWhen: { objectId: 'ledger', states: ['closed'] },
            },
          },
        },
      ],
    });
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
    return result.bundle;
  }
  const leaky = answer({
    kind: 'resolve_without_roll',
    purpose: 'other',
    consequences: [],
    narration: 'CANARY-PRIMER-LEAK: the hermit is the porter’s brother.',
  });

  it('a scene that would qualify for path D gets a separate, narration-safe narration', async () => {
    const content = withPrimer({
      premise: 'CANARY-PRIMER-PREMISE: the hermit is the porter’s brother.',
      rules: ['CANARY-PRIMER-RULE'],
      offMap: 'CANARY-PRIMER-OFFMAP',
    });
    const { t, provider } = playtest('alpha', content);
    provider.adjudicateOnce.push(leaky);
    const id = t.declare('I stretch my legs.', 'improvise', [], 'hero-1');
    await t.settle();
    expect(provider.calls).toContain('narrate');
    expect(t.narrationFor(id)).not.toContain('CANARY');
    const narration = t.diagnostics.find((d) => d.kind === 'narration');
    expect(JSON.stringify(narration)).not.toContain('CANARY-PRIMER');
    // The adjudicating GM still had it.
    expect(JSON.stringify(t.diagnostics.find((d) => d.kind === 'context'))).toContain(
      'CANARY-PRIMER-PREMISE',
    );
  });

  it('with nothing but the public summary, the combined narration is used as before', async () => {
    const { t, provider } = playtest('alpha', withPrimer(undefined));
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'other',
        consequences: [],
        narration: 'You stretch; the hall is quiet.',
      }),
    );
    const id = t.declare('I stretch my legs.', 'improvise', [], 'hero-1');
    await t.settle();
    expect(provider.calls).not.toContain('narrate');
    expect(t.narrationFor(id)).toContain('the hall is quiet');
  });
});
