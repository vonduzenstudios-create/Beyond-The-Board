import {
  MockGmProvider,
  Playtest,
  adjudicationContext,
  deterministicSummary,
  groundingProblem,
  narrationContext,
  localRuling,
} from '@btb/gm';
import { describe, expect, it } from 'vitest';
import { narrationPrompt, rulingPrompt } from '../../src/gm/prompts';
import { tableFixture } from './table-fixture';
import { realContent } from './fake-api';

function play(twins = false) {
  return new Playtest({
    content: { ...tableFixture(twins), gameMasters: realContent().gameMasters },
    gameMasterId: 'aldric',
    adventureId: 'test-rooms',
    characterIds: ['hero-1'],
    provider: new MockGmProvider({}),
  });
}

async function ask(t: Playtest, text: string, target?: string) {
  const id = t.declare(text, 'talk', target ? [target] : [], 'hero-1');
  const { context } = adjudicationContext(
    t.session.world,
    t.state,
    t.state.adjudications[id]!,
    1,
    'C',
  );
  await t.settle();
  const entry = t.diagnostics.find((d) => d.kind === 'narration' && d.adjudicationId === id);
  if (entry?.kind !== 'narration') throw new Error('Missing narration');
  return { context, narration: entry.context, text: t.narrationFor(id) };
}

describe('running the table with the live provider prompts, offline', () => {
  it('uses the addressed payer’s public flags even when two labels cost the same', async () => {
    const t = play();
    const request = await ask(
      t,
      'Porter, which fee have you paid me and which is unpaid?',
      'porter',
    );
    const record = t.state.adjudications[request.narration.adjudicationId]!;
    const fees = [
      ['escort', 'Escort (4 gp)', 'porter'],
      ['gate', 'Gate (4 gp)', 'porter'],
      ['hidden', 'Hidden (1 gp)', 'porter'],
      ['lodging', 'Lodging (8 gp)', 'elsewhere'],
    ] as const;
    const world = {
      ...t.session.world,
      adventure: {
        ...t.session.world.adventure,
        state: fees.map(([id, label]) => ({
          id,
          label,
          initial: 'unpaid',
          values: ['unpaid', 'paid'],
          visibility: id === 'hidden' ? ('gm' as const) : ('party' as const),
          setBy: 'authored' as const,
          transitions: [['unpaid', 'paid'] as [string, string]],
        })),
        interactions: fees.map(([id, , npc]) => ({
          id,
          on: { npc },
          purpose: 'converse' as const,
          label: 'Internal ' + id,
          words: [],
          resolution: 'no-roll' as const,
          text: { success: 'Recorded.' },
          success: [{ category: 'set-state' as const, id, value: 'paid' }],
          failure: [],
          provenance: 'homebrew' as const,
        })),
      },
    };
    const current = (paid: string[], events = paid) => {
      const ctx = narrationContext(
        world,
        {
          ...t.state,
          interactionsSucceeded: events,
          adventureState: Object.fromEntries(paid.map((id) => [id, { value: 'paid', rev: 1 }])),
        },
        record,
        [],
      );
      return narrationPrompt({
        ...ctx,
        known: [
          {
            title: 'Offer',
            fromListener: true,
            text: 'Four gp for the ride, and four more if the gate opens.',
          },
        ],
      });
    };
    for (const [i, j] of [
      [0, 1],
      [1, 0],
    ] as const) {
      const answer = current([fees[i][0]]);
      expect(JSON.parse(answer.turn)).toMatchObject({
        settlement: {
          alreadyPaid: [fees[i][1]],
          unpaid: [fees[j][1]],
          newPayments: [],
          newCompletions: [],
        },
      });
      expect(answer.turn).not.toMatch(/Hidden|Lodging|Internal|ride|quotedParts|previouslySaid/);
    }
    expect(JSON.parse(current(['escort', 'gate']).turn)).toMatchObject({
      settlement: { alreadyPaid: ['Escort (4 gp)', 'Gate (4 gp)'], unpaid: [] },
    });
    for (const unverified of [
      current(['escort'], []),
      current([], ['escort']),
      current(['hidden', 'lodging']),
    ]) {
      expect(unverified.turn).not.toMatch(/Escort \(4 gp\)|Gate \(4 gp\)|Hidden|Lodging/);
    }
  });

  it('narrates complete public interaction results even with no additional outcomes', async () => {
    const t = play();
    const { narration } = await ask(t, 'Where can I go?', 'porter');
    const base = {
      ...narration,
      intent: {
        ...narration.intent,
        type: 'improvise',
        text: 'I prop the door open.',
        targetIds: [],
      },
      recent: [{ actor: 'Player', said: 'Earlier request', heard: 'UNRELATED' }],
      outcomes: [],
      interactionText: 'The door stays open for one minute.',
    };
    // Suggestion can select a conversation partner even for a physical
    // action. Once resolved, the event alone determines what happened.
    for (const type of ['interact', 'improvise', 'talk']) {
      const p = narrationPrompt({
        ...base,
        intent: { ...base.intent, type, targetIds: type === 'talk' ? ['porter'] : [] },
      });
      expect(JSON.parse(p.turn)).toEqual({ interactionText: base.interactionText });
      expect(p.instructions).toContain('completed action');
      expect(p.instructions).toContain('duration');
      expect(p.turn).not.toContain('UNRELATED');
    }
    for (const change of [
      { audience: { kind: 'character' as const, characterId: 'hero-1' } },
      { ending: { ...base.ending, reason: 'declined' } },
      {
        roll: {
          total: 5,
          success: false,
          kept: [5],
          method: 'virtual' as const,
          initiatedBy: 'player' as const,
        },
      },
      { unapplied: 1 },
      { interactionText: '' },
      { intent: { ...base.intent, text: 'I prop the door open. What else can I see?' } },
      { objectivesCompleted: ['Open it.'] },
      { outcomes: [{ kind: 'told' as const, name: 'Porter', private: false, text: 'Safe now.' }] },
      { adventureEnding: 'Back at court.' },
    ])
      expect(narrationPrompt({ ...base, ...change }).instructions).not.toContain(
        'the confirmed result of a completed action',
      );
  });

  it('keeps a stored form of address available without relying on recent testimony or the sheet name', async () => {
    const t = play();
    await ask(t, 'Porter, call me Finch.', 'porter');
    const { narration } = await ask(t, 'Porter, what name did I give you?', 'porter');
    expect(narration.addressPlayerAs).toBe('Finch');
    const reply = narrationPrompt({
      ...narration,
      actor: { id: 'hero', name: 'SHEET CANARY' },
      recent: [],
      playerStatements: [],
      playerStatementsIncomplete: true,
    });
    expect(JSON.parse(reply.turn)).toMatchObject({
      address: 'Porter:',
      currentIntroduction: 'Finch',
    });
    expect(reply.turn).not.toContain('SHEET CANARY');
    const later = (line: string) =>
      narrationPrompt({ ...narration, playerStatements: ['Call me Finch.', line] });
    expect(JSON.parse(later("Actually, my name's Brook.").turn)).toHaveProperty(
      'currentIntroduction',
      'Brook',
    );
    expect(JSON.parse(later('Actually I am Brook.').turn)).not.toHaveProperty(
      'currentIntroduction',
    );
    expect(JSON.parse(later('Guard, call me Rowan.').turn)).toHaveProperty(
      'currentIntroduction',
      'Finch',
    );
  });

  it('uses the saved address in ordinary speech without replaying superseded introductions', async () => {
    const t = play();
    const original = 'Porter, call me Reed.';
    const corrected = "Porter, actually, my name's Ash.";
    await ask(t, original, 'porter');
    await ask(t, corrected, 'porter');
    const { narration } = await ask(t, 'Porter, would moving quietly help us?', 'porter');
    expect(narration.addressPlayerAs).toBe('Ash');
    expect(narration.playerStatements).toEqual([original, corrected]);
    const routine = narrationPrompt(narration);
    const testimony = narrationPrompt({
      ...narration,
      outcomes: [{ kind: 'told', name: 'Porter', text: 'One detail.', private: false }],
    });
    expect(JSON.parse(testimony.turn)).toHaveProperty('actor', 'Ash');
    expect(testimony.turn).not.toContain('Reed');
    const accompanying = narrationPrompt({
      ...narration,
      scene: {
        ...narration.scene,
        creatures: narration.scene.creatures.map((c) =>
          c.id === 'porter' ? { ...c, following: narration.actor.name, followingActor: true } : c,
        ),
      },
      outcomes: [{ kind: 'told', name: 'Porter', text: 'One detail.', private: false }],
    });
    expect(accompanying.turn).toContain('already accompanying this player');
    expect(testimony.turn).not.toContain('already accompanying this player');
    expect(JSON.parse(routine.turn)).toHaveProperty('actor.name', 'Ash');
    expect(routine.turn).not.toContain('Reed');
    expect(routine.turn).not.toContain(corrected);

    // Keep the rest of a statement in the player's own words. Never
    // edit the journal, invent a new promise, or change a recalled name.
    const promise = 'I promised you a lantern.';
    const preference = 'I want to avoid a fight.';
    const others = 'I promised to help Reed find a lantern.';
    const mixed = narrationPrompt({
      ...narration,
      playerStatements: [original + ' ' + promise, corrected + ' ' + preference, others],
      recent: [
        {
          actor: narration.actor.name,
          sameListener: true,
          said: original + ' ' + promise,
          heard: 'Welcome, Reed.',
        },
        {
          actor: narration.actor.name,
          sameListener: true,
          said: corrected,
          heard: 'Of course, Ash.',
        },
      ],
    });
    expect(JSON.parse(mixed.turn)).toMatchObject({
      playerStatements: [promise, preference, others],
    });
    const atEnd = narrationPrompt({
      ...narration,
      playerStatements: [promise + ' ' + original, corrected],
      recent: [
        {
          actor: narration.actor.name,
          sameListener: true,
          said: promise + ' ' + original,
          heard: 'Hello, Reed.',
        },
      ],
    });
    expect(JSON.parse(atEnd.turn)).toMatchObject({
      playerStatements: [promise],
      recent: [{ said: promise }],
    });
    expect(atEnd.turn).not.toContain('Reed');
    expect(mixed.turn).not.toContain('Welcome, Reed.');
    expect(mixed.turn).not.toContain(original);
    expect(narration.playerStatements).toEqual([original, corrected]);
    const past = narrationPrompt({
      ...narration,
      intent: { ...narration.intent, text: 'Porter, did I ever ask you to call me Reed?' },
    });
    expect(JSON.parse(past.turn)).toMatchObject({ playerStatements: [original, corrected] });
    const offered = 'I will help you if you bring me a lamp.';
    const askForHelp = narrationPrompt({
      ...narration,
      recent: [
        {
          actor: narration.actor.name,
          sameListener: true,
          said: original + ' Can you help me?',
          heard: offered,
        },
      ],
    });
    expect(JSON.parse(askForHelp.turn)).toMatchObject({
      recent: [{ said: 'Can you help me?', heard: offered }],
    });
  });

  it('retains explicit historical introduction questions before filtering ordinary conversation', async () => {
    const t = play();
    const original = 'Porter, call me Reed.';
    const corrected = 'Porter, actually call me Ash.';
    await ask(t, original, 'porter');
    await ask(t, corrected, 'porter');
    for (const text of [
      'Porter, what was the first name I gave you?',
      'Porter, how did I introduce myself originally?',
    ]) {
      const { narration } = await ask(t, text, 'porter');
      expect(narration.addressPlayerAs).toBe('Ash');
      expect(JSON.parse(narrationPrompt(narration).turn)).toMatchObject({
        playerStatements: [original, corrected],
      });
    }
  });

  it('limits ordinary dialogue and escort references to the name known to this listener', async () => {
    const t = play();
    const { narration } = await ask(t, 'Porter, how are things today?', 'porter');
    const label = 'SHEET CANARY';
    const context = {
      ...narration,
      actor: { ...narration.actor, name: label },
      recent: [{ actor: label, said: 'A question', heard: 'A reply', sameListener: true as const }],
      scene: {
        ...narration.scene,
        creatures: narration.scene.creatures.map((c) => ({ ...c, following: label })),
      },
      outcomes: [
        {
          kind: 'told' as const,
          text: 'One detail.',
          name: 'Porter',
          private: false,
          knownBy: label,
        },
      ],
    };
    for (const addressPlayerAs of [undefined, 'Finch']) {
      const turn = narrationPrompt({
        ...context,
        ...(addressPlayerAs ? { addressPlayerAs } : {}),
      }).turn;
      expect(turn).not.toContain(label);
      const name = addressPlayerAs ?? 'the player';
      expect(JSON.parse(turn)).toMatchObject({
        actor: name,
        speaker: { following: name },
        recent: [{ actor: name }],
        confirmed: [{ knownBy: name }],
      });
    }
    expect(context.recent[0]?.actor).toBe(label);
  });

  it('keeps the target of a hypothetical separate from an earlier family story', async () => {
    const t = play();
    const family = 'Porter, my sister and I used to save the extra paper for the children.';
    const method = 'Porter, what if we leave a trail of fruit instead of fighting?';
    const target = 'Porter, I mean for the hounds. How would you try it?';
    await ask(t, family, 'porter');
    const first = await ask(t, method, 'porter');
    const clarified = await ask(t, target, 'porter');
    const memory = await ask(t, 'Porter, what did I tell you about my family?', 'porter');
    expect(memory.narration.playerStatements).toEqual([family]);
    expect(clarified.narration.outcomes).toEqual([]);
    const answer = narrationPrompt(clarified.narration);
    expect(JSON.parse(answer.turn)).toMatchObject({
      proposedMethod: method,
      intent: { text: target },
    });
    expect(answer.turn).not.toContain('sister');
    expect(answer.instructions).toContain('only nouns that appear in the two questions');
    expect(answer.instructions).toContain('Keep the result uncertain');
    expect(narrationPrompt(first.narration).instructions).toContain('Never name a target');
    const separate = await ask(t, target, 'porter');
    expect(narrationPrompt(separate.narration).turn).not.toContain('proposedMethod');
  });

  it('keeps a player’s own past with the speaker it was addressed to', async () => {
    const t = play();
    const details = [
      'Porter, I used to work nights at a print shop.',
      'Porter, my sister and I used to leave the spare paper for the children.',
      'Porter, I will not poison the animals.',
    ];
    for (const text of details) {
      const { narration } = await ask(t, text, 'porter');
      expect(narration.outcomes).toEqual([]);
      const reply = narrationPrompt(narration);
      expect(JSON.parse(reply.turn)).toMatchObject({ address: 'Porter:', intent: { text } });
      expect(reply.turn).not.toMatch(/publicRole|scene|recent|hero-1/);
      expect(reply.instructions).toContain('in your own voice');
      if (text === details[2]) {
        expect(reply.turn).toContain('refusal');
      } else {
        expect(reply.instructions).toContain('your own reaction');
        expect(reply.instructions).toContain('No claims about their life');
        expect(reply.instructions).toContain('No hearsay');
      }
    }
    const work = 'Porter, do you remember where I used to work?';
    const remembered = await ask(t, work, 'porter');
    const memory = narrationPrompt(remembered.narration);
    expect(JSON.parse(memory.turn)).toHaveProperty('playerStatements', [details[0]]);
    const follow = await ask(t, 'Porter, what did I tell you about my family?', 'porter');
    expect(follow.narration.playerStatements).toEqual(expect.arrayContaining(details));
    expect(JSON.parse(narrationPrompt(follow.narration).turn)).toHaveProperty('playerStatements', [
      details[1],
    ]);
  });

  it('answers a simple request for the current name without supplying a biography', async () => {
    const t = play();
    await ask(t, 'Porter, call me Ash.', 'porter');
    await ask(t, 'Porter, actually, call me Finch instead.', 'porter');
    const recall = await ask(t, 'Porter, what should you call me now?', 'porter');
    const prompt = narrationPrompt(recall.narration);
    expect(JSON.parse(prompt.turn)).toMatchObject({
      address: 'Porter:',
      currentIntroduction: 'Finch',
    });
    expect(prompt.turn).not.toMatch(/publicRole|speechStyle|Ash|playerStatements/);
  });

  it('keeps the original roles in a conditional exchange with a single speaker', async () => {
    const { context, narration } = await ask(
      play(),
      "If the scribe brings food instead, will you open the gate? I'm only asking.",
      'porter',
    );
    const terms = 'Keep the watch away and I will open the gate.';
    const heard = {
      ...narration,
      known: [{ fromListener: true as const, title: 'Porter', text: terms }],
    };
    const answer = narrationPrompt(heard);
    const opening = narrationPrompt({
      ...heard,
      intent: { ...heard.intent, text: 'What are you afraid of? What would make you feel safe?' },
      outcomes: [
        { kind: 'told', name: 'Porter', text: 'The watch will come.', private: false },
        { kind: 'told', name: 'Porter', text: terms, private: false },
      ],
    });
    expect(JSON.parse(opening.turn)).toHaveProperty('confirmed.1.text', terms);
    expect(opening.turn).not.toContain(narration.actor.name);
    expect(opening.turn).not.toContain('"scene"');
    expect(opening.instructions).toContain('worries');
    expect(JSON.parse(answer.turn)).toHaveProperty('askedOfSpeaker', 'open the gate');
    const question = (text: string) =>
      JSON.parse(narrationPrompt({ ...heard, intent: { ...heard.intent, text } }).turn) as unknown;
    expect(
      question(
        'Porter, suppose someone patched the lock. Would you release the scribe and go home?',
      ),
    ).toHaveProperty('askedOfSpeaker', 'release the scribe and go home');
    expect(
      question('What if I promise you something else? Could we trade that for the key?'),
    ).not.toHaveProperty('askedOfSpeaker');
    expect(answer.instructions).toContain('third parties');
    expect(answer.turn).toContain(terms);
    const split = narrationPrompt({
      ...heard,
      known: [{ fromListener: true, title: 'Porter', text: 'I worry about the weather. ' + terms }],
    });
    expect(JSON.parse(split.turn)).toHaveProperty('exchangeWords', [terms]);
    expect(answer.turn).not.toContain(narration.actor.name);
    expect(
      narrationPrompt({
        ...heard,
        intent: { ...heard.intent, text: 'Where can I find the scribe?' },
      }).instructions,
    ).not.toEqual(answer.instructions);
    const offer = {
      id: 'bargain',
      on: 'porter',
      label: 'Offer a trade',
      words: [],
      resolution: 'no-roll',
      purpose: 'converse',
      done: false,
    } as const;
    const instructions = (on: string) =>
      JSON.parse(
        rulingPrompt('adjudication', {
          ...context,
          scene: { ...context.scene, interactions: [{ ...offer, on }] },
        }).turn,
      ) as unknown;
    expect(instructions('porter')).toHaveProperty('authoredActions.exchange');
    expect(instructions('another')).not.toHaveProperty('authoredActions.exchange');
    const demonstrate = (text: string, on = 'porter', done = false) => {
      const p = rulingPrompt('adjudication', {
        ...context,
        intent: { ...context.intent, text },
        scene: {
          ...context.scene,
          interactions: [
            {
              ...offer,
              label: 'Have June show the courier how the bell works',
              id: 'witness-proof',
              on,
              done,
            },
          ],
        },
      });
      return JSON.parse(p.turn) as unknown;
    };
    const proof = 'Porter, I can prove it. Watch. I have June demonstrate the bell for you.';
    expect(demonstrate(proof)).toHaveProperty('authoredActions.demonstration');
    expect(demonstrate(proof)).toHaveProperty('authoredActions.options.0.returnExactly', {
      kind: 'resolve_without_roll',
      interactionId: 'witness-proof',
      purpose: 'converse',
      consequences: [],
    });
    for (const other of [
      demonstrate(proof, 'another'),
      demonstrate(proof, 'porter', true),
      demonstrate(proof.replace('for you.', 'for you?')),
      demonstrate(proof.replace('for you.', 'as I unlock the gate.')),
      demonstrate('Porter, what if I ask June to demonstrate the bell?'),
    ])
      expect(other).not.toHaveProperty('authoredActions.demonstration');
    const persuasion = {
      ...offer,
      id: 'assure',
      resolution: { ability: 'charisma', skill: 'persuasion', dc: 14 },
    } as const;
    const uncertain = rulingPrompt('adjudication', {
      ...context,
      intent: { ...context.intent, text: "I'll try, but I can't guarantee it. Please let him go." },
      scene: { ...context.scene, interactions: [offer, persuasion] },
    });
    expect(JSON.parse(uncertain.turn)).toHaveProperty('authoredActions.options.1.returnExactly', {
      kind: 'request_check',
      interactionId: 'assure',
    });
    expect(JSON.parse(uncertain.turn)).toHaveProperty('authoredActions.assurance');
    const firm = rulingPrompt('adjudication', {
      ...context,
      intent: {
        ...context.intent,
        text: 'I give my word. The scribe will mend the gate and we will keep quiet. In return you let us go.',
      },
      scene: { ...context.scene, interactions: [offer, persuasion] },
    });
    expect(JSON.parse(firm.turn)).not.toHaveProperty('authoredActions.assurance');
    expect(JSON.parse(firm.turn)).toHaveProperty('authoredActions.exchange');
  });

  it('uses a witnessed outcome from this pair instead of unconfirmed dialogue', async () => {
    const t = play();
    const first = await ask(
      t,
      'Here is my offer. I will stay quiet if you free the scribe.',
      'porter',
    );
    const information = await ask(t, 'Where is the tower?', 'porter');
    const question = await ask(
      t,
      'What did you agree to do, and what have you done so far?',
      'porter',
    );
    const prior = t.state.adjudications[first.narration.adjudicationId]!;
    const current = t.state.adjudications[question.narration.adjudicationId]!;
    const result = 'The porter opens the cage and frees the scribe.';
    const entry = {
      ...t.state.chronicle.find((e) => e.adjudicationId === prior.id)!,
      text: result + ' More narration.',
    };
    const action = {
      id: 'bargain',
      on: { npc: 'porter' },
      purpose: 'converse',
      label: 'Hidden outcome label',
      words: [],
      resolution: 'no-roll',
      text: { success: result },
      success: [{ category: 'set-state', id: 'secret', value: 'done' }],
      provenance: 'homebrew',
    } as const;
    const world = {
      ...t.session.world,
      adventure: {
        ...t.session.world.adventure,
        interactions: [{ ...action, words: [], failure: [], success: [...action.success] }],
      },
    };
    const state: typeof t.state = {
      ...t.state,
      chronicle: [entry],
      interactionsSucceeded: ['bargain'],
      adjudications: {
        ...t.state.adjudications,
        [prior.id]: { ...prior, interactionId: 'bargain' },
      },
    };
    const twoParts = {
      ...current,
      text: 'Porter, what have you already done and what do we still need to do?',
    };
    expect(localRuling(world, state, twoParts)).toMatchObject({
      rule: 'result-question',
      decision: { purpose: 'question', consequences: [] },
    });
    expect(
      localRuling(world, state, { ...twoParts, text: twoParts.text + ' Hand me the key.' })?.rule,
    ).not.toBe('result-question');
    const stagedRecap = narrationPrompt(narrationContext(world, state, twoParts, []));
    expect(JSON.parse(stagedRecap.turn)).toHaveProperty('witnessed.result', result);
    expect(JSON.parse(stagedRecap.turn)).toHaveProperty('playerStatement');
    const recall = (s: typeof t.state = state) => narrationContext(world, s, current, []);
    const infoId = information.narration.adjudicationId;
    const infoRecord = t.state.adjudications[infoId]!;
    const info = t.state.chronicle.find((e) => e.adjudicationId === infoId)!;
    const intervening = narrationContext(
      {
        ...world,
        adventure: {
          ...world.adventure,
          interactions: [
            ...world.adventure.interactions,
            {
              ...world.adventure.interactions[0]!,
              id: 'directions',
              text: { success: 'It is north.' },
              success: [
                {
                  category: 'tell',
                  npcId: 'porter',
                  topic: 'tower',
                  knownBy: 'party',
                  private: false,
                },
              ],
            },
          ],
        },
      },
      {
        ...state,
        interactionsSucceeded: ['bargain', 'directions'],
        chronicle: [entry, { ...info, text: 'It is north.' }],
        adjudications: {
          ...state.adjudications,
          [infoId]: { ...infoRecord, interactionId: 'directions' },
        },
      },
      current,
      [],
    );
    expect(intervening.witnessed).toEqual({ said: prior.text, result });
    // The live narrator can paraphrase a successful check. The outcome
    // comes from the resolved interaction, never the paraphrase or check label.
    const rolledWorld = {
      ...world,
      adventure: {
        ...world.adventure,
        interactions: [
          {
            ...world.adventure.interactions[0]!,
            resolution: {
              check: { skill: 'persuasion' as const, ability: 'charisma' as const, dc: 13 },
            },
            text: { success: result, failure: 'An alternate outcome.' },
          },
        ],
      },
    };
    const rolled = (success: boolean, skill: 'persuasion' | 'deception' = 'persuasion') =>
      narrationContext(
        rolledWorld,
        {
          ...state,
          chronicle: [{ ...entry, text: 'Paraphrased publicly.' }],
          adjudications: {
            ...state.adjudications,
            [prior.id]: {
              ...state.adjudications[prior.id]!,
              terminal: { reason: 'committed-outcome' },
              check: {
                skill,
                ability: 'charisma',
                purpose: 'converse',
                dc: 13,
                advantage: 'none',
                revealDc: false,
                successText: 'Check label',
                failureText: 'Alternate label',
                permitted: [],
                outcomes: { success: [], failure: [] },
                interpretation: 'committed',
                preconditions: [],
              },
              roll: {
                success,
                method: 'manual',
                initiatedBy: 'player',
                kept: [16],
                rawDice: [{ sides: 20, value: 16 }],
                modifierTotal: 0,
                total: 16,
              },
            },
          },
        },
        current,
        [],
      );
    expect(rolled(true).witnessed).toEqual({ said: prior.text, result });
    expect(rolled(false).witnessed).toBeUndefined();
    expect(rolled(true, 'deception').witnessed).toBeUndefined();
    const focused = narrationPrompt(rolled(true)).turn;
    expect(focused).toContain(result);
    expect(focused).not.toMatch(/Paraphrased publicly|alternate outcome|Check label/);
    const memory = recall();
    expect(memory.witnessed).toEqual({ said: prior.text, result });
    const prompt = narrationPrompt(memory);
    expect(JSON.parse(prompt.turn)).toHaveProperty('witnessed.result', result);
    const recap = (text: string) =>
      narrationPrompt({ ...memory, intent: { ...memory.intent, text } }).turn;
    expect(prompt.turn).not.toContain(prior.text);
    const followUp = {
      ...memory,
      intent: { ...memory.intent, text: 'How do you see this working from here?' },
      unapplied: 1,
    };
    expect(narrationPrompt(followUp).turn).not.toContain('"witnessed"');
    const repeated = narrationPrompt({
      ...followUp,
      repeatedTestimony: true,
      recalledLines: ['The scribe is still inside.'],
    });
    expect(repeated.turn).toContain(result);
    expect(repeated.turn).not.toContain('The scribe is still inside.');
    expect(recap('How do you see this working from here?')).not.toContain(prior.text);
    const line = 'Keep the gate clear and I let him go.';
    const next = narrationPrompt({
      ...memory,
      intent: followUp.intent,
      known: [
        { title: 'Reported speech', text: line, fromListener: true },
        { title: 'Other', text: 'Not from the porter' },
      ],
    });
    const saidAfter = {
      ...memory,
      witnessed: {
        said: prior.text,
        result: result + ' "Ask the baker about what you agreed with her."',
      },
      known: [
        {
          fromListener: true as const,
          title: 'The porter',
          text: 'I was in the garden and I had forgotten my gloves. ' + line,
        },
      ],
    };
    const after = (text: string) =>
      narrationPrompt({ ...saidAfter, intent: { ...memory.intent, text } }).turn;
    for (const text of [
      'How do you see this working from here?',
      'Somebody says you promised a boat. Is that part of our deal?',
    ]) {
      const focus = after(text);
      expect(focus).toContain(result);
      expect(focus).toContain(line);
      expect(focus).not.toMatch(/baker|gloves/);
    }
    for (const actual of [
      'The porter bows. "I promise you a boat."',
      'The porter bows. "Ask the baker about what you agreed with her." He releases the scribe.',
      'The porter nods. "Take what you agreed with me."',
    ]) {
      const answer = narrationPrompt({
        ...saidAfter,
        witnessed: { said: prior.text, result: actual },
        intent: { ...memory.intent, text: 'Is the boat part of the deal?' },
      });
      expect(JSON.parse(answer.turn)).toHaveProperty('witnessed.result', actual);
    }
    expect(after('Somebody says you promised a boat. Is that part of our deal?')).toContain(
      'only the disputed term',
    );
    expect(after('Somebody says you promised a boat. Is that part of our deal?')).toContain(
      'unverified claim',
    );
    expect(after('You promised to release him. Was that part of the deal?')).toContain(
      'unverified claim',
    );
    expect(next.turn).toContain(line);
    expect(next.turn).not.toContain('Not from the porter');
    expect(JSON.parse(rulingPrompt('adjudication', question.context).turn)).toHaveProperty('recap');
    const recapBoth = (said: string) =>
      narrationPrompt({
        ...saidAfter,
        witnessed: { said, result },
        intent: { ...memory.intent, text: 'What do I still owe you?' },
      });
    for (const said of [
      'If the scribe is well, we will repair the gate. We will also keep quiet. In return you free the scribe.',
      'You free him. In exchange I will mend the gate.',
      'I will mend the gate if you release the scribe.',
    ]) {
      const both = recapBoth(said);
      expect(JSON.parse(both.turn)).toMatchObject({
        witnessed: { result },
        playerStatement: said,
        earlierSpeakerTerms: [line],
      });
      expect(both.turn).not.toMatch(/gloves|baker/);
      expect(both.instructions).toContain('Never assign the speaker');
    }
    expect(JSON.parse(recap('What did we promise you?'))).not.toHaveProperty('earlierSpeakerTerms');
    expect(recap('What did we promise you?')).toContain(prior.text);
    for (const text of [
      'What do we do to find the farmer?',
      'I need to get inside.',
      'How do we open our door?',
      'What happened to the baker?',
    ]) {
      expect(recap(text), text).not.toContain('"witnessed"');
      expect(
        rulingPrompt('adjudication', {
          ...question.context,
          intent: { ...question.context.intent, text },
        }).turn,
        text,
      ).not.toContain('"recap"');
    }
    expect(recap('What if we agreed to do something else instead?')).not.toContain('"witnessed"');
    expect(recap('Can I get to the tower from here?')).not.toContain('"witnessed"');
    for (const privateText of [
      'Hidden outcome label',
      'More narration.',
      memory.actor.name,
      'secret',
    ])
      expect(prompt.turn).not.toContain(privateText);
    for (const text of [
      'What did I promise the farmer?',
      'How much do you pay?',
      'What is your name?',
    ]) {
      expect(narrationPrompt({ ...memory, intent: { ...memory.intent, text } }).turn).not.toContain(
        '"witnessed"',
      );
    }
    for (const different of [
      { ...entry, text: 'The player says it already happened.' },
      { ...entry, holder: { kind: 'character' as const, characterId: prior.actorId } },
      { ...entry, conversation: { ...entry.conversation!, listenerId: 'elsewhere' } },
      { ...entry, conversation: { ...entry.conversation!, actorId: 'someone-else' } },
    ])
      expect(recall({ ...state, chronicle: [different] }).witnessed).toBeUndefined();
    expect(recall({ ...state, interactionsSucceeded: [] }).witnessed).toBeUndefined();
    for (const change of [
      { confidedTo: ['hero-1'] },
      { terminal: { reason: 'declined' } },
      { interactionId: null },
    ])
      expect(
        recall({
          ...state,
          adjudications: {
            ...state.adjudications,
            [prior.id]: { ...state.adjudications[prior.id]!, ...change },
          },
        }).witnessed,
      ).toBeUndefined();
  });

  it('shows complete proposals for available actions and checks with reserved outcomes', async () => {
    const { context, narration } = await ask(play(), 'What would you accept?', 'porter');
    const grant = { id: 'safe-passage', value: 'granted' };
    const offer = {
      id: 'bargain',
      on: 'porter',
      label: 'Offer a trade',
      grants: [grant],
      words: [],
      resolution: 'no-roll',
      purpose: 'converse',
      done: false,
    } as const;
    const prompt = rulingPrompt('adjudication', {
      ...context,
      scene: {
        ...context.scene,
        interactions: [
          offer,
          { ...offer, id: 'repair', label: 'Repair the door', purpose: 'operate', grants: [] },
          { ...offer, id: 'old-deal', done: true },
          {
            ...offer,
            id: 'bluff',
            label: 'Bluff',
            grants: [],
            resolution: { ability: 'charisma', skill: 'deception', dc: 12 },
          },
        ],
      },
    });
    expect(JSON.parse(prompt.turn) as unknown).toHaveProperty('authoredActions.options', [
      {
        when: 'Offer a trade',
        returnExactly: {
          kind: 'resolve_without_roll',
          purpose: 'converse',
          interactionId: 'bargain',
          consequences: [],
        },
      },
      {
        when: 'Repair the door',
        returnExactly: {
          kind: 'resolve_without_roll',
          purpose: 'operate',
          interactionId: 'repair',
          consequences: [],
        },
      },
      { when: 'Bluff', returnExactly: { kind: 'request_check', interactionId: 'bluff' } },
    ]);
    expect(narrationPrompt(narration).turn).not.toContain('authoredActions');
    expect(prompt.turn).not.toContain('negotiation');
  });

  it('distinguishes performing an available action from recording a narrative fact', async () => {
    const { context, narration } = await ask(play(), 'Can you help?', 'porter');
    const scene = {
      ...context.scene,
      interactions: [
        {
          id: 'quiet-bell',
          label: 'Pad the bell with cloth',
          words: ['muffle'],
          on: 'room',
          purpose: 'other',
          resolution: 'no-roll',
          done: false,
        } as const,
      ],
    };
    const attempt = rulingPrompt('adjudication', {
      ...context,
      scene,
      intent: {
        ...context.intent,
        type: 'improvise',
        targetIds: [],
        text: 'I tuck my scarf around the bell to keep it quiet.',
      },
    });
    expect(attempt.turn).toContain('same method and immediate purpose');
    expect(attempt.turn).toContain('journal');
    expect(JSON.parse(attempt.turn) as unknown).toHaveProperty(
      'authoredActions.roomMethods.methods',
      [{ action: 'Pad the bell with cloth', id: 'quiet-bell' }],
    );
    for (const option of [
      { on: 'porter' },
      { done: true },
      { resolution: { ability: 'dexterity' as const, dc: 12 } },
    ]) {
      const different = rulingPrompt('adjudication', {
        ...context,
        scene: { ...scene, interactions: [{ ...scene.interactions[0]!, ...option }] },
        intent: {
          ...context.intent,
          type: 'improvise',
          targetIds: [],
          text: 'I tuck the scarf under the bell.',
        },
      });
      expect(different.turn).not.toContain('"roomMethods"');
    }
    expect(JSON.parse(attempt.turn) as unknown).toHaveProperty(
      'authoredActions.options.0.returnExactly',
      {
        kind: 'resolve_without_roll',
        purpose: 'other',
        interactionId: 'quiet-bell',
        consequences: [],
      },
    );
    const proposal = rulingPrompt('adjudication', {
      ...context,
      scene,
      intent: {
        ...context.intent,
        text: 'Porter, if we use a scarf without hurting anyone, would that work?',
      },
    });
    expect(proposal.turn).not.toContain('same method and immediate purpose');
    expect(proposal.turn).not.toContain('roomMethods');
    expect(proposal.turn).toContain('"proposedTactic":true');
    expect(narrationPrompt(narration).turn).not.toContain('quiet-bell');
  });

  it('asks the speaker for one tentative reaction without adding a setting', async () => {
    for (const text of [
      'Porter, could we lure the hounds away with food instead?',
      'Porter, could we distract them with music instead?',
      'Porter, what if I lure them away with a little fruit?',
      'Porter, could a bell distract them without anyone getting hurt?',
      'Would some music calm them without a fight?',
      'Could we lure them away without fighting?',
      'Could a trail of fruit draw them away without hurting them?',
    ]) {
      const t = play();
      const exchange = await ask(t, text, 'porter');
      expect(
        t.metrics.map((m) => m.stage),
        text,
      ).toEqual(['narration']);
      expect(exchange.narration.outcomes).toEqual([]);
      const reply = narrationPrompt(exchange.narration);
      expect(JSON.parse(reply.turn), text).toMatchObject({
        address: 'Porter:',
        visible: [],
        previouslySaid: [],
        approach: { proposedTactic: true, asksTerms: false, avoidHarm: true },
      });
      expect(reply.instructions).toContain('using their own words');
      expect(reply.instructions).toContain('observation');
      expect(reply.instructions).toContain('your own voice');
      expect(reply.instructions).toContain('Never describe how to use it');
      expect(reply.instructions).toContain('first person');
      expect(reply.instructions).toContain('Do not echo the question');
      expect(reply.instructions).toContain('only the target');
      expect(reply.turn).toContain('Leave the player');
      expect(reply.turn).not.toContain('they could notice');
      expect(reply.instructions).toContain('No second possibility');
      expect(reply.turn).toContain('no information about their surroundings');
      expect(reply.turn).toContain('Use speechStyle for cadence');
      expect(reply.turn).not.toContain('what sign you would look for');
      expect(reply.turn).not.toContain('last word');
      expect(reply.turn).toContain('Never ask for an item already supplied');
      expect(reply.turn).toContain('unspecified target');
      expect(reply.turn).not.toContain('Start with the verb');
      expect(reply.instructions).not.toContain('Begin the quote directly with an action verb');
    }
  });

  it('keeps only a current public action with the same actor and witness for a follow-up', async () => {
    const t = play();
    const start = await ask(t, 'Porter, hello.', 'porter');
    const next = await ask(t, 'Porter, did that buy us time?', 'porter');
    const source = t.state.adjudications[start.narration.adjudicationId]!;
    const actor = t.state.creatures[source.actorId]!;
    const listener = t.state.creatures.porter!;
    const current = t.state.adjudications[next.narration.adjudicationId]!;
    const result = 'The gate is held open for one minute.';
    const action = {
      id: 'hold-gate',
      on: { object: 'gate' },
      purpose: 'operate',
      label: 'HIDDEN ACTION',
      resolution: 'no-roll',
      text: { success: result },
      provenance: 'homebrew',
    } as const;
    const world = {
      ...t.session.world,
      adventure: {
        ...t.session.world.adventure,
        interactions: [
          {
            ...action,
            words: [],
            failure: [],
            success: [{ category: 'set-state' as const, id: 'support', value: 'wedged' }],
          },
        ],
      },
    };
    const prior = {
      ...source,
      intentType: 'interact' as const,
      targetIds: ['gate'],
      interactionId: action.id,
      interactionResult: 'success' as const,
      basis: {
        entities: { [source.actorId]: actor.rev, porter: listener.rev },
        presence: {},
        state: { support: 1 },
      },
    };
    const entry = {
      ...t.state.chronicle.find((x) => x.adjudicationId === source.id)!,
      text: 'NARRATOR CANARY',
    };
    const state = {
      ...t.state,
      chronicle: [entry],
      adventureState: { support: { value: 'wedged', rev: 2 } },
      adjudications: { ...t.state.adjudications, [source.id]: prior },
    };
    const build = (s: typeof t.state = state, record = current) =>
      narrationContext(world, s, record, []);
    const repeat = {
      ...current,
      text: 'Porter, do we need to open the gate again before we go through?',
    };
    expect(localRuling(world, state, repeat)).toMatchObject({
      rule: 'result-question',
      decision: { purpose: 'question', consequences: [] },
    });
    for (const text of [
      'Did we open the other door?',
      'Did we promise the key?',
      'Did I open the gate? I walk through.',
      'I attack, what changed?',
      'I leave, what have you done and what do I still need to do?',
      'How long will the blessing last?',
    ]) {
      expect(localRuling(world, state, { ...current, text })?.rule).not.toBe('result-question');
    }
    const view = build();
    expect(view.lastPublicAction).toBe(result);
    const answer = narrationPrompt(view);
    expect(JSON.parse(answer.turn)).toHaveProperty('lastPublicAction', result);
    expect(answer.turn).not.toMatch(/NARRATOR CANARY|HIDDEN ACTION|wedged/);
    const asReferee = { ...current, targetIds: [], text: 'Aldric, how long will that last?' };
    const referee = narrationPrompt(build(state, asReferee));
    expect(JSON.parse(referee.turn)).toHaveProperty('lastPublicAction', result);
    expect(JSON.parse(referee.turn)).not.toHaveProperty('address');
    expect(referee.instructions).toContain('including future effects');
    const door = state.objects['oak-door']!;
    const withDoor = {
      ...prior,
      basis: { ...prior.basis, entities: { ...prior.basis.entities, 'oak-door': door.rev } },
    };
    // A later spoken request can change an object without an interaction ID.
    const afterTalk = {
      ...state,
      adjudications: { ...state.adjudications, [prior.id]: withDoor },
      chronicle: [
        ...state.chronicle,
        t.state.chronicle.find((x) => x.adjudicationId === current.id)!,
      ],
    };
    const follow = { ...asReferee, id: current.id + 1 };
    expect(build(afterTalk, follow).lastPublicAction).toBe(result);
    const changed = {
      ...afterTalk,
      objects: { ...state.objects, 'oak-door': { ...door, rev: door.rev + 1 } },
    };
    for (const targetIds of [[], ['porter']]) {
      expect(build(changed, { ...follow, targetIds }).lastPublicAction).toBeUndefined();
    }
    const again = narrationPrompt({
      ...view,
      lastPublicAction: 'The gate will stay open.',
      intent: {
        ...view.intent,
        text: 'Porter, do we need to open the gate again before we go through?',
      },
    });
    expect(JSON.parse(again.turn)).toHaveProperty('lastPublicAction', 'The gate will stay open.');
    expect(again.instructions).toContain('including future effects');
    expect(
      build({
        ...state,
        chronicle: [{ ...entry, holder: { kind: 'character', characterId: actor.entityId } }],
      }).lastPublicAction,
    ).toBeUndefined();
    expect(
      build({ ...state, adventureState: { support: { value: 'wedged', rev: 4 } } })
        .lastPublicAction,
    ).toBeUndefined();
    expect(
      build({
        ...state,
        creatures: { ...state.creatures, porter: { ...listener, rev: listener.rev + 1 } },
      }).lastPublicAction,
    ).toBeUndefined();
    for (const change of [
      { confidedTo: ['hero'] },
      { interactionResult: 'failure' as const },
      { basis: null },
      { basis: { ...prior.basis, entities: { ...prior.basis.entities, door: 1 } } },
      { actorId: 'someone-else' },
    ]) {
      const changed = { ...prior, ...change };
      expect(
        build({ ...state, adjudications: { ...state.adjudications, [prior.id]: changed } })
          .lastPublicAction,
      ).toBeUndefined();
    }
    for (const text of [
      'Porter, what changed? Open it again.',
      'I attack, what changed?',
      'Someone else, did that work?',
      'Porter, how long will the blessing last?',
      'Did that work, and who stole the money?',
    ]) {
      const mixed = narrationPrompt({ ...view, intent: { ...view.intent, text } });
      expect(JSON.parse(mixed.turn)).not.toHaveProperty('lastPublicAction');
    }
  });

  it('answers from what the listener can see now without announcing an absent person', async () => {
    const t = play();
    const result = await ask(t, 'Porter, how are things?', 'porter');
    const narration = { ...result.narration, outcomes: [] };
    const porter = narration.scene.creatures.find((c) => c.id === 'porter')!;
    const person = { ...porter, id: 'traveler', name: 'Rowan Hill', inRoom: true };
    for (const visibleToSpeaker of [false, true]) {
      const p = narrationPrompt({
        ...narration,
        scene: { ...narration.scene, creatures: [porter, { ...person, visibleToSpeaker }] },
        intent: { ...narration.intent, text: 'Porter, can you see Rowan now?' },
        recent: [
          { actor: 'Player', heard: 'NO LONGER TRUE', said: 'OLD-REPORT', sameListener: true },
        ],
      });
      expect(JSON.parse(p.turn)).toMatchObject({
        address: 'Porter:',
        subject: 'Rowan Hill',
        visible: visibleToSpeaker,
      });
      expect(p.turn).not.toMatch(/OLD-REPORT|NO LONGER TRUE|publicRole/);
      expect(p.instructions).toContain('Never infer absence');
    }
    const complex = narrationPrompt({
      ...narration,
      scene: { ...narration.scene, creatures: [porter, { ...person, visibleToSpeaker: true }] },
      intent: { ...narration.intent, text: 'Porter, can you see Rowan? What did he owe you?' },
    });
    expect(JSON.parse(complex.turn)).not.toHaveProperty('visible', true);

    const witness = narrationPrompt({
      ...narration,
      scene: { ...narration.scene, creatures: [porter, { ...person, visibleToSpeaker: false }] },
      known: [{ title: 'Arrival', text: 'The guest never came back.', fromListener: true }],
      intent: { ...narration.intent, text: 'Porter, did you see the return yourself?' },
    });
    const report = JSON.parse(witness.turn) as {
      previouslySaid: string[];
      delivery: string;
      scene: { people: { id: string }[] };
    };
    expect(report.previouslySaid).toEqual(['The guest never came back.']);
    expect(report.delivery).toContain('only what you knew then');
    expect(report.scene.people).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'traveler' })]),
    );
  });

  it('evaluates a temporary result from the present room without reciting an unrelated memory', async () => {
    const { context, narration } = await ask(play(), 'Talk to me.', 'porter');
    const text = 'Porter, did that settle it for good or did we only buy a little time?';
    const result = rulingPrompt('adjudication', {
      ...context,
      intent: { ...context.intent, text },
    });
    expect(result.turn).toContain('present result');
    for (const mixed of [
      'Porter, did that buy us time, and where did you last see the courier?',
      'Did that buy us time? What was she carrying?',
      'Did that buy us time or where was the courier?',
      'Who saw the courier, did that buy us time?',
    ]) {
      expect(
        rulingPrompt('adjudication', { ...context, intent: { ...context.intent, text: mixed } })
          .turn,
        mixed,
      ).not.toContain('present result');
      expect(
        narrationPrompt({
          ...narration,
          outcomes: [],
          intent: { ...narration.intent, text: mixed },
        }).turn,
        mixed,
      ).not.toContain('"visibleResult":');
    }
    const source = {
      ...narration,
      intent: { ...narration.intent, text },
      outcomes: [],
      scene: {
        ...narration.scene,
        room: { id: 'hall', name: 'Hall', description: 'The bell is still moving silently.' },
      },
      recent: [{ actor: 'Other', said: 'HIDDEN-CLAIM', heard: 'HIDDEN-HISTORY' }],
      known: [{ title: 'Other', text: 'HIDDEN-FACT' }],
      unapplied: 1,
      repeatedTestimony: true as const,
      recalledLines: ['HIDDEN-UNRELATED'],
    };
    const p = narrationPrompt(source);
    expect(p.turn).toContain('The bell is still moving silently.');
    expect(p.turn).not.toMatch(/HIDDEN|CANARY|recalledLines/);
    expect(p.instructions).toContain('lasting');
    const { repeatedTestimony: _repeated, ...declined } = source;
    expect(narrationPrompt(declined).turn).not.toContain('"visibleResult":');
    for (const change of [
      { interactionText: 'Action taken.' },
      { objectivesCompleted: ['Goal'] },
      { intent: { ...source.intent, text: 'Will you fix it for good?' } },
      { intent: { ...source.intent, text: 'What did they buy at the market?' } },
      { intent: { ...source.intent, text: 'Where did you last see them?' } },
      { intent: { ...source.intent, text: 'What will you sell us for now?' } },
      {
        scene: {
          ...source.scene,
          creatures: source.scene.creatures.map((c) => ({ ...c, inRoom: false })),
        },
      },
      { intent: { ...source.intent, text: 'Did that settle it for good and what will you pay?' } },
      {
        intent: { ...source.intent, text: 'Do you remember what I said about fixing it for good?' },
      },
    ])
      expect(narrationPrompt({ ...source, ...change }).turn).not.toContain('"visibleResult":');
  });

  it('suggests relevant terms only to the adjudicator for prices and counterproposals', async () => {
    const { context, narration } = await ask(play(), 'Can you double the reward?', 'porter');
    const creatures = context.scene.creatures.map((c) =>
      c.id === 'porter' && c.mind
        ? {
            ...c,
            mind: {
              ...c.mind,
              topics: [
                { topic: 'work', about: 'What the job pays', truth: 'fact' as const, heard: false },
                {
                  topic: 'my offer',
                  about: 'What it takes to pass',
                  truth: 'fact' as const,
                  heard: false,
                },
                {
                  topic: 'our wager',
                  truth: 'fact' as const,
                  heard: false,
                },
                {
                  topic: 'reward',
                  truth: 'fact' as const,
                  heard: false,
                  disclosure: 'withheld' as const,
                },
                {
                  topic: 'fee',
                  truth: 'fact' as const,
                  heard: true,
                  heardInPrivate: true as const,
                },
              ],
            },
          }
        : c,
    );
    const prompt = rulingPrompt('adjudication', {
      ...context,
      scene: { ...context.scene, creatures },
    });
    expect(JSON.parse(prompt.turn) as unknown).toHaveProperty('negotiation.options', [
      { category: 'tell', npcId: 'porter', topic: 'work', knownBy: 'actor', private: false },
    ]);
    expect(prompt.turn).not.toContain('earlier terms');
    const paying = rulingPrompt('adjudication', {
      ...context,
      scene: { ...context.scene, creatures },
      intent: { ...context.intent, text: 'Who is paying and how much is on offer?' },
    });
    expect(JSON.parse(paying.turn) as unknown).toHaveProperty('negotiation.options', [
      { category: 'tell', npcId: 'porter', topic: 'work', knownBy: 'actor', private: false },
    ]);
    const request = (text: string) =>
      JSON.parse(
        rulingPrompt('adjudication', {
          ...context,
          scene: { ...context.scene, creatures },
          intent: { ...context.intent, text },
        }).turn,
      ) as unknown;
    for (const text of [
      'What’s this job worth?',
      'What is the work worth?',
      'What is your offer per person?',
      'How much do we each get?',
      'Is the deal for the entire group?',
      'Is the offer still one purse for everyone?',
    ])
      expect(request(text), text).toHaveProperty('negotiation.options', [
        { category: 'tell', npcId: 'porter', topic: 'work', knownBy: 'actor', private: false },
      ]);
    for (const text of [
      'What is this wagon worth?',
      'Is this job worth risking our lives?',
      'How much time do we get?',
      'Is there room for the whole party?',
      'What is this job worth, privately?',
      'How much do we get to eat?',
      'How do we split up without a fight?',
      'Can I offer bread for the whole party instead of fighting?',
      'How do I do my share of the work?',
    ])
      expect(request(text), text).not.toHaveProperty('negotiation');
    for (const question of [
      'Can I make an offer for the whole party?',
      'Could you improve your offer for the whole party?',
      'Will you change the deal for everyone?',
    ])
      expect(request(question), question).toMatchObject({
        negotiation: { options: [{ topic: 'my offer' }] },
      });
    for (const question of ['What are the stakes of our wager?', 'What is the deal on the wager?'])
      expect(request(question), question).toMatchObject({
        negotiation: { options: [{ topic: 'our wager' }] },
      });
    for (const [question, topic] of [
      ['What is your offer, and what are the stakes of our wager?', 'my offer'],
      ['What is the job worth? And what about our bet?', 'work'],
      ['What are we betting, and is the deal for everyone?', 'work'],
    ] as const)
      expect(request(question), question).toMatchObject({
        negotiation: {
          options: [{ topic }, { topic: 'our wager' }],
        },
      });
    expect(request('What is your offer?')).toMatchObject({
      negotiation: { options: [{ topic: 'my offer' }] },
    });
    const revisit = rulingPrompt('adjudication', {
      ...context,
      scene: {
        ...context.scene,
        creatures: creatures.map((c) =>
          c.mind
            ? {
                ...c,
                mind: { ...c.mind, topics: c.mind.topics.map((t) => ({ ...t, heard: true })) },
              }
            : c,
        ),
      },
    });
    expect(revisit.turn).toContain('purpose converse and empty consequences');
    expect(revisit.turn).not.toContain('negotiation');
    expect(narrationPrompt(narration).turn).not.toContain('negotiation');
    const text = 'What still needs doing, and what can I get paid for now?';
    const paid = rulingPrompt('adjudication', {
      ...context,
      scene: { ...context.scene, creatures },
      intent: { ...context.intent, text },
    });
    expect(JSON.parse(paid.turn) as unknown).toHaveProperty('negotiation.options', [
      { category: 'tell', npcId: 'porter', topic: 'work', knownBy: 'actor', private: false },
    ]);
    const handoutContext = {
      ...narration,
      intent: { ...narration.intent, text },
      outcomes: [
        { kind: 'told', name: 'Porter', text: 'Two silver if the letter arrives.', private: false },
        {
          kind: 'discovery',
          name: 'A letter',
          clue: 'The seal is green.',
          handouts: ['Letter'],
          private: false,
        },
        { kind: 'told', name: 'Porter', text: 'Bring the receipt.', private: false },
      ],
    } satisfies Parameters<typeof narrationPrompt>[0];
    const handout = narrationPrompt(handoutContext);
    const mixed = narrationPrompt({
      ...handoutContext,
      outcomes: handoutContext.outcomes.map((o) =>
        o.kind === 'told' ? { ...o, knownBy: 'Hero' } : o,
      ),
    });
    expect(mixed.turn).not.toContain('confirmedSpeech');
    const toOne = narrationPrompt({
      ...handoutContext,
      outcomes: handoutContext.outcomes.map((o) => ({ ...o, knownBy: 'Hero' })),
    });
    expect(JSON.parse(toOne.turn) as unknown).toHaveProperty('listener', 'Hero');
    expect(JSON.parse(handout.turn) as unknown).toMatchObject({
      speaker: 'Porter',
      confirmedSpeech: 'Two silver if the letter arrives. Bring the receipt.',
      discoveries: [{ clue: 'The seal is green.', handouts: ['Letter'] }],
    });
    expect(handout.turn).not.toMatch(/CANARY|negotiation|A letter/);
    const repeat = {
      ...handoutContext,
      repeatedTestimony: true as const,
      recalledLines: ['Already-heard directions'],
      unapplied: 1,
    };
    const combined = narrationPrompt(repeat);
    expect(combined.turn).toBe(handout.turn);
    expect(combined.turn).not.toContain('Already-heard directions');
    expect(narrationPrompt({ ...handoutContext, unapplied: 1 }).turn).not.toContain(
      'confirmedSpeech',
    );
    expect(
      narrationPrompt({
        ...repeat,
        outcomes: repeat.outcomes.map((o) => ({ ...o, private: true })),
      }).turn,
    ).not.toContain('confirmedSpeech');
    const trade = rulingPrompt('adjudication', {
      ...context,
      scene: { ...context.scene, creatures },
      intent: { ...context.intent, text: 'What if I bring supplies instead?' },
    });
    expect(JSON.parse(trade.turn) as unknown).toHaveProperty('negotiation.options', [
      { category: 'tell', npcId: 'porter', topic: 'my offer', knownBy: 'actor', private: false },
    ]);
    const secret = rulingPrompt('adjudication', {
      ...context,
      scene: { ...context.scene, creatures },
      intent: { ...context.intent, text: 'I whisper about the reward.' },
    });
    expect(secret.turn).not.toContain('negotiation');
  });

  it('separates a preference against harm from offers and asks for a grounded next step', async () => {
    const { context, narration } = await ask(play(), 'Where should I look?', 'porter');
    const creatures = context.scene.creatures.map((c) =>
      c.id === 'porter' && c.mind
        ? {
            ...c,
            mind: {
              ...c.mind,
              topics: [
                { topic: 'work', about: 'what the job pays', heard: false, truth: 'fact' as const },
                { topic: 'locks', heard: false, truth: 'fact' as const },
                { topic: 'guess', heard: false, truth: 'belief' as const },
                {
                  topic: 'closed',
                  heard: false,
                  truth: 'fact' as const,
                  disclosure: 'withheld' as const,
                },
                {
                  topic: 'privileged',
                  heard: false,
                  truth: 'fact' as const,
                  heardInPrivate: true as const,
                },
              ],
            },
          }
        : c,
    );
    const ruling = (text: string, targetIds = ['porter']) =>
      JSON.parse(
        rulingPrompt('adjudication', {
          ...context,
          scene: { ...context.scene, creatures },
          intent: { ...context.intent, text, targetIds },
        }).turn,
      ) as Record<string, unknown>;
    const peaceful =
      'Porter, I’d rather lose a day’s wages than hurt anyone. What could I check first?';
    const both = 'How can we get past without hurting anyone, and how much will you pay?';
    for (const text of [
      peaceful,
      'I would rather forfeit the reward than kill anyone. Where should we start?',
      'I won’t kill them. How else could I get through?',
      'I don’t want to start a fight. Where can we search?',
      'Who knows how to get inside without starting a fight?',
      'Could we get through without drawing blood?',
      'Can we avoid a fight?',
      'I do not want to hurt anyone. Where can I start?',
      'Could I offer food instead of fighting?',
      'Can we avoid a fight and just offer them bread first?',
      'What if we offer them bread instead of fighting?',
      'How can we do this without anyone getting hurt?',
      'Could I leave out food instead of killing the beasts?',
      'Is there a way to do this peacefully?',
    ]) {
      const request = ruling(text);
      expect(request, text).not.toHaveProperty('negotiation');
      expect(request, text).toMatchObject({
        approach: {
          avoidHarm: true,
          asksTerms: false,
        },
      });
    }
    expect(ruling(peaceful).conversation).not.toContain('If players seek another approach');
    expect(ruling(peaceful)).toHaveProperty('approach.possibleTopics', [
      { category: 'tell', npcId: 'porter', topic: 'locks', knownBy: 'actor', private: false },
    ]);
    expect(ruling('Could we offer food instead of fighting?')).not.toHaveProperty(
      'approach.possibleTopics',
    );
    expect(ruling('Could we offer food instead of fighting?')).toHaveProperty(
      'approach.proposedTactic',
      true,
    );
    expect(ruling(both)).toMatchObject({
      approach: { avoidHarm: true, asksTerms: true },
      negotiation: { options: [{ npcId: 'porter', topic: 'work' }] },
    });
    for (const question of [
      'How can we avoid a fight, and is the offer per person?',
      peaceful + ' What is the deal?',
      'I’d rather give up my reward than hurt them. Is the offer still one purse for all?',
      'What is your offer if I do this peacefully?',
      'What is the job worth if we avoid a fight?',
      'Could we do this peacefully, and is your deal for the whole party?',
      'Is there a peaceful way, and is that offer for all of us?',
    ]) {
      expect(ruling(question), question).toMatchObject({
        approach: { asksTerms: true },
        negotiation: { options: [{ topic: 'work' }] },
      });
    }
    const priceOnly = ruling('Porter, if we talk instead of fighting, how much do we each get?');
    expect(priceOnly).not.toHaveProperty('approach.possibleTopics');
    expect(priceOnly).toHaveProperty('approach.termsOnly', true);
    for (const mixed of [
      'What is a peaceful way in, and what is your offer?',
      'What is your offer, and what is a peaceful way in?',
      'What is a peaceful way in? What gets paid?',
      'Porter, what is your offer? How could we do this peacefully?',
      'What gets paid and is there a peaceful way through?',
      'Suggest a peaceful way in. What gets paid?',
    ]) {
      const bothQuestions = ruling(mixed);
      expect(bothQuestions, mixed).not.toHaveProperty('approach.termsOnly');
      expect(bothQuestions, mixed).toHaveProperty('approach.possibleTopics');
      expect(bothQuestions, mixed).toHaveProperty('negotiation.options');
    }
    expect(ruling(both)).toHaveProperty('approach.possibleTopics');
    expect(ruling('If we talk instead of fighting, how much do we each get?')).toMatchObject({
      approach: { asksTerms: true },
      negotiation: { options: [{ npcId: 'porter', topic: 'work' }] },
    });
    expect(ruling('How much time do we have to avoid a fight?')).toHaveProperty(
      'approach.asksTerms',
      false,
    );
    expect(ruling(peaceful + ' What does it pay?')).toHaveProperty('approach.asksTerms', true);
    expect(ruling('Porter, might a bell distract them without a fight?')).toHaveProperty(
      'approach.proposedTactic',
      true,
    );
    expect(ruling('Porter, what can I inspect right here?')).toHaveProperty(
      'approach.stayHere',
      true,
    );
    expect(
      ruling("Porter, I won't hurt anyone. What can I check here before we go downstairs?"),
    ).toHaveProperty('approach.stayHere', true);
    const priority =
      "Porter, even if it costs us our wages, we'd still rather not hurt anyone. What can we inspect right here?";
    expect(ruling(priority)).toMatchObject({
      approach: { avoidHarm: true, stayHere: true, asksTerms: false },
    });
    expect(ruling(priority)).not.toHaveProperty('negotiation');
    expect(ruling(priority)).not.toHaveProperty('approach.possibleTopics');
    expect(
      ruling("If it costs me the fee, I'd still rather not hurt anyone. How much would you pay?"),
    ).toHaveProperty('approach.asksTerms', true);
    expect(ruling('If it costs me the fee, how much would I owe you?')).not.toHaveProperty(
      'approach',
    );
    expect(ruling('What can I check without going downstairs?')).toMatchObject({
      approach: { stayHere: true, asksTerms: false },
    });
    expect(ruling('What can I check downstairs?')).not.toHaveProperty('approach');
    expect(ruling('What can we check here without going downstairs?')).toHaveProperty(
      'approach.stayHere',
      true,
    );
    for (const text of [
      'I would rather fight than lose the reward. What will you pay?',
      'Can you pay me for the job?',
      'You promised a reward. Pay me now.',
      'I don’t want to avoid a fight. Where should we attack?',
      'How do I kill them instead of trying a peaceful approach?',
      'Can we settle this peacefully? Then pay me now.',
      'I promise to avoid a fight.',
      'I accept. Can we avoid a fight?',
      'Follow me. How can we avoid a fight?',
      'Porter, open the door. Can we get through peacefully?',
      'I’ll throw it. Can we get through peacefully?',
      'Pay me. Can we avoid a fight?',
      'Will you open the door peacefully?',
      'Could you open the door without hurting anyone?',
      'Porter, might you open the door without a fight?',
      'Porter, hand me the key. What can I check without leaving?',
      'Porter, what did you see? What can I check without leaving?',
      'Hand me the key and what can I inspect right here?',
      'What did you see? What can I inspect right here?',
      'Porter, can you please go with me to avoid a fight?',
      'Would you follow me to keep this peaceful?',
      'Can we avoid a fight, and would you unlock the door?',
      'I promise to avoid a fight. What now?',
      'I offer you a reward. Can we avoid a fight?',
      'Can you spare the time to help?',
      'I avoid a fight and open the gate.',
      'Can we avoid a fight? I open the gate.',
      'I whisper, can we avoid a fight?',
      'Did I tell you I would avoid a fight?',
    ])
      expect(ruling(text), text).not.toHaveProperty('approach');
    expect(ruling(peaceful, ['porter', 'baker'])).not.toHaveProperty('approach');

    const told = {
      kind: 'told',
      name: 'Porter',
      text: 'A latch is loose.',
      private: false,
    } as const;
    const price = { ...told, text: 'Five gold if the letter arrives.' };
    const note = {
      kind: 'discovery' as const,
      name: 'Letter',
      clue: 'The seal is green.',
      handouts: ['Receipt'],
      private: false,
    };
    const source = {
      ...narration,
      intent: { ...narration.intent, text: both },
      outcomes: [told, price, note],
      recent: [{ actor: 'Other', said: 'HIDDEN-CLAIM', heard: 'HIDDEN-HISTORY' }],
      known: [
        { title: 'Other', text: 'HIDDEN-FACT' },
        { title: 'Bell', text: 'The bell is cracked.', fromListener: true as const },
      ],
    };
    const prompt = narrationPrompt(source);
    expect(JSON.parse(prompt.turn) as unknown).toMatchObject({
      approach: { avoidHarm: true, asksTerms: true },
      confirmedSpeech: told.text + ' ' + price.text,
      discoveries: [{ clue: note.clue, handouts: note.handouts }],
      previouslySaid: ['The bell is cracked.'],
    });
    expect(prompt.turn).not.toMatch(/HIDDEN|CANARY|possibleTopics/);
    expect(prompt.instructions).toContain('one practical');
    expect(prompt.turn).toContain('absent person');
    expect(prompt.turn).toContain('Do not divide it');
    expect(prompt.instructions).toContain('even if it repeats the price');
    expect(JSON.parse(prompt.turn)).toMatchObject({
      noticeText: 'The seal is green.\nNew handout: Receipt',
    });
    expect(prompt.instructions).toContain('Use earlier observations only to guide your suggestion');
    expect(ruling(both)).toHaveProperty(
      'approach.instruction',
      expect.stringContaining('at most one relevant observation'),
    );
    expect(prompt.turn).toContain('entire confirmedSpeech verbatim');
    expect(prompt.instructions).toContain('exact address');
    expect(JSON.parse(prompt.turn) as unknown).toMatchObject({ address: 'Porter:' });
    expect(JSON.parse(prompt.turn) as unknown).not.toHaveProperty('listener');
    const personal = narrationPrompt({
      ...source,
      outcomes: [told, price, note].map((o) => ({ ...o, knownBy: 'Traveler' })),
    });
    expect(JSON.parse(personal.turn) as unknown).toMatchObject({
      speaker: 'Porter',
      listener: 'Traveler',
    });
    expect(personal.instructions).toContain('exact address');
    expect(JSON.parse(personal.turn) as unknown).toMatchObject({ address: 'Porter to Traveler:' });
    expect(personal.turn).not.toMatch(/HIDDEN|CANARY/);
    const multiple = narrationPrompt({ ...source, known: [] });
    expect(JSON.parse(multiple.turn) as unknown).toMatchObject({ visible: [] });
    expect(multiple.turn).not.toContain('You have no other lead');
    const groupTerms = narrationPrompt({
      ...source,
      outcomes: [],
      known: [{ title: 'Price', text: price.text, fromListener: true }],
      intent: { ...source.intent, text: 'How can we avoid a fight, and is the offer per person?' },
    });
    expect(groupTerms.turn).toContain('Five gp if the letter arrives.');
    expect(groupTerms.turn).toContain('visible');
    expect(groupTerms.turn).toContain('ask how the player plans');
    const local = narrationPrompt({
      ...source,
      outcomes: [],
      intent: { ...source.intent, text: 'What can I check here without going downstairs?' },
    });
    expect(JSON.parse(local.turn) as unknown).toMatchObject({
      speaker: 'Porter',
      previouslySaid: [],
    });
    expect(local.turn).not.toContain('The bell is cracked.');
    expect(local.instructions).toContain('Stay in this room');
    expect(local.instructions).toContain('Use the object name');
    const follow = narrationPrompt({
      ...source,
      outcomes: [],
      intent: { ...source.intent, text: peaceful },
    });
    const tactic = narrationPrompt({
      ...source,
      outcomes: [],
      intent: { ...source.intent, text: 'Could we offer food instead of fighting?' },
    });
    expect(JSON.parse(tactic.turn) as unknown).toMatchObject({
      visible: [],
      previouslySaid: [],
      approach: { proposedTactic: true },
    });
    const fresh = narrationPrompt({
      ...source,
      intent: { ...source.intent, text: peaceful },
      outcomes: [told],
    });
    expect(JSON.parse(fresh.turn) as unknown).toMatchObject({
      visible: [],
      previouslySaid: [],
      confirmedSpeech: told.text,
    });
    expect(follow.turn).toContain('The bell is cracked.');
    expect(follow.turn).toContain('One brief instruction only');
    expect(follow.turn).not.toMatch(/HIDDEN|CANARY|possibleTopics/);
    expect(follow.turn).toContain('willing to lose money');
    const earlier = narrationPrompt({
      ...source,
      outcomes: [],
      known: [{ title: 'Price', text: price.text, fromListener: true }],
    });
    expect(earlier.turn).toContain('Five gp if the letter arrives.');
    const share = narrationPrompt({
      ...source,
      outcomes: [],
      known: [{ title: 'Price', text: price.text, fromListener: true }],
      intent: {
        ...source.intent,
        text: 'If we talk instead of fighting, how much do we each get?',
      },
    });
    expect(share.turn).toContain('Five gp if the letter arrives.');
    expect(share.instructions).toContain('No advice');
    for (const amount of [
      'Two silver',
      '7 cp',
      'One electrum piece',
      'One platinum',
      'Four sp',
      'One meal',
    ]) {
      const prior = amount + ' if the letter arrives.';
      const partial = {
        ...source,
        known: [{ title: 'Price', text: prior, fromListener: true as const }],
        intent: {
          ...source.intent,
          text: 'If we talk instead of fighting, how much do we each get?',
        },
      };
      const earlierPrice = narrationPrompt({ ...partial, outcomes: [] });
      expect(earlierPrice.turn, amount).toContain(prior);
      expect(earlierPrice.instructions).toContain('gp for gold only');
      const newClue = narrationPrompt({ ...partial, outcomes: [told, note] });
      expect(newClue.turn, amount).toContain(prior);
    }
    const scenario =
      "Porter, I don't want to hurt anyone. If we deliver the letter but the gate is still blocked, what gets paid?";
    const result = narrationPrompt({
      ...source,
      intent: { ...source.intent, text: scenario },
      known: [],
      outcomes: [price, note],
    });
    expect(JSON.parse(result.turn) as unknown).toMatchObject({
      confirmedSpeech: price.text,
      discoveries: [{ clue: note.clue, handouts: note.handouts }],
    });
    expect(result.turn).not.toContain('visible');
    expect(result.instructions).toContain('speak the entire confirmedSpeech');
    expect(result.instructions).toContain('discovery clue word for word');
    expect(JSON.parse(result.turn)).toMatchObject({
      noticeText: 'The seal is green.\nNew handout: Receipt',
    });
    expect(result.instructions).toContain('noticeText');
    const isolated = narrationPrompt({
      ...source,
      intent: { ...source.intent, text: scenario },
      known: [{ title: 'Price', text: price.text, fromListener: true }],
      outcomes: [],
    });
    expect(isolated.turn).toContain('each condition independently');
    expect(isolated.turn).toContain('without personal names or motion');
    expect(JSON.parse(isolated.turn)).toMatchObject({ speaker: { name: 'Porter' } });
    expect(isolated.instructions).toContain('in digits and gp');
    expect(isolated.turn).not.toContain('without repeating amounts');
    expect(result.turn).not.toContain('what physical detail');
    const withLead = narrationPrompt({
      ...source,
      intent: { ...source.intent, text: scenario },
      outcomes: [price, note],
    });
    expect(withLead.turn).not.toContain('The bell is cracked.');
    expect(withLead.turn).not.toContain('approach');
    expect(share.turn).toContain('without repeating amounts or currency words');
    expect(prompt.turn).toContain('Omit any setting or time');
    expect(tactic.turn).toContain('Name the proposed tactic');
    expect(tactic.turn).toContain('ONLY nouns from the question');
    expect(earlier.turn).toContain('alreadyPaid');
    expect(earlier.turn).toContain('never an extra condition or waiver');
    expect(prompt.turn).toContain('never an extra condition or waiver');
    expect(follow.turn).not.toContain('govern payment');
    const later = narrationPrompt({
      ...source,
      known: [{ title: 'Price', text: price.text, fromListener: true }],
      outcomes: [told],
    });
    expect(later.turn).toContain('Five gp if the letter arrives.');
    expect(later.turn).toContain('address the earlier terms');
    const handoutAfterOffer = narrationPrompt({
      ...source,
      known: [{ title: 'Price', text: price.text, fromListener: true }],
      outcomes: [told, note],
    });
    expect(handoutAfterOffer.turn).toContain('address the earlier terms');
    expect(handoutAfterOffer.instructions).toContain('previouslySaid');
    expect(handoutAfterOffer.instructions).not.toContain('add a price');
    expect(JSON.parse(handoutAfterOffer.turn) as unknown).toMatchObject({
      confirmedSpeech: told.text,
      previouslySaid: ['Five gp if the letter arrives.'],
      discoveries: [{ clue: note.clue, handouts: note.handouts }],
    });
    for (const change of [
      { outcomes: [{ ...told, private: true }] },
      { outcomes: [told, { ...note, knownBy: 'Other' }] },
      { outcomes: [{ ...told, name: 'Other' }] },
      { unapplied: 1 },
      { interactionText: 'Accepted.' },
      { objectivesCompleted: ['Done'] },
    ])
      expect(narrationPrompt({ ...source, ...change }).turn).not.toContain('"approach":');
  });

  it('offers only freely shared outdoor facts to the adjudicator for an alternative lead', async () => {
    const { context } = await ask(play(), 'Can we start outside?', 'porter');
    const topic = { topic: 'courtyard', heard: false, truth: 'fact' as const };
    const creatures = context.scene.creatures.map((c) =>
      c.id === 'porter' && c.mind
        ? {
            ...c,
            mind: {
              ...c.mind,
              topics: [
                topic,
                { ...topic, topic: 'yard', disclosure: 'withheld' as const },
                { ...topic, topic: 'alley', heardInPrivate: true as const },
                { ...topic, topic: 'street', heard: true },
                { ...topic, topic: 'attic' },
              ],
            },
          }
        : c,
    );
    const prompt = (text: string) =>
      rulingPrompt('adjudication', {
        ...context,
        scene: { ...context.scene, creatures },
        intent: { ...context.intent, text },
      }).turn;
    expect(JSON.parse(prompt('Can we start outside?')) as unknown).toHaveProperty(
      'observations.options',
      [{ category: 'tell', npcId: 'porter', topic: 'courtyard', knownBy: 'actor', private: false }],
    );
    expect(prompt('I whisper, can we start outside?')).not.toContain('observations');
    expect(prompt('Can we start upstairs?')).not.toContain('observations');
  });

  it('keeps the speaker’s cadence through a follow-up without giving them the adventure or private notes', async () => {
    const t = play();
    const first = await ask(t, 'How big is this house?', 'porter');
    const next = await ask(t, 'And how do you like working here?', 'porter');
    const ruling = rulingPrompt('adjudication', next.context);
    expect(ruling.turn).toContain('CANARY-PRIVATE-GOAL');
    expect(ruling.instructions).toContain('each freely shared relevant topic');
    for (const turn of [ruling.turn, narrationPrompt(next.narration).turn]) {
      expect(turn.indexOf('And how do you like working here?')).toBeGreaterThan(
        turn.indexOf('How big is this house?'),
      );
    }
    for (const { narration } of [first, next]) {
      const prompt = narrationPrompt(narration);
      expect(prompt.turn).toContain('Dry and weary');
      expect(prompt.turn).toContain('The gardener is my sister.');
      expect(prompt.turn).toContain('Never invent relatives');
      expect(prompt.turn).not.toMatch(
        /CANARY-PRIVATE|CANARY-PORTER-NOTES|CANARY-SCRIBE|Reach the cell/,
      );
      expect(prompt.turn).toContain('Answer every question');
      expect(narration.scene.combat).toBeUndefined();
    }
    expect(next.narration.recent).toContainEqual(
      expect.objectContaining({ said: 'How big is this house?' }),
    );
    const focused = narrationPrompt({
      ...next.narration,
      // The mock records a narrative event. A simple conversational follow-up
      // has no event to present and uses only this listener's prior statements.
      outcomes: [],
      recent: [
        ...next.narration.recent,
        { actor: 'Hero', said: 'Other conversation', heard: 'UNRELATED-SPEAKER' },
      ],
      known: [...next.narration.known, { title: 'Porter said', text: 'UNRELATED-NAMESAKE' }],
    });
    expect(focused.turn).not.toContain('UNRELATED-NAMESAKE');
    expect(focused.turn).not.toContain('UNRELATED-SPEAKER');
    expect(focused.turn).toContain('How big is this house?');
    expect(focused.turn).toContain('four rooms in a row');
    expect(narrationPrompt(next.narration).turn).toContain('narrative-event');
    expect(focused.instructions).toContain('state your relationship first');
    const fresh = JSON.parse(narrationPrompt(first.narration).turn) as {
      previouslySaid: string[];
      confirmed: Array<{ text: string }>;
    };
    expect(fresh.confirmed[0]?.text).toMatch(/four rooms in a row/);
    expect(fresh.previouslySaid).toEqual([]);
    const joining = narrationPrompt({
      ...first.narration,
      scene: {
        ...first.narration.scene,
        creatures: first.narration.scene.creatures.map((c) =>
          c.id === 'porter' ? { ...c, following: first.narration.actor.name } : c,
        ),
      },
      outcomes: [
        { kind: 'escort', change: 'started', name: 'Porter', leader: first.narration.actor.name },
      ],
    });
    expect(joining.turn).toContain('You agreed to accompany');
    expect(joining.turn).not.toContain('oak-door');
  });

  it('keeps route advice tied to an active escort without implying movement or shared sight', async () => {
    const { narration } = await ask(
      play(),
      'Would you come back with me or should we press on?',
      'porter',
    );
    const company = {
      ...narration,
      outcomes: [],
      ending: { ...narration.ending, reason: 'no-roll' },
      scene: {
        ...narration.scene,
        creatures: narration.scene.creatures.map((c) => ({
          ...c,
          followingActor: true as const,
          following: narration.actor.name,
        })),
      },
      known: [{ title: 'Do not share', text: 'OTHER-WITNESS' }],
    };
    const response = narrationPrompt(company);
    expect(response.instructions).toContain('keep following their lead');
    expect(response.turn).toContain('The player leads. You follow.');
    expect(response.turn).toContain('share the room');
    expect(response.turn).not.toMatch(/OTHER-WITNESS|oak-door/);
    const distant = narrationPrompt({
      ...company,
      scene: {
        ...company.scene,
        creatures: company.scene.creatures.map((c) => ({ ...c, inRoom: false })),
      },
    });
    expect(distant.turn).toContain('outside their room');
    expect(distant.turn).not.toContain('oak-door');
    const ordinary = narrationPrompt({ ...company, scene: narration.scene });
    expect(ordinary.instructions).not.toContain('keep following their lead');
    const ended = narrationPrompt({
      ...company,
      outcomes: [{ kind: 'escort', name: 'Porter', leader: narration.actor.name, change: 'ended' }],
    });
    expect(ended.instructions).not.toContain('keep following their lead');
    expect(ended.turn).toContain('ended');
    const terms = narrationPrompt({
      ...company,
      intent: { ...narration.intent, text: 'Would you come back with me for double the pay?' },
    });
    expect(terms.instructions).not.toContain('keep following their lead');
    const history = narrationPrompt({
      ...company,
      intent: { ...narration.intent, text: 'Did the missing man go home?' },
    });
    expect(history.instructions).not.toContain('keep following their lead');
    const namesake = narrationPrompt({
      ...company,
      scene: {
        ...company.scene,
        creatures: company.scene.creatures.map(({ followingActor: _actor, ...c }) => c),
      },
    });
    expect(namesake.instructions).not.toContain('keep following their lead');
  });

  it('separates missing recollections from advice and newly confirmed testimony', async () => {
    const { narration } = await ask(play(), 'How big is this house?', 'porter');
    const question = (text: string, outcomes: typeof narration.outcomes = []) =>
      narrationPrompt({ ...narration, intent: { ...narration.intent, text }, outcomes }).turn;
    for (const text of ['What was the last thing your sister said?', 'What did she tell you?']) {
      const turn = question(text);
      expect(turn).toContain('Do not invent a conversation');
      expect(turn).toContain('The gardener is my sister.');
      expect(turn).not.toMatch(/CANARY-PRIVATE|CANARY-PORTER-NOTES|CANARY-SCRIBE/);
    }
    expect(question('Who here knows the layout?')).toContain('does not establish their job');
    expect(question('How do you suggest I approach her?')).toContain('your own idea');
    expect(question('What would you miss most?')).not.toContain('your own idea');
    expect(question('What should I avoid?')).toContain('movement, senses or voice');
    const report = question('What did she tell you?', narration.outcomes);
    expect(report).toContain('Never turn your opinions');
    expect(report).toContain('four rooms in a row');
    const advice = narrationPrompt({
      ...narration,
      intent: { ...narration.intent, text: 'Is there another approach without hurting anyone?' },
    });
    expect(advice.instructions).toContain('Begin with the full text');
    expect(advice.instructions).toContain('End the answer at the closing quote');
    expect(advice.turn).toContain('four rooms in a row');
    expect(advice.turn).not.toContain('your own idea');
    const clue = {
      kind: 'told',
      name: 'Porter',
      text: 'Try the courtyard.',
      private: false,
    } as const;
    const details = { ...clue, text: 'The gate faces north.' };
    const plan = 'What would you suggest instead?';
    const both = question(plan, [clue, details]);
    expect(JSON.parse(both) as unknown).toMatchObject({
      speaker: 'Porter',
      confirmedSpeech: 'Try the courtyard. The gate faces north.',
    });
    expect(both).not.toMatch(/CANARY|previouslySaid|recent/);
    expect(question(plan, [clue, { ...details, knownBy: 'Hero' }])).not.toContain(
      'confirmedSpeech',
    );
    expect(question(plan, [{ ...clue, private: true }])).not.toContain('confirmedSpeech');
    expect(question('What did I tell you?', [clue])).not.toContain('confirmedSpeech');
    expect(question('What did I tell you?')).toContain('Recall the player');
  });

  it('keeps a repeated public answer with the witness without exposing rejected topics', async () => {
    const t = play();
    const { context } = await ask(t, 'How big is this house?', 'porter');
    const adjudicationId = context.adjudicationId;
    const record = t.state.adjudications[adjudicationId]!;
    const repeat = (...topics: string[]) =>
      narrationContext(
        t.session.world,
        t.state,
        { ...record, text: 'What evidence do you have?' },
        topics.map((topic, seq) => ({
          seq,
          type: 'ConsequenceNotApplied' as const,
          payload: {
            adjudicationId,
            reason: 'CANARY-REASON',
            consequence: {
              category: 'tell' as const,
              npcId: 'porter',
              topic,
              knownBy: 'actor' as const,
              private: false,
            },
          },
        })),
      );
    const spoken = repeat('house');
    expect(spoken).toMatchObject({ unapplied: 1, repeatedTestimony: true });
    expect(spoken.recalledLines).toEqual(['The house has four rooms in a row.']);
    const prompt = narrationPrompt(spoken);
    expect(prompt.turn).toContain('previouslySaid":["The house has four rooms in a row.');
    expect(prompt.turn).toContain('distinguish what you can prove');
    const followUp = narrationPrompt({
      ...spoken,
      intent: { ...spoken.intent, text: 'How many rooms again?' },
    });
    expect(JSON.parse(followUp.turn) as unknown).toMatchObject({
      recalledLines: ['The house has four rooms in a row.'],
      delivery: expect.stringContaining('just the relevant sentence') as unknown,
    });
    expect(
      narrationPrompt({ ...spoken, intent: { ...spoken.intent, text: 'Could they go for me?' } })
        .turn,
    ).toContain('cannot speak for other people');
    expect(prompt.turn).not.toMatch(/CANARY-(?:REASON|PRIVATE|PORTER-NOTES)/);
    const mixed = repeat('house', 'CANARY-WITHHELD');
    expect(mixed.repeatedTestimony).toBeUndefined();
    expect(mixed.recalledLines).toBeUndefined();
    expect(narrationPrompt(mixed).turn).not.toMatch(/previouslySaid|CANARY-(?:REASON|WITHHELD)/);
    const declined = narrationPrompt({
      ...mixed,
      intent: { ...mixed.intent, text: 'Is there another approach?' },
    });
    expect(declined.turn).toContain('Nothing new happened');
    expect(declined.turn).toContain('your own idea');
    expect(declined.turn).toContain('CANARY-BENCH');
    expect(declined.turn).not.toMatch(
      /previouslySaid|recalledLines|CANARY-(?!BENCH)|openObjectives/,
    );
    expect(declined.instructions).toContain('Play the single speaker');
    expect(
      narrationPrompt({
        ...mixed,
        intent: { ...mixed.intent, text: 'Is there another approach?' },
        interactionText: 'The gate opens.',
      }).turn,
    ).toContain('The gate opens.');
  });

  it('answers questions about promises to others from this listener’s own conversation', async () => {
    const { narration } = await ask(play(), 'Did I tell you what I promised the baker?', 'porter');
    const memory = {
      ...narration,
      outcomes: [],
      unapplied: 0,
      ending: { ...narration.ending, reason: 'no-roll' as const },
      known: [{ title: 'Other', text: 'OTHER-TESTIMONY', fromListener: true as const }],
      playerStatements: ["Call me Grey. I'll bring you a hat."],
    };
    const personal = narrationPrompt(memory);
    expect(personal.turn).toContain("I'll bring you a hat.");
    expect(personal.turn).not.toMatch(/OTHER-TESTIMONY|oak-door|CANARY|previouslySaid/);
    expect(personal.instructions).toContain('another recipient');
    expect(personal.turn).toContain('Mention only the person they asked about');
    expect(personal.turn).not.toContain('playerCommitments');
    const own = narrationPrompt({
      ...memory,
      intent: { ...memory.intent, text: 'Did I tell you what I promised you?' },
    });
    expect(own.turn).toContain('playerCommitments');
    expect(own.turn).not.toContain('Mention only the person they asked about');
    // A companion can be on the far side of an open doorway. Conversation
    // does not give them the leader's view of the next room.
    const acrossDoor = (following: boolean, canHearActor: boolean) =>
      narrationPrompt({
        ...memory,
        scene: {
          ...memory.scene,
          creatures: memory.scene.creatures.map((c) => ({
            ...c,
            inRoom: false,
            ...(following ? { followingActor: true as const } : {}),
            canHearActor,
          })),
        },
      });
    const withinEarshot = acrossDoor(true, true);
    expect(withinEarshot.turn).toContain("I'll bring you a hat.");
    expect(withinEarshot.turn).not.toMatch(/OTHER-TESTIMONY|oak-door|CANARY|previouslySaid/);
    expect(withinEarshot.instructions).toContain('another recipient');
    expect(acrossDoor(false, true).instructions).not.toContain('another recipient');
    expect(acrossDoor(true, false).instructions).not.toContain('another recipient');
    const shared = narrationPrompt({
      ...memory,
      playerStatements: [...memory.playerStatements, 'I promised the baker a cup.'],
    });
    expect(shared.turn).toContain('I promised the baker a cup.');
    expect(JSON.parse(shared.turn) as unknown).toHaveProperty('reportsToRecall', [
      'I promised the baker a cup.',
    ]);
    expect(shared.turn).not.toContain('If the player never told you');
    const original = [
      "Call me Grey. I'll bring you a hat.",
      'Call me Robin instead.',
      'I promised Mina a lantern.',
      'I promised Min a jug.',
    ];
    const recall = (text: string, playerStatements = original) =>
      JSON.parse(
        narrationPrompt({ ...memory, playerStatements, intent: { ...memory.intent, text } }).turn,
      ) as Record<string, unknown>;
    const aboutMin = 'Did I tell you what I promised Min?';
    expect(recall(aboutMin).reportsToRecall).toEqual(['I promised Min a jug.']);
    const tell = narrationPrompt({
      ...memory,
      intent: { ...memory.intent, text: 'Porter, I promised Min a jug.' },
      recent: [{ actor: 'Grey', said: aboutMin, heard: 'You never told me.', sameListener: true }],
    });
    expect(tell.turn).toContain('The player is telling you this now');
    expect(tell.instructions).toContain('one brief acknowledgement');
    expect(tell.instructions).toContain('cadence only');
    const withNote = {
      ...memory,
      intent: { ...memory.intent, text: 'Porter, I promised Min a jug.' },
      outcomes: [
        {
          kind: 'fact' as const,
          category: 'promise',
          private: false,
          text: 'Red promised Min a jug instead of a kettle.',
        },
      ],
    };
    const heard = narrationPrompt(withNote);
    expect(heard.turn).not.toMatch(/kettle|Red promised/);
    expect(heard.turn).toContain('a jug');
    expect(withNote.outcomes[0]?.text).toContain('kettle');
    expect(tell.turn).toContain('No request, prior gift or delivery is established');
    expect(JSON.parse(tell.turn) as unknown).toHaveProperty('reportedPromise', {
      recipient: 'Min',
      gift: 'a jug',
    });
    const reported = (text: string) =>
      JSON.parse(narrationPrompt({ ...memory, intent: { ...memory.intent, text } }).turn) as Record<
        string,
        unknown
      >;
    expect(reported('We promised Mara West a copper kettle.').reportedPromise).toEqual({
      recipient: 'Mara West',
      gift: 'a copper kettle',
    });
    expect(reported('I promised you a cup.')).not.toHaveProperty('reportedPromise');
    for (const text of [
      'I promised you a cup.',
      'Porter, I promised to bring you a blue cup when I return.',
      "Porter, I'm going to bring you a white flower.",
      'I am going to bring you a jug.',
      'We’re going to bring you a hat.',
    ]) {
      const direct = reported(text);
      expect(direct.delivery).toContain('Acknowledge what they are telling you now');
      expect(direct).not.toHaveProperty('recent');
      expect(direct.address).toBe('Porter:');
      expect(direct.speaker).toEqual({ name: 'Porter', speechStyle: 'Dry and weary' });
      expect(direct.promisedGift).toEqual({ giver: 'player', recipient: 'Porter' });
      expect(direct.delivery).toContain('Nothing has been given yet');
      expect(direct.delivery).toContain('No imagined delivery');
    }
    for (const text of [
      'Did I promise you a cup?',
      'I promised to bring you a cup if you release him.',
      "I'm going to bring you a white flower if you let me in.",
      "I'm going to bring you a jug. I open the door.",
      'We are going to bring you a jug in exchange for the key.',
      'I promised you a cup. I open the gate.',
    ]) {
      expect(reported(text).delivery).not.toContain('Acknowledge what they are telling you now');
    }
    expect(reported('I promised to help.')).not.toHaveProperty('reportedPromise');
    expect(reported('Did I promise Min a jug?')).not.toHaveProperty('reportedPromise');
    expect(reported('I never promised Min a jug.')).not.toHaveProperty('reportedPromise');
    expect(reported('I promised Min a jug if we win.')).not.toHaveProperty('reportedPromise');
    expect(reported('I promised Min a jug but I broke it.')).not.toHaveProperty('reportedPromise');
    expect(reported('I promised Min a jug and I leave.')).not.toHaveProperty('reportedPromise');
    expect(tell.turn).toContain('No backstory or invented details');
    expect(tell.turn).not.toMatch(/You never told me|OTHER-TESTIMONY/);
    const more = narrationPrompt({
      ...memory,
      intent: { ...memory.intent, text: 'Porter, I promised Min a jug. Can you get one?' },
    });
    expect(more.turn).not.toContain('The player is telling you this now');
    expect(more.turn).not.toContain('reportedPromise');
    expect(recall(aboutMin, ['Porter, I promised Min a jug.']).reportsToRecall).toEqual([
      'Porter, I promised Min a jug.',
    ]);
    expect(recall(aboutMin, ['Suppose, I promised Min a jug.']).reportsToRecall).toBeUndefined();
    expect(
      recall(aboutMin, ['I never promised Min a jug.', 'If I promised Min a hat.']).reportsToRecall,
    ).toBeUndefined();
    expect(recall(aboutMin, ['I promised Mina a lantern.']).reportsToRecall).toBeUndefined();
    const direct = recall('What did I promise you? What name did I give you?');
    expect(direct.playerCommitments).toEqual(["I'll bring you a hat."]);
    expect(direct.delivery).toContain('Speak as the recipient');
    expect(direct.introductions).toContain(original[1]);
    expect(direct.currentIntroduction).toBe('Robin');
    const names = recall('What did I promise you? What name did I give you?', [
      "Porter, call me Grey. I'll bring you a hat.",
      'Porter, call me Red Fern.',
      'I promised Min a jug.',
    ]);
    expect(names.currentIntroduction).toBe('Red Fern');
    expect(names.playerCommitments).toEqual(["I'll bring you a hat."]);
    expect(names.introductions).toEqual(['Porter, call me Grey.', 'Porter, call me Red Fern.']);
    for (const denial of [
      'Do not call me Grey.',
      'My name is not Grey.',
      'Porter, my name is NOT Grey.',
      'My name is no longer Grey.',
      'My name is never Grey.',
      'My name is not Grey. I will bring you a hat.',
    ]) {
      const denied = recall('What name did I give you?', ['Call me Robin.', denial]);
      expect(denied.currentIntroduction, denial).toBeUndefined();
      expect(denied.playerStatements, denial).toEqual(['Call me Robin.', denial]);
      const first = narrationPrompt({ ...memory, intent: { ...memory.intent, text: denial } });
      expect(first.turn, denial).not.toContain('Stay with this introduction');
    }
    expect(
      recall('What name did I give you?', ['My name is Norton Grey.']).currentIntroduction,
    ).toBe('Norton Grey');
    expect(direct.playerStatements).toEqual(original);
    expect(direct.reportsToRecall).toBeUndefined();
    const updated = recall('What did I promise you?', [
      ...original,
      "I'll bring you a pen instead.",
    ]);
    expect(updated.playerCommitments).toEqual([original[0], "I'll bring you a pen instead."]);
    expect(
      recall(aboutMin, ['I promised Min a jug. I promised Min a box instead.']).reportsToRecall,
    ).toEqual(['I promised Min a jug.', 'I promised Min a box instead.']);
    const ordinary = narrationPrompt({
      ...memory,
      intent: { ...memory.intent, text: 'What did I see in the hall?' },
    });
    expect(ordinary.turn).toContain('OTHER-TESTIMONY');
    const newLine = narrationPrompt({
      ...memory,
      outcomes: [{ kind: 'told', name: 'Porter', text: 'NEW-TESTIMONY', private: false }],
    });
    expect(newLine.turn).toContain('NEW-TESTIMONY');
  });

  it.each([
    'The other way around? The parcel is lost but the gate is open. Would anything be owed then?',
    'What if we deliver the parcel but leave the gate shut? What would we be owed?',
    'Suppose I clear the gate but lose the parcel. How much for the whole party?',
    'What if both are done? How much do we get?',
    'Pretend we manage both. What would we receive?',
  ])(
    'isolates a reversed hypothetical without assuming an earlier answer was true for %s',
    async (text) => {
      const t = play();
      const { narration } = await ask(t, 'What did I tell you?', 'porter');
      const terms =
        'Ten gold for the parcel. Five more if you open the gate. One purse for the group.';
      const result = narrationPrompt({
        ...narration,
        outcomes: [],
        intent: { ...narration.intent, text },
        known: [
          { fromListener: true, title: 'Work', text: terms },
          { title: 'Somebody else', text: 'HIDDEN-PRICE' },
        ],
        playerStatements: ['Pretend I have already done it.'],
        recent: [
          { actor: 'Hero', said: 'Earlier question', heard: 'FIRST-CASE', sameListener: true },
        ],
      });
      expect(JSON.parse(result.turn)).toMatchObject({
        intent: { text },
        previouslySaid: [
          'Ten gp for the parcel. Five more if you open the gate. One purse for the group.',
        ],
        settlement: { alreadyPaid: [], newPayments: [], newCompletions: [] },
      });
      expect(result.turn).toContain('each condition independently');
      expect(result.turn).not.toContain('due now');
      expect(result.turn).toContain('preserve other units');
      expect(result.instructions).toContain('in digits and gp');
      expect(result.turn).not.toContain('publicRole');
      expect(result.turn).not.toMatch(
        /FIRST-CASE|Earlier question|HIDDEN-PRICE|Pretend I have|recent/,
      );
    },
  );

  it('supplies arithmetic only for a single unambiguous additive gp offer from the listener', async () => {
    const t = play();
    const { narration } = await ask(t, 'What did I tell you?', 'porter');
    const both = (...lines: string[]) => {
      const result = narrationPrompt({
        ...narration,
        outcomes: [],
        intent: { ...narration.intent, text: 'What if we did both? How much would we get?' },
        known: [
          ...lines.map((text) => ({ title: 'Work', text, fromListener: true as const })),
          { title: 'Rumour', text: 'Two gold for the ore, and three more if the mine is dry.' },
        ],
        playerStatements: ['Nine gold for the map, and ten more if it is legible.'],
        recalledLines: lines,
      });
      return (JSON.parse(result.turn) as { arithmetic?: unknown }).arithmetic;
    };
    const price = 'Eight gold for the letter, and five more if the gate opens.';
    expect(both(price)).toEqual({
      first: { condition: 'the letter', amount: '8 gp' },
      extra: { condition: 'the gate opens', amount: '5 gp' },
      ifBoth: '13 gp',
    });
    expect(both('19 gp for the sail, and 7 gp more if the crew returns.')).toEqual({
      first: { condition: 'the sail', amount: '19 gp' },
      extra: { condition: 'the crew returns', amount: '7 gp' },
      ifBoth: '26 gp',
    });
    for (const qualifier of [
      'Only if both jobs succeed do I pay anything.',
      'No partial credit.',
      'The bonus depends on the first job.',
      'The second price is in silver.',
      'Those amounts are per courier.',
      'Neither task counts by itself.',
      'Payment is all or nothing.',
      'The offer has changed.',
      'That is five apiece.',
      'Payable on delivery of the letter.',
    ]) {
      expect(both(price + ' ' + qualifier), qualifier).toBeUndefined();
      expect(both(qualifier, price), qualifier).toBeUndefined();
    }
    expect(both(price + ' A single payment for the whole group, not per courier.')).toBeUndefined();
    expect(both(price + ' Just one sum, not each.')).toMatchObject({ ifBoth: '13 gp' });
    expect(both(price + ' This is shared by the party.')).toMatchObject({ ifBoth: '13 gp' });
    expect(both(price, '7 gp for the lantern.')).toBeUndefined();
    for (const line of [
      '12 gp for the letter, or 5 more if sealed.',
      'Eight gold for the letter, and five silver more if sealed.',
      'Eight gold for the letter, and five more if sealed or dry.',
      'One hundred gp for the parcel, and six more if sealed.',
      '3 gp for the parcel, and four more if sealed. 2 gp for speed.',
      '7 gp for each box, and three more if dry.',
    ]) {
      expect(both(line)).toBeUndefined();
    }
  });

  it('keeps settled fees with the right speaker and separates farewells from endings', async () => {
    const t = play();
    const { narration } = await ask(t, 'What did I tell you?', 'porter');
    const terms = 'Ten gold for the parcel and 2 gold pieces if dry. The price is for everyone.';
    const offer = {
      ...narration,
      outcomes: [],
      known: [
        { fromListener: true as const, title: 'job', text: terms },
        { fromListener: true as const, title: 'goods', text: 'I have two gold rings.' },
      ],
      playerStatements: ['Make that fifty gold each!'],
      recalledLines: [terms],
    };
    const withLedger = (text: string, labels: string[], disclose = false) =>
      narrationPrompt({
        ...offer,
        intent: { ...offer.intent, text },
        scene: {
          ...offer.scene,
          creatures: offer.scene.creatures.map((c) => ({
            ...c,
            remembered: (c.id === 'porter' ? labels : ['Hidden fee']).map((label) => ({
              label,
              value: 'paid',
            })),
          })),
        },
        ...(disclose
          ? {
              known: [],
              recalledLines: [],
              outcomes: [
                { kind: 'told' as const, name: 'Porter', text: terms, private: false },
                {
                  kind: 'discovery' as const,
                  name: 'Poster',
                  clue: 'The parcel should be dry.',
                  handouts: ['Parcel notice'],
                  private: false,
                },
              ],
            }
          : {}),
      });
    const firstStatement = withLedger(
      'Porter, which fee have you paid me, and what do you still owe?',
      ['Delivery (10 gp)'],
      true,
    );
    expect(JSON.parse(firstStatement.turn)).toMatchObject({
      confirmedSpeech: terms,
      settlement: { alreadyPaid: ['Delivery (10 gp)'], newPayments: [] },
      noticeText: 'The parcel should be dry.\nNew handout: Parcel notice',
    });
    expect(firstStatement.turn).not.toContain('Hidden fee');
    expect(firstStatement.turn).not.toContain('discoveries');
    expect(firstStatement.turn).toContain('No inference about completion');
    expect(firstStatement.instructions).toContain('entire noticeText');
    expect(firstStatement.instructions).toContain('confirmedSpeech');
    expect(firstStatement.turn).toContain('Do not repeat numbers');
    const bothPaid = withLedger('Porter, pay the delivery fee again, please.', [
      'Delivery (10 gp)',
      'Dry parcel (2 gp)',
    ]);
    expect(JSON.parse(bothPaid.turn)).toMatchObject({
      settlement: { alreadyPaid: ['Delivery (10 gp)', 'Dry parcel (2 gp)'] },
    });
    expect(bothPaid.turn).toContain('already settled');
    expect(bothPaid.turn).not.toContain('unconfirmed requirement');
    expect(bothPaid.turn).not.toMatch(/Hidden fee|fifty|two gold rings/);
    for (const query of [
      'Is the shipment due before dark?',
      'I collected a lantern.',
      'Have the birds settled down?',
      'Have you paid attention?',
      'What if I pay you a fee instead?',
      'Do I owe you a fee?',
      'Is the bakery still open?',
    ])
      expect(withLedger(query, ['Delivery (10 gp)']).turn, query).not.toContain('already settled');
    const ordinary = withLedger('What did you pay me for?', ['Delivery (10 gp)']);
    expect(ordinary.turn).toContain('already settled');
    expect(ordinary.turn).toContain('Delivery (10 gp)');
    const claimContext = {
      ...offer,
      intent: { ...offer.intent, text: 'Porter, pay me the delivery fee again.' },
      scene: {
        ...offer.scene,
        creatures: offer.scene.creatures.map((c) => ({
          ...c,
          remembered: [{ label: 'Delivery (10 gp)', value: 'paid' }],
        })),
      },
    };
    for (const extra of [
      {
        outcomes: [
          { kind: 'told' as const, name: 'Porter', text: 'For you alone.', private: true },
        ],
      },
      { outcomes: [{ kind: 'told' as const, name: 'Other', text: 'Other deal.', private: false }] },
      { interactionText: 'The job is over.' },
      { unapplied: 1 },
      { objectivesCompleted: ['Delivered.'] },
      { intent: { ...claimContext.intent, targetIds: ['porter', 'baker'] } },
    ])
      expect(narrationPrompt({ ...claimContext, ...extra }).turn).not.toContain('already settled');
    const repeatedOffer = narrationPrompt({
      ...claimContext,
      intent: { ...claimContext.intent, text: 'Porter, which fee have you paid us?' },
      unapplied: 1,
      repeatedTestimony: true,
    });
    expect(JSON.parse(repeatedOffer.turn)).toMatchObject({
      settlement: { alreadyPaid: ['Delivery (10 gp)'], newPayments: [], newCompletions: [] },
      request: { from: 'Porter', to: 'the player' },
    });
    const proof = {
      ...claimContext,
      intent: {
        ...claimContext.intent,
        text: 'Porter, watch. I have the courier demonstrate how the bell works.',
      },
      interactionText: 'The little bell rings twice. The porter nods.',
    };
    const witnessed = narrationPrompt(proof);
    expect(witnessed.instructions).toContain('completed demonstration');
    expect(JSON.parse(witnessed.turn)).toMatchObject({ interactionText: proof.interactionText });
    expect(narrationPrompt({ ...claimContext, intent: proof.intent }).instructions).not.toContain(
      'completed demonstration',
    );
    for (const change of [
      { unapplied: 1 },
      { objectivesCompleted: ['Test'] },
      { outcomes: [{ kind: 'told' as const, name: 'Porter', text: 'It works.', private: false }] },
    ])
      expect(narrationPrompt({ ...proof, ...change }).instructions).not.toContain(
        'completed demonstration',
      );
    expect(ordinary.instructions).toContain('abbreviated units');
    expect(ordinary.turn).toContain('do not repeat the rest of the offer');
    const settlementFor = (
      label: string,
      pair = 'Ten gp for the letter, and four more if the gate opens.',
    ) => {
      return narrationPrompt({
        ...claimContext,
        intent: {
          ...claimContext.intent,
          text: 'Porter, which fee is paid and which one is unpaid?',
        },
        known: [{ title: 'Job', fromListener: true, text: pair }],
        recalledLines: [pair],
        scene: {
          ...offer.scene,
          creatures: offer.scene.creatures.map((c) => ({
            ...c,
            remembered: [{ label: c.id === 'porter' ? label : 'Other fee', value: 'paid' }],
          })),
        },
      });
    };
    // A shared price alone says nothing about which work was paid for.
    for (const label of ['Escort (10 gp)', 'Escort (4 gp)', 'Delivery (10 gp)', 'Gate (4 gp)']) {
      const reply = settlementFor(label);
      expect(JSON.parse(reply.turn)).toMatchObject({
        settlement: { alreadyPaid: [label], newPayments: [] },
        previouslySaid: ['Ten gp for the letter, and four more if the gate opens.'],
        quotedParts: [
          { amount: '10 gp', condition: 'the letter' },
          { amount: '4 gp', condition: 'the gate opens' },
        ],
      });
      expect(reply.turn).toContain('same work and the same price');
      expect(reply.turn).not.toMatch(/Other fee|14 gp|otherQuotedCondition/);
      expect(reply.turn).toContain('never report it as still due');
    }
    for (const note of [
      settlementFor('Porter (6 gp)'),
      settlementFor('Porter (4 sp)'),
      settlementFor('Porter (14 gp)'),
      settlementFor('Delivery (10 gp)', 'Ten gp for the letter, and ten more if the gate opens.'),
      settlementFor(
        'Delivery (10 gp)',
        'Ten gp for the letter, and four more if the gate opens. Only if both are complete.',
      ),
      bothPaid,
    ]) {
      expect(note.turn).not.toContain('priceComparison');
    }
    const received = withLedger('Porter, which fee have you paid us, and which is unpaid?', [
      'Delivery (10 gp)',
    ]);
    expect(JSON.parse(received.turn)).toMatchObject({
      request: { from: 'Porter', to: 'the player' },
    });
    expect(received.turn).toContain('you are the payer');
    expect(settlementFor('Delivery (10 gp)').turn).not.toContain('you are the payer');
    expect(JSON.parse(settlementFor('Porter (4 sp)').turn)).toMatchObject({
      quotedParts: [
        { amount: '10 gp', condition: 'the letter' },
        { amount: '4 gp', condition: 'the gate opens' },
      ],
    });
    expect(bothPaid.turn).not.toContain('previouslySaid');
    expect(bothPaid.turn).toContain('No inference about completion');
    expect(bothPaid.instructions).toContain('player requesting the fee');
    expect(witnessed.instructions).toContain('what the observer saw');
    expect(witnessed.instructions).toContain('evidence and response');
    expect(JSON.parse(witnessed.turn)).toHaveProperty('observer', 'Porter');
    const proposed = withLedger('Porter, suppose I deliver the parcel. How much would you pay?', [
      'Delivery (10 gp)',
    ]);
    expect(proposed.turn).toContain('each condition independently');

    const goodbye = withLedger('That settles it. Goodnight, Porter.', ['Delivery (10 gp)']);
    expect(goodbye.instructions).toContain('casual farewell');
    expect(goodbye.turn).not.toContain('Goodnight, Porter');
    expect(goodbye.instructions).toContain('no names');
    expect(goodbye.turn).not.toMatch(/fifty|delivery|remembered|parcel|rings/i);
    expect(
      withLedger('Goodnight, Porter. I close the job.', ['Delivery (10 gp)']).instructions,
    ).not.toContain('casual farewell');
    expect(withLedger('Goodnight, Porter.', ['Delivery (10 gp)'], true).instructions).not.toContain(
      'casual farewell',
    );
    expect(withLedger('Did you pay me in private?', ['Delivery (10 gp)']).turn).not.toContain(
      'already settled',
    );
  });

  it('keeps money in earlier speaker terms apart from counteroffers and fresh disclosures', async () => {
    const t = play();
    const { narration } = await ask(t, 'What did I tell you?', 'porter');
    const terms = 'Ten gold for the parcel and 2 gold pieces if dry. The price is for everyone.';
    const offer = {
      ...narration,
      outcomes: [],
      intent: { ...narration.intent, text: 'How much is that per person?' },
      playerStatements: ['Make that fifty gold each!'],
      known: [
        { fromListener: true as const, title: 'job', text: terms },
        { fromListener: true as const, title: 'goods', text: 'I have two gold rings.' },
        { title: 'Other', text: 'OTHER-TELLING' },
      ],
      recent: [
        {
          actor: 'Hero',
          said: 'Make that fifty gold each!',
          heard: terms,
          sameListener: true as const,
        },
      ],
      recalledLines: [terms],
    };
    const prior = 'Ten gp for the parcel and 2 gp if dry. The price is for everyone.';
    const prompt = narrationPrompt(offer);
    const turn = JSON.parse(prompt.turn) as Record<string, unknown>;
    expect(turn.previouslySaid).toEqual([prior, 'I have two gold rings.']);
    expect(turn.recalledLines).toEqual([prior]);
    expect(turn.playerStatements).toBeUndefined();
    expect(prompt.instructions).not.toContain('witness');
    expect(prompt.instructions).toContain('A job marked accepted is still open');
    expect(offer.playerStatements).toEqual(['Make that fifty gold each!']);
    expect(turn.recent).toBeUndefined();
    expect(turn.delivery).toContain('each condition exactly');
    const collect = (value: string) =>
      narrationPrompt({
        ...offer,
        intent: { ...offer.intent, text: 'I did it all. What can I collect now?' },
        scene: {
          ...offer.scene,
          creatures: offer.scene.creatures.map((c) => ({
            ...c,
            remembered:
              c.id === 'porter'
                ? [{ label: 'Delivery (10 gp)', value }]
                : [{ label: 'Other payment', value: 'paid' }],
          })),
        },
      });
    const outstanding = narrationPrompt({
      ...offer,
      recalledLines: [],
      intent: {
        ...offer.intent,
        text: 'Porter, am I already owed something, or have we only discussed it?',
      },
    });
    expect(outstanding.turn).toContain('Never combine separate conditions');
    expect(outstanding.turn).toContain('due now');
    expect(outstanding.turn).not.toMatch(/fifty|recent|OTHER-TELLING|each condition independently/);
    const possible = narrationPrompt({
      ...offer,
      recalledLines: [],
      intent: { ...offer.intent, text: 'Would we be owed anything if the parcel gets there wet?' },
    });
    expect(possible.turn).toContain('each condition independently');
    expect(possible.turn).not.toContain('due now');
    const history = narrationPrompt({
      ...offer,
      intent: { ...offer.intent, text: 'Have you paid us anything already?' },
    });
    expect(history.turn).toContain('only settlement.alreadyPaid');
    expect(history.turn).not.toContain('due now');
    const total = narrationPrompt({
      ...offer,
      intent: { ...offer.intent, text: 'What if we get both? How much would we earn?' },
    });
    expect(JSON.parse(total.turn)).not.toHaveProperty('recalledLines');
    expect(total.turn.split(prior)).toHaveLength(2);
    expect(total.turn).toContain('Second condition alone');
    const status = collect('accepted');
    expect(JSON.parse(status.turn) as unknown).toMatchObject({
      settlement: { alreadyPaid: [], newPayments: [], newCompletions: [] },
    });
    expect(status.turn).toContain('Never infer even partial success');
    expect(status.turn).toContain('Use gp as the only currency term');
    expect(status.turn).not.toContain('Other payment');
    expect(JSON.parse(collect('paid').turn) as unknown).toMatchObject({
      settlement: { alreadyPaid: ['Delivery (10 gp)'], newPayments: [], newCompletions: [] },
    });
    const memory = narrationPrompt({
      ...offer,
      intent: { ...offer.intent, text: 'Tell me about this place.' },
      recalledLines: [],
    });
    expect(JSON.parse(memory.turn) as unknown).toHaveProperty('recent', [
      { ...offer.recent[0], heard: prior },
    ]);
    expect(turn.delivery).toContain('proposals only');
    const claim = { ...offer.intent, text: 'You said fifty gold each. Right?' };
    const correction = narrationPrompt({ ...offer, intent: claim });
    expect(correction.turn).not.toContain('publicRole');
    expect(correction.turn).toContain('Briefly reject a false claim');
    expect(JSON.parse(correction.turn) as unknown).toMatchObject({
      intent: { ...claim, text: 'You said fifty gp each. Right?' },
      previouslySaid: [prior, 'I have two gold rings.'],
    });
    expect(claim.text).toBe('You said fifty gold each. Right?');
    expect(prompt.turn).not.toContain('OTHER-TELLING');
    expect(offer.known[0]?.text).toEqual(terms);
    const fresh = narrationPrompt({
      ...offer,
      intent: { ...offer.intent, text: 'What are your terms?' },
      outcomes: [{ kind: 'told', name: 'Porter', text: terms, private: false }],
      recalledLines: [],
    });
    expect(JSON.parse(fresh.turn) as unknown).toMatchObject({
      previouslySaid: ['I have two gold rings.'],
      confirmed: [{ text: terms }],
    });
    expect(fresh.turn).toContain('confirmed line word for word');
    const personal = narrationPrompt({
      ...offer,
      intent: narration.intent,
      recalledLines: [],
      playerStatements: ['Call me Grey.'],
    });
    expect(personal.turn).toContain('Call me Grey.');
    expect(personal.turn).not.toMatch(/parcel|gold rings|OTHER-TELLING/);
    expect(personal.turn).toContain('Recall the player');
    expect(
      narrationPrompt({
        ...offer,
        recalledLines: [],
        intent: { ...offer.intent, text: 'Remind me where I need to go.' },
      }).turn,
    ).toContain('parcel');
    expect(personal.turn).toContain('Never revisit an earlier question');
    const changed = narrationPrompt({
      ...offer,
      recalledLines: [],
      intent: { ...offer.intent, text: 'I’ll bring a cap instead.' },
    });
    expect(changed.turn).not.toMatch(/fifty gold|parcel/);
    expect(changed.turn).toContain('fifty gp');
    const amounts = ['I promise to pay ten gold each.', "I'll pay twenty gold each instead."];
    const promised = narrationPrompt({
      ...offer,
      recalledLines: [],
      playerStatements: amounts,
      intent: { ...offer.intent, text: 'What did I promise?' },
    });
    expect(JSON.parse(promised.turn) as unknown).toHaveProperty('playerStatements', [
      'I promise to pay ten gp each.',
      "I'll pay twenty gp each instead.",
    ]);
    expect(promised.turn).toContain('latest correction');
    const explicit = narrationPrompt({
      ...offer,
      recalledLines: [],
      playerStatements: amounts,
      intent: { ...offer.intent, text: 'How much did I promise to pay?' },
    });
    expect(explicit.turn).toContain("I'll pay twenty gp each instead.");
    expect(explicit.turn).not.toContain('parcel');
    const bid = narrationPrompt({
      ...offer,
      recalledLines: [],
      intent: { ...offer.intent, text: "I'll pay twenty gold each instead." },
    });
    expect(bid.turn).toContain("I'll pay twenty gp each instead.");
    expect(bid.turn).not.toContain('parcel');
    const names = ['Call me Grey.', 'Call me Blue instead.', "I'll bring a hat."];
    const gift = narrationPrompt({
      ...offer,
      recalledLines: [],
      playerStatements: names,
      intent: { ...offer.intent, text: 'What name did I give you and what did I promise?' },
    });
    expect(JSON.parse(gift.turn) as unknown).toMatchObject({
      introductions: names.slice(0, 2),
      currentIntroduction: 'Blue',
      playerStatements: names,
    });
    const changes = narrationPrompt({
      ...offer,
      recalledLines: [],
      intent: { ...offer.intent, text: 'What did I promise, and what was my name?' },
      playerStatements: [
        'I think you offered ten gold each.',
        "Call me Grey. I'll bring a book.",
        'Make it thirty gp.',
        'I will bring a pencil instead.',
      ],
    });
    expect(JSON.parse(changes.turn) as unknown).toMatchObject({
      negotiations: ['I think you offered ten gp each.'],
      playerCommitments: ["Call me Grey. I'll bring a book.", 'I will bring a pencil instead.'],
    });
    expect(amounts[1]).toBe("I'll pay twenty gold each instead.");
    expect(changed.turn).toContain('Answer as Porter');
    expect(changed.turn).not.toContain('"actor":');
    expect(changed.turn).toContain('I’ll bring a cap instead.');
  });

  it('keeps an alias given to another listener out of an introduction before a fact can be proposed', async () => {
    const { context } = await ask(play(), 'My name is Red Fern.', 'porter');
    const other = { actor: 'Ash', said: 'Call me Grey.', heard: 'Grey you are.' };
    const prior = {
      actor: 'Ash',
      said: 'Good morning.',
      heard: 'Hello.',
      sameListener: true as const,
    };
    const recent = [other, prior];
    const read = (text: string, targets = context.intent.targetIds) =>
      JSON.parse(
        rulingPrompt('adjudication', {
          ...context,
          recent,
          intent: { ...context.intent, text, targetIds: targets },
        }).turn,
      ) as { recent: unknown[] };
    expect(read('Porter, my name is Red Fern.').recent).toEqual([prior]);
    expect(read('Porter, call me Sam. I want to solve this without bloodshed.').recent).toEqual([
      prior,
    ]);
    expect(read('Porter, actually, call me Ira instead.').recent).toEqual([prior]);
    expect(read("Call me Robin. I'll bring you a cap.").recent).toEqual([prior]);
    expect(read('My name is not Grey.').recent).toEqual(recent);
    expect(read('My name is Robin. Will you take us there?').recent).toEqual(recent);
    expect(read('Call me Robin.', ['porter', 'baker']).recent).toEqual(recent);
    expect(recent).toEqual([other, prior]);
  });

  it('treats introductions as dialogue without suppressing a request in the same turn', async () => {
    const { context, narration } = await ask(
      play(),
      "Call me Grey. I'll bring you a cap.",
      'porter',
    );
    const read = (text: string, targets = context.intent.targetIds) =>
      JSON.parse(
        rulingPrompt('adjudication', {
          ...context,
          intent: { ...context.intent, text, targetIds: targets },
        }).turn,
      ) as { conversation?: string; intent: { text: string } };
    const introduction = read(context.intent.text);
    expect(introduction.conversation).toContain('Never use rename-entity');
    expect(introduction.conversation).toContain('purpose converse and empty consequences');
    const request = 'My name is Grey. Will you lead me to the gate?';
    const mixed = read(request);
    expect(mixed.conversation).toContain('Address any additional request');
    expect(mixed.intent.text).toBe(request);
    expect(read(request, []).conversation).toBeUndefined();
    expect(read(request, ['porter', 'baker']).conversation).toBeUndefined();
    const spoken = {
      ...narration,
      ending: { ...narration.ending, reason: 'no-roll' as const },
      outcomes: [
        {
          kind: 'fact' as const,
          category: 'promise',
          text: 'A cap for the porter.',
          private: false,
        },
      ],
      unapplied: 0,
    };
    const reply = narrationPrompt(spoken);
    expect(reply.turn).toContain('A cap for the porter.');
    expect(reply.turn).toContain('Stay with this introduction');
    expect(reply.turn).not.toMatch(/oak-door|CANARY/);
    const event = {
      ...spoken,
      actor: { ...spoken.actor, name: 'SHEETNAME West' },
      intent: { ...spoken.intent, text: "Porter, call me Grey. I'll bring you a cap." },
      outcomes: [
        {
          kind: 'fact' as const,
          category: 'narrative-event',
          text: 'SHEETNAME asked to be called Grey.',
          private: false,
        },
      ],
    };
    const alias = narrationPrompt(event);
    expect(alias.turn).toContain('Stay with this introduction');
    expect(alias.turn).toContain('asked to be called Grey');
    expect(alias.turn).not.toMatch(/SHEETNAME|CANARY|oak-door/);
    expect(event.outcomes[0]?.text).toBe('SHEETNAME asked to be called Grey.');
    const full = narrationPrompt({
      ...event,
      outcomes: [
        {
          kind: 'fact',
          category: 'promise',
          text: 'SHEETNAME West promised a cap.',
          private: false,
        },
      ],
    });
    expect(full.turn).toContain('The player promised a cap.');
    expect(full.turn).not.toMatch(/SHEETNAME|West/);
    const asking = narrationPrompt({ ...event, intent: { ...event.intent, text: request } });
    expect(asking.turn).not.toContain('Stay with this introduction');
    expect(asking.turn).toContain(request);
    expect(asking.turn).toContain('Only use the name the player gave you');
    const correction = {
      ...spoken,
      outcomes: [],
      intent: {
        ...spoken.intent,
        text: "Porter, I changed my mind. I'll bring you a cup instead of a cap.",
      },
    };
    expect(narrationPrompt(correction).turn).toContain('Only the replacement gift');
    for (const text of [
      "I'll bring you a cup instead of a cap. Where do I start?",
      "I'll bring you a cup and a cap.",
    ]) {
      const other = narrationPrompt({ ...correction, intent: { ...correction.intent, text } });
      expect(other.turn).not.toContain('Only the replacement gift');
    }
    for (const outcome of [
      { kind: 'fact' as const, category: 'promise', text: 'Private.', private: true },
      { kind: 'told' as const, name: 'Porter', text: 'New lead.', private: false },
    ]) {
      const extra = narrationPrompt({ ...spoken, outcomes: [...spoken.outcomes, outcome] });
      expect(extra.turn).not.toContain('Stay with this introduction');
      expect(extra.turn).toContain(outcome.text);
    }
    expect(
      narrationPrompt({ ...spoken, intent: { ...spoken.intent, text: request } }).turn,
    ).not.toContain('Stay with this introduction');
    const rename = narrationPrompt({
      ...spoken,
      outcomes: [],
      playerStatements: ["Call me Grey. I'll bring you a cap.", 'Actually call me Robin.'],
      intent: { ...spoken.intent, text: 'What name did I give you? What did I promise you?' },
    });
    expect(rename.turn).toContain('Answer both questions');
    expect(rename.turn).toContain('Actually call me Robin.');
    expect(rename.turn).toContain("I'll bring you a cap.");
  });

  it('separates a listener’s known name from an absent promise', async () => {
    for (const greeting of ['Call me Reed.', 'Porter, call me Reed. I want to avoid a fight.']) {
      const t = play();
      const intro = await ask(t, greeting, 'porter');
      const commitment = narrationPrompt({
        ...intro.narration,
        intent: { ...intro.narration.intent, text: "Porter, call me Reed. I won't hurt anyone." },
      });
      expect(commitment.instructions).toContain('exact commitment');
      expect(commitment.instructions).not.toContain('No promise');
      expect(commitment.turn).toContain("I won't hurt anyone.");
      expect(commitment.turn).not.toContain('speechStyle');
      const first = narrationPrompt(intro.narration);
      expect(JSON.parse(first.turn)).toMatchObject({ introduction: 'Reed', address: 'Porter:' });
      expect(first.instructions).toContain('No promise');
      if (greeting === 'Call me Reed.') expect(first.instructions).not.toContain('prefer peace');
      expect(first.instructions).toContain('no equipment');
      expect(first.turn).not.toContain('speechStyle');
      for (const text of [
        'Porter, did I promise you anything? What name did I give you?',
        'What name did I give you and what did I promise?',
      ]) {
        const answer = await ask(t, text, 'porter');
        const response = narrationPrompt(answer.narration);
        expect(answer.narration.outcomes).toEqual([]);
        expect(answer.narration.playerStatements).toEqual([greeting]);
        expect(JSON.parse(response.turn)).toMatchObject({
          address: 'Porter:',
          recall: { name: 'Reed', promise: 'none recorded' },
        });
        expect(response.instructions).toContain('remember no promise');
        expect(response.instructions).not.toContain('possibly a preference');
        expect(response.turn).not.toMatch(/publicRole|speechStyle|recent|scene/);
        expect(response.turn).not.toContain(answer.narration.actor.name);
        const extra = narrationPrompt({
          ...answer.narration,
          intent: { ...answer.narration.intent, text: text + ' What did you offer me?' },
        });
        expect(extra.turn).not.toContain('none recorded');
        const limited = narrationPrompt({ ...answer.narration, playerStatementsIncomplete: true });
        expect(limited.turn).not.toContain('none recorded');
        expect(limited.instructions).toContain('incomplete');
        expect(JSON.parse(limited.turn)).toMatchObject({ playerStatements: [greeting] });
        const kept = [
          'I promised you a pocket watch.',
          'I grew up by a mill.',
          'Actually, call me Moss instead.',
        ];
        // These fixtures replace the conversation to exercise the older
        // record format, which did not have a saved name.
        const { addressPlayerAs: _savedName, ...legacy } = answer.narration;
        const afterLimit = narrationPrompt({
          ...legacy,
          playerStatementsIncomplete: true,
          playerStatements: kept,
        });
        expect(JSON.parse(afterLimit.turn)).toMatchObject({
          playerStatements: kept,
          currentIntroduction: 'Moss',
          playerCommitments: [kept[0]],
        });
        expect(afterLimit.instructions).toContain('still remember');
        expect(afterLimit.turn).toContain('name you use for the player');
        expect(afterLimit.turn).toContain('you asked me to call you');
        expect(afterLimit.instructions).toContain('cannot rule out other promises');
        expect(afterLimit.turn).not.toContain('none recorded');
        const aboutOther = narrationPrompt({
          ...legacy,
          intent: { ...answer.narration.intent, text: 'What did I promise Ada?' },
          playerStatementsIncomplete: true,
          playerStatements: kept,
        });
        expect(JSON.parse(aboutOther.turn)).not.toHaveProperty('playerCommitments');
        const pledge = "Call me Reed. I won't hurt anyone.";
        const committed = narrationPrompt({ ...legacy, playerStatements: [pledge] });
        expect(JSON.parse(committed.turn)).toMatchObject({ playerStatements: [pledge] });
        expect(committed.turn).not.toContain('none recorded');
        const preference = "Porter, even if it costs me the fee, I'd still rather not hurt anyone.";
        const separate = narrationPrompt({
          ...legacy,
          playerStatements: [pledge, preference],
        });
        expect(JSON.parse(separate.turn)).toMatchObject({
          playerCommitments: [pledge],
          playerStatements: [pledge, preference],
        });
        expect(separate.turn).toContain('name you use for the player');
        expect(separate.turn).toContain('No new obligation');
        const conditional = narrationPrompt({
          ...legacy,
          playerStatements: ["If they leave, I won't hurt anyone."],
        });
        expect(JSON.parse(conditional.turn)).not.toHaveProperty('playerCommitments');
        const implicit = narrationPrompt({
          ...legacy,
          playerStatements: [greeting, 'You can count on my help tomorrow.'],
        });
        expect(JSON.parse(implicit.turn)).toMatchObject({
          recall: { promise: 'check playerStatements' },
          playerStatements: [greeting, 'You can count on my help tomorrow.'],
        });
      }
      expect(t.metrics.map((m) => m.stage)).toEqual(['narration', 'narration', 'narration']);
    }
  });

  it('keeps a cost preference and local inspection question free of new testimony', async () => {
    const t = play();
    const text =
      "Porter, if it costs me the reward, I'd still rather not hurt anyone. What can I check right here?";
    const exchange = await ask(t, text, 'porter');
    expect(t.metrics.map((m) => m.stage)).toEqual(['narration']);
    expect(exchange.narration.outcomes).toEqual([]);
    expect(JSON.parse(narrationPrompt(exchange.narration).turn)).toMatchObject({
      approach: { stayHere: true, avoidHarm: true, asksTerms: false },
    });
  });

  it('gives the listener only the player’s own background on a personal question', async () => {
    const t = play();
    const family = 'Porter, my family runs a print shop.';
    const childhood = 'I grew up near the sea.';
    for (const text of [family, childhood]) {
      const sent = await ask(t, text, 'porter');
      expect(sent.narration.outcomes).toEqual([]);
      const response = narrationPrompt(sent.narration);
      expect(JSON.parse(response.turn)).toMatchObject({ address: 'Porter:', intent: { text } });
      expect(response.turn).not.toMatch(/publicRole|scene|recent|previouslySaid|playerCommitments/);
      expect(response.instructions).toContain('No firsthand claims');
      expect(response.turn).toContain('no new plan');
      expect(response.turn).toContain('Only the player');
      expect(response.turn).toContain('No surrounding sights or sounds');
      expect(response.turn).toContain('End with a statement');
      expect(response.instructions).toContain('No commands or questions');
      expect(response.turn).toContain('appearance');
      expect(response.turn).toContain('only nouns from their statement');
      expect(response.turn).toContain('No interpretations');
      expect(response.instructions).toContain('in your own voice');
      expect(response.instructions).not.toContain('restatement');
      expect(response.instructions).not.toContain('Assume no prior knowledge');
      expect(response.instructions).toContain('whether you already knew');
      expect(response.instructions).toContain('Stop at the closing quote');
      expect(response.turn).not.toContain('Begin with');
      const vivid = narrationPrompt({
        ...sent.narration,
        scene: {
          ...sent.narration.scene,
          creatures: sent.narration.scene.creatures.map((c) =>
            c.id === 'porter' ? { ...c, speechStyle: 'Dry and direct, INVENTED-ACQUAINTANCE' } : c,
          ),
        },
      });
      expect(JSON.parse(vivid.turn)).toHaveProperty('speechStyle', 'Dry and direct');
      expect(vivid.turn).not.toContain('INVENTED-ACQUAINTANCE');
    }
    for (const text of [
      "Porter, I won't harm the hounds.",
      'Porter, we refuse to kill them.',
      "Porter, I'm worried about my father.",
      'Porter, I prefer to avoid a fight.',
      'Porter, I want to leave them a way out.',
    ]) {
      const reply = narrationPrompt((await ask(play(), text, 'porter')).narration);
      expect(reply.turn).toContain('feeling or intention alone');
      expect(reply.turn).not.toMatch(/publicRole|recent|scene/);
    }
    for (const text of [
      "Porter, I don't think every guard there is hostile.",
      'Porter, my sister thinks we should leave.',
    ]) {
      const reply = narrationPrompt((await ask(play(), text, 'porter')).narration);
      expect(reply.turn).toContain('opinion alone');
      expect(reply.instructions).not.toContain('second person');
      expect(reply.turn).toContain('no evidence of a visit');
      expect(reply.turn).not.toMatch(/publicRole|recent|scene/);
    }
    for (const text of [
      'Porter, what did I tell you about my family?',
      'Where did I tell you I grew up?',
    ]) {
      const asked = await ask(t, text, 'porter');
      const response = narrationPrompt(asked.narration);
      expect(JSON.parse(response.turn)).toMatchObject({
        address: 'Porter:',
        playerStatements: [text.includes('family') ? family : childhood],
      });
      expect(response.turn).not.toMatch(/scene|recent|publicRole/);
      expect(response.instructions).toContain('cannot recall');
      expect(response.instructions).toContain('No names inside');
      expect(response.instructions).toContain('each relevant detail');
      if (text.includes('family')) {
        const pair = [family, 'My sister thinks we should wait.'];
        const both = narrationPrompt({ ...asked.narration, playerStatements: pair });
        expect(JSON.parse(both.turn)).toMatchObject({ playerStatements: pair });
        expect(both.instructions).toContain('one short clause per detail');
        expect(both.instructions).not.toContain('one short sentence');
      }
      expect(asked.narration.outcomes).toEqual([]);
      expect(asked.narration.playerStatements).toEqual([family, childhood]);
      const selected = text.includes('family') ? family : childhood;
      const otherWithdrawal = narrationPrompt({
        ...asked.narration,
        playerStatements: [selected, 'I promised you a coat.', 'I take that back.'],
      });
      expect(JSON.parse(otherWithdrawal.turn)).toMatchObject({ playerStatements: [selected] });
      const topic = text.includes('family') ? family : childhood;
      for (const correction of [
        'I withdraw my statement.',
        'Forget what I said.',
        'I take it back.',
      ]) {
        const amended = narrationPrompt({
          ...asked.narration,
          playerStatements: ['I take that back.', topic, correction, 'Call me Finch.'],
        });
        expect(JSON.parse(amended.turn)).toMatchObject({ playerStatements: [topic, correction] });
        expect(amended.instructions).toContain('withdrawn');
      }
      const unrelated = narrationPrompt({
        ...asked.narration,
        playerStatements: ['I prefer to avoid a fight.'],
      });
      expect(JSON.parse(unrelated.turn)).toMatchObject({ playerStatements: [] });
    }
    expect(t.metrics.map((m) => m.stage)).toEqual(Array(4).fill('narration'));
  });

  it('keeps a retraction in dialogue without changing an outcome or asserting a cancellation', async () => {
    const t = play();
    const { narration } = await ask(t, 'Porter, I take that back.', 'porter');
    const result = narrationPrompt(narration);
    expect(result.turn).not.toContain('scene');
    expect(result.instructions).toContain('what they are withdrawing');
    const gift = 'Porter, I promised you a necklace.';
    const last = {
      actor: narration.actor.name,
      said: gift,
      heard: 'UNRELATED',
      sameListener: true as const,
    };
    const same = { ...narration, playerStatements: [gift], recent: [last] };
    const direct = narrationPrompt(same);
    expect(JSON.parse(direct.turn)).toMatchObject({ previousPromise: gift });
    expect(direct.turn).not.toContain('UNRELATED');
    expect(direct.instructions).not.toContain('what they are withdrawing');
    for (const recent of [
      [{ ...last, actor: 'Someone Else' }],
      [{ actor: last.actor, said: gift, heard: last.heard }],
      [{ ...last, onlyKnownBy: ['Privileged'] }],
      [last, { ...last, said: 'Good morning.' }],
    ]) {
      expect(narrationPrompt({ ...same, recent }).turn).not.toContain('necklace');
    }
    expect(narrationPrompt({ ...same, playerStatements: [] }).turn).not.toContain('necklace');

    expect(t.metrics.map((m) => m.stage)).toContain('adjudication');
    const action = narrationPrompt({
      ...narration,
      intent: { ...narration.intent, text: 'Porter, I take that key back.' },
    });
    expect(action.instructions).not.toContain('what they are withdrawing');
  });

  it('answers a simple promise question from this listener’s memory alone', async () => {
    const t = play();
    const text = 'Porter, did I promise you anything?';
    const { narration } = await ask(t, text, 'porter');
    const prompt = (playerStatements: string[], extra = {}) =>
      narrationPrompt({
        ...narration,
        playerStatements,
        recent: [{ actor: 'Other', said: 'I promised you a singing lesson.', heard: 'CANARY' }],
        ...extra,
      });
    for (const history of [[], ['Call me Ash.'], ['I grew up by the sea.']]) {
      const answer = prompt(history);
      expect(JSON.parse(answer.turn)).toMatchObject({ recall: { promise: 'none recorded' } });
      expect(answer.turn).not.toMatch(/CANARY|publicRole|speechStyle|nameRule|singing lesson/);
      expect(answer.instructions).toContain('No names inside the quote');
    }
    const incomplete = prompt([], { playerStatementsIncomplete: true });
    expect(incomplete.turn).not.toContain('none recorded');
    expect(incomplete.instructions).toContain('cannot recall');
    for (const line of [
      'I can help tomorrow.',
      'If he leaves, I will stay.',
      'You can count on me.',
      "Porter, I don't have any doubts I can help tomorrow.",
      "I don't have a sword lend me yours.",
      'I promise you a blanket.',
    ]) {
      expect(prompt([line]).turn).not.toContain('none recorded');
    }
    for (const playerStatementsIncomplete of [true, false]) {
      const history = [
        'I promised you a blue ribbon.',
        'I take that back.',
        'I promised the baker a loaf.',
      ];
      const separate = [history[0]!, 'My family runs a print shop.', 'I take that back.'];
      const stillCurrent = prompt(separate, { playerStatementsIncomplete });
      expect(JSON.parse(stillCurrent.turn)).toMatchObject({
        playerStatements: separate,
        playerCommitments: [history[0]],
      });
      const renewed = prompt([history[0]!, history[1]!, history[0]!], {
        playerStatementsIncomplete,
      });
      expect(JSON.parse(renewed.turn)).toMatchObject({ playerCommitments: [history[0]] });
      const withdrawn = prompt(history, { playerStatementsIncomplete });
      expect(JSON.parse(withdrawn.turn)).toMatchObject({ playerStatements: history });
      expect(JSON.parse(withdrawn.turn)).not.toHaveProperty('playerCommitments');
      expect(withdrawn.instructions).toContain('withdrawn');
    }
    const compound = prompt([], {
      intent: { ...narration.intent, text: text + ' What did you offer?' },
    });
    expect(compound.turn).not.toContain('none recorded');
  });

  it('uses only the listener’s player statements on recall without ruling on a new fact', async () => {
    const t = play();
    const greeting = await ask(t, 'Call me Sparrow.', 'porter');
    expect(t.metrics.map((m) => m.stage)).toEqual(['narration']);
    expect(greeting.narration.outcomes).toEqual([]);
    expect(narrationPrompt(greeting.narration).turn).not.toContain(greeting.narration.actor.name);
    const correction = await ask(t, 'I changed my mind. Call me Robin instead.', 'porter');
    const ruling = rulingPrompt('adjudication', correction.context);
    expect(ruling.turn).toContain('An alias belongs to the player');
    expect(ruling.turn).toContain('include the listener in subjectIds');
    expect(ruling.turn).toContain('reserving private true for a deliberate player-only secret');
    const before = t.metrics.length;
    const answer = await ask(
      t,
      'What name did I give you? What did I promise to bring you?',
      'porter',
    );
    expect(t.metrics.slice(before).map((m) => m.stage)).toEqual(['narration']);
    expect(answer.narration.outcomes).toEqual([]);
    const prompt = narrationPrompt(answer.narration);
    expect(JSON.parse(prompt.turn) as unknown).toHaveProperty('playerStatements', [
      'Call me Sparrow.',
      'I changed my mind. Call me Robin instead.',
    ]);
    expect(prompt.turn).toContain('Recall the player');
    expect(prompt.turn).toContain('A request to use a name is not a promise');
    // Synthetic histories below predate saved introductions.
    const { addressPlayerAs: savedName, ...legacy } = answer.narration;
    expect(savedName).toBe('Robin');
    for (const text of [
      'What did I ask you to call me?',
      'Do you remember my name?',
      'What name should you use now?',
    ]) {
      const emptyName = narrationPrompt({
        ...legacy,
        intent: { ...answer.narration.intent, text },
        playerStatements: [],
      });
      expect(JSON.parse(emptyName.turn), text).toMatchObject({ recall: { name: 'unknown' } });
      expect(emptyName.turn).not.toContain(answer.narration.actor.name);
      expect(emptyName.turn).not.toContain('tin badge');
      expect(emptyName.instructions).toContain('exact address');
    }
    for (const playerStatements of [
      ['Hello, I am Brook.'],
      ['Call me Ash.', 'Actually I am Brook.'],
      ['I promised to bring you a tin badge.'],
    ]) {
      const history = narrationPrompt({
        ...legacy,
        intent: { ...answer.narration.intent, text: 'What name did I give you?' },
        playerStatements,
      });
      expect(JSON.parse(history.turn)).toMatchObject({
        playerStatements,
        recall: { name: 'check playerStatements' },
      });
      expect(JSON.parse(history.turn)).not.toHaveProperty('currentIntroduction');
      expect(history.turn).not.toContain(answer.narration.actor.name);
    }
    const established = narrationPrompt({
      ...legacy,
      intent: { ...answer.narration.intent, text: 'What name should you use now?' },
      playerStatements: ['Call me Sage.', 'Actually, call me Brook instead.'],
    });
    expect(JSON.parse(established.turn)).toMatchObject({
      currentIntroduction: 'Brook',
      introduction: 'Actually, call me Brook instead.',
    });
    expect(established.turn).not.toContain('Sage');
    expect(established.instructions).not.toContain('currentIntroduction');
    expect(established.instructions).toContain('actual name');
    const remembered = narrationPrompt({
      ...legacy,
      intent: { ...answer.narration.intent, text: 'Porter, do you remember my name?' },
      playerStatements: ['Porter, call me Maple. I want to avoid a fight.'],
    });
    expect(remembered.instructions).not.toContain('currentIntroduction');
    expect(JSON.parse(remembered.turn)).toMatchObject({ currentIntroduction: 'Maple' });
    expect(established.instructions).not.toContain('never told');
    for (const text of ['Did I ever ask you to call me Ash?', 'Did I ask you to call me Sage?']) {
      const check = narrationPrompt({
        ...legacy,
        intent: { ...answer.narration.intent, text },
        playerStatements: ['Call me Sage.', 'Actually, call me Brook instead.'],
      });
      expect(JSON.parse(check.turn), text).toMatchObject({
        currentIntroduction: 'Brook',
        introductions: ['Call me Sage.', 'Actually, call me Brook instead.'],
      });
      expect(check.turn).not.toContain(answer.narration.actor.name);
      expect(check.turn).not.toContain('"recent"');
    }
    const corrected = narrationPrompt({
      ...legacy,
      intent: {
        ...answer.narration.intent,
        text: 'What name should you use now and what did I promise you?',
      },
      playerStatements: [
        'Porter, call me Sage. I want to solve this without bloodshed.',
        'I promised you a tin badge.',
        'Porter, actually, call me Blair instead.',
      ],
    });
    expect(JSON.parse(corrected.turn)).toMatchObject({
      currentIntroduction: 'Blair',
      playerCommitments: ['I promised you a tin badge.'],
      recall: { name: 'Blair' },
    });
    expect(JSON.parse(prompt.turn)).toMatchObject({
      recall: { name: 'Robin', promise: 'check playerStatements' },
    });
    for (const playerStatements of [[], ['Call me Robin.', "I'm going to bring you a cap."]]) {
      const evidence = narrationPrompt({ ...legacy, playerStatements });
      expect(JSON.parse(evidence.turn)).toMatchObject({
        playerStatements,
        recall: { promise: playerStatements.length ? 'check playerStatements' : 'unknown' },
        ...(playerStatements.length
          ? { currentIntroduction: 'Robin', playerCommitments: ["I'm going to bring you a cap."] }
          : {}),
      });
    }

    expect(prompt.instructions).toContain('Answer each requested part');
    const nearby = narrationPrompt({
      ...answer.narration,
      scene: {
        ...answer.narration.scene,
        creatures: answer.narration.scene.creatures.map((c) => ({ ...c, inRoom: false })),
      },
    });
    expect(nearby.turn).toContain('Call me Robin instead.');
    expect(nearby.turn).toContain('takes precedence over the character sheet');
    expect(nearby.turn).toContain('Respect the listener’s location');
    expect(nearby.instructions).not.toContain('Play the single speaker');
    const general = narrationPrompt({
      ...answer.narration,
      interactionText: 'The gate opens.',
      recent: [
        { actor: 'Hero', said: 'Call me Hawk.', heard: 'Hello.' },
        { actor: 'Hero', said: 'Call me Robin instead.', heard: 'Hello.', sameListener: true },
      ],
    });
    expect(general.turn).not.toContain('Hawk');
    expect(general.turn).toContain('Robin');
    const count = t.metrics.length;
    await ask(t, 'What name did I give you? I hand over the key.', 'porter');
    expect(t.metrics.slice(count).map((m) => m.stage)).toContain('adjudication');
  });

  it('presents a speaker’s statements with one public copy of the same handout', async () => {
    const { narration } = await ask(play(), 'How big is the house?', 'porter');
    const line = { kind: 'told', name: 'Porter', knownBy: 'hero', private: false } as const;
    const notice = {
      kind: 'discovery' as const,
      private: false,
      name: 'Room list',
      clue: 'Read the map.',
      handouts: ['Plan'],
    };
    const result = deterministicSummary({
      ...narration,
      outcomes: [
        { ...line, text: 'Four rooms.' },
        { ...notice, knownBy: 'hero' },
        { ...line, text: 'Mind the stairs.' },
        notice,
      ],
    });
    expect(result).toContain('Porter, to hero: "Four rooms. Mind the stairs."');
    expect(result.match(/New handout/g)).toHaveLength(1);
    expect(result).toContain('Read the map.');
    expect(narrationPrompt({ ...narration, interactionText: 'The gate opens.' }).turn).toContain(
      'The gate opens.',
    );
  });

  it('uses only settled payments from the current speaker if the answer is blocked', async () => {
    const { narration } = await ask(play(), 'How big is the house?', 'porter');
    const recalled = {
      ...narration,
      outcomes: [],
      scene: {
        ...narration.scene,
        creatures: narration.scene.creatures.map((c) => ({
          ...c,
          remembered: [
            { label: c.id === 'porter' ? 'Portage (3 gp)' : 'Another speaker', value: 'paid' },
            { label: 'Lodgings', value: 'unpaid' },
          ],
        })),
      },
    };
    const reply = deterministicSummary({
      ...recalled,
      intent: { ...recalled.intent, text: 'What have you paid?' },
    });
    expect(reply).toContain('Portage (3 gp)');
    expect(reply).not.toMatch(/Another speaker|Lodgings/);
    expect(deterministicSummary(recalled)).not.toContain('Portage');
  });

  it('routes an extended spell question to the referee with no NPC dialogue, scene secrets or consequences', async () => {
    const t = play();
    const id = t.declare('Aldric, can I cast Prayer of Healing again?', 'talk', [], 'hero-1');
    await t.settle();
    const result = t.diagnostics.find((d) => d.kind === 'narration' && d.adjudicationId === id);
    if (result?.kind !== 'narration') throw Error('Expected a narration request');
    expect(result.context.outcomes).toEqual([]);
    const prompt = narrationPrompt(result.context);
    expect(prompt.instructions).toContain('never a ritual');
    expect(prompt.turn).toContain('eligible to receive Prayer of Healing once.');
    expect(prompt.instructions).toContain('Each recipient can benefit only once per Long Rest');
    expect(prompt.instructions).toContain('Never infer a number of prayers from slot count');
    expect(prompt.turn).not.toMatch(/receivedPrayer|camp\.rested/);
    expect(prompt.instructions).toContain('Spells compass');
    expect(prompt.instructions).toContain('Exploration has no turns');
    expect(prompt.instructions).toContain(
      'Receiving it never prevents casting it on a different eligible recipient',
    );
    const context = result.context;
    if (!context.scene.casting) throw Error('Expected casting context');
    const scene = {
      ...context.scene,
      casting: {
        ...context.scene.casting,
        lastPrayer: '2d8 [1, 8] + 4 Disciple of Life · Short Rest · Mara +8 HP',
      },
    };
    expect(narrationPrompt({ ...context, scene }).turn).not.toContain('Mara +8 HP');
    const request = (text: string) =>
      narrationPrompt({ ...context, scene, intent: { ...context.intent, text } }).turn;
    const actual = request('How much did my Prayer of Healing restore?');
    expect(actual).toContain('Mara +8 HP');
    expect(actual).not.toContain('2d8');
    const initiate = narrationPrompt({
      ...context,
      scene: {
        ...scene,
        casting: {
          ...scene.casting,
          receivedPrayer: true,
          camp: { characterId: 'hero-1', hours: 4, rested: true },
          prepared: [{ name: 'Find Familiar', slots: [1], magicInitiate: 'Available once.' }],
        },
      },
    });
    expect(initiate.turn).toContain('You cannot receive another');
    expect(initiate.turn).toContain('Trance requires 4 hours');
    expect(initiate.turn).toContain('60 minutes using Magic Initiate without a slot');
    expect(initiate.turn).not.toContain('60 minutes using a level 1 slot');
    expect(request('What did I roll for Prayer of Healing?')).toContain('2d8 [1, 8]');
    expect(prompt.instructions).toContain('level 1 slots, which can never pay for it');
    expect(prompt.instructions).not.toContain('End familiar turn');
    expect(prompt.turn).not.toMatch(/speechStyle|CANARY-PRIVATE|CANARY-COT|completeWhen/);
  });
  it('separates current preparations, legal swaps and extended casting in the referee request', async () => {
    const t = play();
    const id = t.declare('Aldric, can I prepare spells during my Long Rest?', 'talk', [], 'hero-1');
    await t.settle();
    const result = t.diagnostics.find((d) => d.kind === 'narration' && d.adjudicationId === id);
    if (result?.kind !== 'narration' || !result.context.scene.casting)
      throw Error('Expected casting context');
    const context = result.context;
    const prompt = narrationPrompt({
      ...context,
      scene: {
        ...context.scene,
        casting: {
          receivedPrayer: false,
          lastPrayer: 'Earlier healing roll',
          prepared: [
            { name: 'Prayer of Healing', slots: [2] },
            { name: 'Mending', slots: [0] },
          ],
          camp: {
            characterId: 'hero-1',
            hours: 8,
            rested: false,
            preparation: {
              key: 'cleric.prepared',
              ids: ['command', 'prayer-of-healing'],
              choices: [
                { id: 'blindness-deafness', name: 'Blindness/Deafness' },
                { id: 'command', name: 'Command' },
                { id: 'hold-person', name: 'Hold Person' },
                { id: 'prayer-of-healing', name: 'Prayer of Healing' },
              ],
            },
          },
        },
      },
    });
    const facts = JSON.parse(prompt.turn) as Record<string, unknown>;
    expect(prompt.turn).not.toContain('Earlier healing roll');
    expect(facts['currentPreparations']).toEqual(['Command', 'Prayer of Healing']);
    expect(facts['availableReplacements']).toEqual(['Blindness/Deafness', 'Hold Person']);
    expect(facts['extendedCasting']).toEqual([
      { name: 'Prayer of Healing', slots: [2] },
      { name: 'Mending', slots: [0] },
    ]);
  });
  it.each([
    'Can I dismiss and recall my familiar without incense?',
    'How do I resume my Long Rest and finish it?',
  ])('keeps the combined question %s with the referee', async (text) => {
    const t = play();
    const { narration } = await ask(t, text);
    expect(t.metrics.map((m) => m.stage)).toEqual(['narration']);
    expect(narration.scene.casting).toBeDefined();
    expect(narration.outcomes).toEqual([]);
  });
  it('uses the current total after interruptions and distinguishes recall from casting', async () => {
    const t = play();
    const { narration } = await ask(t, 'How long is my Long Rest?');
    const prompt = (hours: number, interrupted: boolean, text = 'How long is my Long Rest?') =>
      narrationPrompt({
        ...narration,
        intent: { ...narration.intent, text },
        scene: {
          ...narration.scene,
          casting: {
            receivedPrayer: false,
            prepared: [],
            camp: {
              characterId: 'hero-1',
              hours: 4,
              rested: false,
              pending: { restId: 10, hours, interrupted },
            },
            companion: {
              characterId: 'hero-1',
              familiar: { form: 'cat', spirit: 'fey' },
              turn: false,
              steps: [],
            },
          },
        },
      });
    for (const p of [prompt(5, true), prompt(6, false)]) {
      expect(p.turn).toContain('TOTAL REQUIRED: 6 hours');
      expect(p.turn).toContain('No elapsed time is tracked');
      expect(p.turn).toContain('The player confirms Finish Long Rest');
      expect(p.turn).not.toContain('state 4 hours');
    }
    const recall = prompt(5, false, 'Aldric, can I recall my cat?');
    expect(recall.turn).toContain('No incense, no slot');
    expect(recall.turn).toContain('pocket dimension');
    expect(recall.turn).toContain('It does not require a new casting');
    expect(recall.instructions).toContain('on its own turn in combat');
    expect(recall.instructions).toContain('does not support seeing through its eyes');
    expect(recall.turn).toContain('No familiar orders during this rest');
    expect(recall.turn).toContain('I recall my cat.');
    expect(recall.turn).not.toContain('I recall my owl.');
  });

  it('answers a hint as the referee without letting a bystander speak for the party', async () => {
    const t = play();
    await ask(t, 'How big is the house?', 'porter');
    const before = t.metrics.length;
    const id = t.declare(
      'I am stuck. Which lead should I follow, and why?',
      'improvise',
      [],
      'hero-1',
    );
    await t.settle();
    const result = t.diagnostics.find((d) => d.kind === 'narration' && d.adjudicationId === id);
    if (result?.kind !== 'narration') throw new Error('Missing hint');
    expect(t.metrics.slice(before).map((m) => m.stage)).toEqual(['narration']);
    expect(result.context.outcomes).toEqual([]);
    expect(t.narrationFor(id)).toMatch(/Reach the cell.*Oak door/);
    const prompt = narrationPrompt(result.context);
    expect(prompt.instructions).toContain('No NPC dialogue');
    expect(prompt.turn).toContain('Reach the cell');
    expect(prompt.turn).not.toMatch(/recent|speechStyle|CANARY-PRIVATE|CANARY-COT|completeWhen/);
    expect(narrationPrompt({ ...result.context, interactionText: 'It clicked.' }).turn).toContain(
      'It clicked.',
    );
  });

  it('grounds a room answer in visible detail and an open player objective', async () => {
    const t = play();
    t.declare('What is the oak door like?', 'improvise', ['oak-door'], 'hero-1');
    await t.settle();
    const entry = t.diagnostics.find((d) => d.kind === 'narration');
    if (entry?.kind !== 'narration') throw new Error('Missing narration');
    const prompt = narrationPrompt(entry.context);
    expect(prompt.turn).toContain('A heavy oak door.');
    const scene = (JSON.parse(prompt.turn) as { scene: { objects: Array<{ id: string }> } }).scene;
    expect(scene.objects.find((o) => o.id === 'bench')).not.toHaveProperty('state');
    expect(scene.objects.find((o) => o.id === 'oak-door')).toMatchObject({
      kind: 'door',
      state: 'open',
    });
    expect(prompt.turn).toContain('Lamplight spills in from the study.');
    expect(prompt.turn).toContain('Reach the cell.');
    expect(prompt.turn).not.toMatch(/completeWhen|CANARY-BRIEFING|CANARY-COT|CANARY-STUDY-GMNOTES/);
    expect(prompt.instructions).toContain('concrete next opportunity');
    expect(prompt.turn).toContain('No bystander dialogue');
    expect(prompt.turn).not.toContain('The gardener is my sister.');
    expect(deterministicSummary(entry.context)).toContain('A heavy oak door.');
  });

  function startFight(t: Playtest) {
    const characterId = 'hero-1';
    expect(t.player({ type: 'StartEncounter', payload: { characterId } }).outcome).toBe('accepted');
    const rollId = t.state.encounter!.roll!.rollId;
    expect(
      t.player({
        type: 'RollCombat',
        payload: {
          characterId,
          rollId,
          input: { method: 'manual', dice: [{ sides: 20, value: 20 }] },
        },
      }).outcome,
    ).toBe('accepted');
    return characterId;
  }

  it.each(['Did we win? What should I do next?', 'Aldric, did we win? Where should I go next?'])(
    'reports only the completed public fight on a follow-up and never turns a stop into victory for %s',
    async (question) => {
      const t = play(true);
      const characterId = startFight(t);
      const turnId = t.state.encounter!.turn!.turnId;
      expect(
        t.player({
          type: 'CombatAttack',
          payload: { characterId, turnId, targetId: 'brute-2', attackId: 'club' },
        }).outcome,
      ).toBe('accepted');
      expect(
        t.player({
          type: 'RollCombat',
          payload: {
            characterId,
            rollId: t.state.encounter!.roll!.rollId,
            input: { method: 'manual', dice: [{ sides: 20, value: 1 }] },
          },
        }).outcome,
      ).toBe('accepted');
      expect(
        t.player({ type: 'EndEncounter', payload: { encounterId: 'house-fight' } }).outcome,
      ).toBe('accepted');
      const before = t.metrics.length;
      const id = t.declare(question, 'improvise', [], characterId);
      await t.settle();
      const entry = t.diagnostics.find((d) => d.kind === 'narration' && d.adjudicationId === id);
      if (entry?.kind !== 'narration') throw Error('No fight summary');
      expect(t.metrics.slice(before).map((m) => m.stage)).toEqual(['narration']);
      expect(entry.context.lastFight).toEqual({
        name: 'House fight',
        outcome: 'stopped',
        lastAttack: { weapon: 'Club', hit: false },
      });
      const hint = narrationPrompt(entry.context);
      expect(hint.turn).toContain('Stopped means no decision');
      const won = narrationPrompt({
        ...entry.context,
        lastFight: { name: 'House fight', outcome: 'victory' },
      });
      expect(won.turn).toContain('Never infer deaths');
      expect(hint.turn).not.toMatch(/unseen|brute-2|\btargetId\b/);
      expect(deterministicSummary(entry.context)).toContain('without a decision');
      expect(t.state.encounter).toBeNull();
    },
  );

  it('keeps visible door state and combat information when a listener answers a question', async () => {
    const t = play();
    const first = await ask(t, 'How big is this house?', 'porter');
    const prompt = narrationPrompt({
      ...first.narration,
      outcomes: [],
      intent: { ...first.narration.intent, text: 'Is the oak door open?' },
    });
    const { scene } = JSON.parse(prompt.turn) as { scene: { objects: { id: string }[] } };
    expect(scene.objects).toContainEqual(
      expect.objectContaining({ id: 'oak-door', state: 'open' }),
    );
    expect(scene.objects.find((o) => o.id === 'bench')).not.toHaveProperty('state');
    expect(prompt.turn).not.toMatch(
      /CANARY-PRIVATE|CANARY-PORTER-NOTES|CANARY-SCRIBE|Reach the cell/,
    );
    startFight(t);
    const fight = await ask(t, 'Porter, who is fighting on my side?', 'porter');
    expect(fight.narration.scene.combat?.combatants).toHaveLength(2);
    const spoken = narrationPrompt({ ...fight.narration, outcomes: [] });
    expect(JSON.parse(spoken.turn) as unknown).toHaveProperty(
      'scene.combat',
      fight.narration.scene.combat,
    );
    expect(spoken.turn).not.toContain('unseen');
  });

  it('keeps appearances, belongings and current effects for an observation about the people here', async () => {
    const t = play();
    const { narration } = await ask(t, 'How big is this house?', 'porter');
    const prompt = narrationPrompt({
      ...narration,
      intent: { text: 'Describe the people in this room.', type: 'improvise', targetIds: [] },
      outcomes: [],
    });
    const { scene } = JSON.parse(prompt.turn) as {
      scene: { people: typeof narration.scene.creatures };
    };
    const porter = scene.people.find((p) => p.name === 'Porter');
    expect(porter).toMatchObject({ effects: [], attitude: 'friendly' });
    expect(porter?.description).toMatch(/grey coat/);
    expect(porter?.carrying?.join(' ')).toMatch(/ring of iron keys/);
    expect(prompt.turn).not.toMatch(
      /speechStyle|publicRole|CANARY-PRIVATE|CANARY-SCRIBE|CANARY-PORTER-NOTES/,
    );
  });

  it('answers solo and out-of-reach questions without offering an unavailable attack', async () => {
    const t = play();
    startFight(t);
    const before = t.state.encounter;
    const solo = await ask(t, 'Who is fighting on my side?');
    expect(solo.text).toMatch(/no other standing allies/i);
    const far = await ask(t, 'Can I reach the enemy with my attack?');
    expect(far.text).toMatch(/no visible foe is in reach/i);
    expect(far.text).toMatch(/move.*Dash.*End turn/is);
    expect(far.text).not.toMatch(/choose an attack|unseen/i);
    expect(t.state.encounter).toEqual(before);
    expect(t.metrics.map((m) => m.stage)).toEqual(['narration', 'narration']);
    const early = await ask(t, 'Did I hit?');
    expect(early.text).toMatch(/no attack result/i);
    expect(early.narration.scene.combat?.yourAttack).toBeUndefined();
    expect(t.state.encounter).toEqual(before);
    const { scene } = far.narration;
    const combat = scene.combat!;
    const ally = {
      ...combat.combatants.find((c) => c.side === 'party')!,
      name: 'Escort',
      isActor: false,
    };
    const assisted = [...combat.combatants, ally];
    const answer = (actorTurn: boolean) =>
      deterministicSummary({
        ...far.narration,
        scene: {
          ...scene,
          combat: {
            ...combat,
            combatants: assisted,
            turn: { ...combat.turn!, name: actorTurn ? 'hero' : 'Escort', actorTurn },
          },
        },
      });
    expect(answer(true)).toMatch(/On your side.*Escort/);
    expect(answer(false)).toMatch(/Escort.*turn/);
    expect(answer(false)).not.toMatch(
      /choose an attack|no visible foe|Dash|no other standing allies/i,
    );
  });

  it('answers about allies and tracks the actual target among identical visible foes', async () => {
    const t = play(true);
    const characterId = startFight(t);
    const before = t.state.encounter;
    const first = await ask(
      t,
      'Whose turn is it? What are my options and who is fighting on my side?',
    );
    expect(t.state.encounter).toEqual(before);
    expect(t.metrics.map((m) => m.stage)).toEqual(['narration']);
    const scene = first.narration.scene.combat!;
    expect(scene.combatants.filter((c) => c.side === 'foes')).toHaveLength(2);
    scene.combatants.forEach((c, index) => {
      if (c.side === 'foes') expect(c.name.endsWith(' · ' + (index + 1))).toBe(true);
      else expect(c.name).not.toContain(' · ');
    });
    expect(scene.combatants.filter((c) => c.inReachOf?.includes('Club'))).toHaveLength(1);
    expect(first.text).toMatch(/Club.*reach/i);
    expect(first.text).toMatch(/choose an attack/i);
    const offered = JSON.parse(narrationPrompt(first.narration).turn) as {
      combat: { combatants: unknown[]; inReachOfYourWeapons: unknown[] };
    };
    expect(offered.combat.inReachOfYourWeapons).toEqual([
      {
        yourWeapon: 'Club',
        youCanTarget: [scene.combatants.find((c) => c.inReachOf?.includes('Club'))!.name],
      },
    ]);
    expect(offered.combat.combatants.every((c) => !Object.hasOwn(c as object, 'inReachOf'))).toBe(
      true,
    );
    expect(
      t.player({
        type: 'CombatAttack',
        payload: {
          characterId,
          attackId: 'club',
          targetId: 'brute-2',
          turnId: before!.turn!.turnId,
        },
      }).outcome,
    ).toBe('accepted');
    expect(
      t.player({
        type: 'RollCombat',
        payload: {
          characterId,
          rollId: t.state.encounter!.roll!.rollId,
          input: { method: 'manual', dice: [{ sides: 20, value: 20 }] },
        },
      }).outcome,
    ).toBe('accepted');
    const after = t.state.encounter;
    const answer = await ask(t, 'Did my attack take it down? Can I attack again this turn?');
    expect(t.state.encounter).toEqual(after);
    expect(answer.narration.scene.combat?.yourAttack).toMatchObject({
      target: scene.combatants.find((c) => c.inReachOf?.includes('Club'))!.name,
      weapon: 'Club',
      hit: true,
      helpStillActive: false,
      down: true,
    });
    expect(answer.text).toMatch(/took .* down.*used your action/is);
    const short = await ask(t, 'Did I hit? Can I hit it again?');
    expect(short.text).toContain(
      'Damage: ' + answer.narration.scene.combat!.yourAttack!.damage + '.',
    );
    expect(short.text).toMatch(/took .* down.*used your action/is);
    expect(t.state.encounter).toEqual(after);
    expect(narrationPrompt(answer.narration).turn).toContain('"down":true');
    expect(JSON.stringify(answer.narration.scene.combat)).not.toMatch(
      /unseen|brute-[12]|hitPoints|armorClass|targetId|attackId/,
    );
    expect(answer.narration.scene.combat?.combatants.some((c) => c.inReachOf)).toBe(false);
  });

  it('projects allied Help on just the distracted foe and excludes the helper’s own attacks', () => {
    const t = play();
    const actorId = startFight(t);
    const id = t.declare('Do I have Advantage on my next attack?', 'talk', [], actorId);
    const encounter = t.state.encounter!;
    const targetId = encounter.combatants.find((c) => c.side === 'foes')!.creatureId;
    const scene = (helper: string) =>
      adjudicationContext(
        t.session.world,
        {
          ...t.state,
          encounter: {
            ...encounter,
            combatants: [
              ...encounter.combatants,
              { creatureId: 'porter', side: 'party', initiative: 1, fled: false },
            ],
            effects: [{ kind: 'help', creatureId: helper, targetId, round: encounter.round }],
          },
        },
        t.state.adjudications[id]!,
        1,
        'C',
      ).context.scene.combat!;
    const assisted = scene('porter').combatants.filter((c) => 'alliedHelp' in c);
    expect(assisted).toHaveLength(1);
    expect(assisted[0]).toMatchObject({ side: 'foes', conditions: ['help'] });
    expect(JSON.stringify(assisted)).toContain('Advantage from Help');
    expect(scene(actorId).combatants.some((c) => 'alliedHelp' in c)).toBe(false);
  });

  it('answers saving throw follow-ups from visible public results for this caster and fight only', async () => {
    const t = play(true);
    const actor = startFight(t);
    const before = structuredClone(t.state.encounter);
    const initial = await ask(t, 'Aldric, did my target save?');
    expect(JSON.parse(narrationPrompt(initial.narration).turn) as unknown).toHaveProperty(
      'saves',
      [],
    );
    const entry = (label: string, saveSource = actor, creatureId = 'brute-2') => ({
      seq: t.state.lastSeq,
      holder: { kind: 'party' as const },
      item: { kind: 'combat-action' as const, creatureId, saveSource, label },
    });
    t.state.transcript.unshift(entry('OLD'));
    t.state.transcript.push(
      entry('Constitution save 10 vs DC 13 · blinded'),
      entry('OTHER', 'another'),
      entry('HIDDEN', actor, 'unseen'),
      { ...entry('PRIVATE'), holder: { kind: 'character', characterId: actor } },
      entry('end of turn · constitution save 15 vs DC 13 · ends blinded'),
    );
    const start = t.metrics.length;
    const follow = await ask(t, 'Aldric, did it save at the end of its turn? What was the DC?');
    const prompt = narrationPrompt(follow.narration);
    const { saves } = JSON.parse(prompt.turn) as {
      saves: { rolledBy: string; result: string; outcome: string }[];
    };
    expect(saves.map((s) => s.outcome)).toEqual(['failed', 'succeeded']);
    const extra = narrationPrompt({
      ...follow.narration,
      scene: {
        ...follow.narration.scene,
        combat: {
          ...follow.narration.scene.combat!,
          recentSaves: [
            'Wisdom save 13 vs DC 13 · resists paralyzed',
            'end of turn · constitution save 9 vs DC 13 · still deafened',
            'No result · blinded',
          ].map((result) => ({ rolledBy: 'Target', result })),
        },
      },
    });
    const extraSaves = (JSON.parse(extra.turn) as { saves: { outcome?: string }[] }).saves;
    expect(extraSaves.map((s) => s.outcome)).toEqual(['succeeded', 'failed', undefined]);
    expect(saves.map((s) => s.result)).toEqual([
      'Constitution save 10 vs DC 13 · blinded',
      'end of turn · constitution save 15 vs DC 13 · ends blinded',
    ]);
    expect(saves[0]?.rolledBy).toBeTruthy();
    expect(JSON.parse(prompt.turn) as unknown).toHaveProperty('latestTarget', saves[1]?.rolledBy);
    expect(saves[1]?.rolledBy).toBe(saves[0]?.rolledBy);
    expect(prompt.turn).not.toMatch(/HIDDEN|PRIVATE|OTHER|OLD|brute-2/);
    expect(t.state.encounter).toEqual(before);
    expect(t.metrics.slice(start).map((m) => m.stage)).toEqual(['narration']);
  });

  it('distinguishes confirmed Long Rest recovery from full starting dice and later spending', async () => {
    const question =
      'What does the remaining Exhaustion do to my rolls? Did I get all of my Hit Dice back?';
    const { narration } = await ask(play(), 'How many Hit Dice are left?');
    const { casting } = narration.scene;
    if (!casting) throw Error('Expected a rules question');
    const read = (rested: boolean, left: number, pending = false, text = question) => {
      const prompt = narrationPrompt({
        ...narration,
        intent: { ...narration.intent, text },
        scene: {
          ...narration.scene,
          casting: {
            ...casting,
            camp: {
              characterId: 'hero-1',
              hours: 4,
              rested,
              ...(pending ? { pending: { restId: 23, hours: 5 } } : {}),
              recovery: {
                dice: [
                  { die: 6, count: 2, left: 2 },
                  { die: 8, count: 1, left },
                ],
                constitution: 2,
                missing: 0,
                exhaustion: 1,
              },
            },
          },
        },
      });
      return {
        ...(JSON.parse(prompt.turn) as Record<string, unknown>),
        instructions: prompt.instructions,
      };
    };
    const restored = read(true, 1);
    expect(restored.instructions).toContain('All are available now');
    expect(restored).toMatchObject({
      exhaustion: 1,
      d20Penalty: 2,
      speedLostInFeet: 5,
      canSpendNow: false,
      diceRecovery: { allAvailable: true, longRest: 'completed' },
    });
    expect(read(false, 1)).toHaveProperty('diceRecovery.longRest', 'unconfirmed');
    expect(read(false, 1).instructions).toContain('No Hit Dice are missing');
    expect(read(false, 0).instructions).not.toContain('No Hit Dice are missing');
    expect(read(false, 1).instructions).not.toContain('completed Long Rest restored');
    const spendAgain = read(true, 0, false, 'Did I get all my Hit Dice back? Can I spend one now?');
    expect(spendAgain.instructions).toContain('Since then you spent 1');
    expect(spendAgain.instructions).not.toContain('All are available now');
    expect(spendAgain.instructions).toContain('canSpendNow');
    expect(read(true, 0, true).instructions).toContain('still underway');
    expect(read(true, 0)).toHaveProperty('diceRecovery', {
      allAvailable: false,
      spentNow: 1,
      longRest: 'completed',
    });
    expect(read(true, 0, true)).toHaveProperty('diceRecovery', {
      allAvailable: false,
      spentNow: 1,
      longRest: 'pending',
    });
    expect(read(false, 1, true)).toHaveProperty('diceRecovery', {
      allAvailable: true,
      spentNow: 0,
      longRest: 'pending',
    });
    expect(read(true, 1, false, 'Were all my Hit Dice restored?')).toHaveProperty(
      'diceRecovery.allAvailable',
      true,
    );
    expect(read(true, 1, false, 'How much does one Hit Die heal?')).not.toHaveProperty(
      'diceRecovery',
    );
  });

  it('separates the unfinished hour from the later choice to spend a die', async () => {
    const { narration } = await ask(play(), 'How many Hit Dice are left? Can I spend one now?');
    const { casting } = narration.scene;
    if (!casting) throw Error('Expected an out-of-combat rules question');
    const offer = (
      short: 'resting' | 'spending' | undefined,
      missing: number,
      left: number,
      pending = false,
    ) => {
      const recovery = {
        short,
        missing,
        dice: [{ die: 6, count: 3, left }],
        constitution: 2,
        exhaustion: 3,
      };
      const prompt = narrationPrompt({
        ...narration,
        scene: {
          ...narration.scene,
          casting: {
            ...casting,
            camp: {
              characterId: 'hero-1',
              hours: 4,
              rested: false,
              recovery,
              ...(pending ? { pending: { restId: 7, hours: 5 } } : {}),
            },
          },
        },
      });
      return JSON.parse(prompt.turn) as unknown;
    };
    expect(offer('resting', 7, 3)).toMatchObject({ canSpendNow: false });
    expect(offer('resting', 7, 3)).toHaveProperty(
      'currentSpendingDecision',
      expect.stringContaining('Finish Short Rest'),
    );
    expect(offer('spending', 1, 2)).toMatchObject({ canSpendNow: true, missingHP: 1 });
    expect(offer('spending', 0, 1)).toMatchObject({ canSpendNow: false, missingHP: 0 });
    expect(offer('spending', 1, 0)).toMatchObject({ canSpendNow: false });
    expect(offer(undefined, 7, 3, true)).toMatchObject({ canSpendNow: false });
    expect(offer('spending', 7, 3, true)).toMatchObject({ canSpendNow: true });
    expect(offer('spending', 0, 3, true)).toMatchObject({ canSpendNow: false });
    expect(offer('spending', 7, 0, true)).toMatchObject({ canSpendNow: false });
  });

  it('uses only the asking hero’s remaining Hit Dice during combat without offering rest', async () => {
    const t = play();
    const id = startFight(t);
    const before = structuredClone(t.state.encounter);
    const { narration } = await ask(
      t,
      'Aldric, how many Hit Dice do I have left? Can I spend one now?',
    );
    const state = t.state;
    const world = t.session.world;
    const all = realContent();
    const content = { ...all, creatures: new Map([...all.creatures, ...world.content.creatures]) };
    const record = state.adjudications[narration.adjudicationId]!;
    const project = (used: number[], text = record.text, targetIds: string[] = [], missing = 6) => {
      const actor = {
        ...state.creatures[id]!,
        templateId: 'demo-wizard-3',
        hitDiceUsed: used,
        expended: { spellSlots: {}, uses: {}, hitPointsLost: missing },
      };
      return adjudicationContext(
        { ...world, content },
        {
          ...state,
          creatures: { ...state.creatures, [id]: actor },
        },
        { ...record, text, targetIds },
        1,
        'C',
      ).context.scene.combat!;
    };
    const prompt = (used: number[], text = record.text, missing = 6) =>
      narrationPrompt({
        ...narration,
        intent: { ...narration.intent, text },
        scene: { ...narration.scene, combat: project(used, text, [], missing) },
      });
    const facts = JSON.parse(prompt([6]).turn) as unknown;
    expect(facts).toMatchObject({
      inCombat: true,
      hitDice: [{ die: 6, left: 2 }],
      canSpendNow: false,
      missingHP: 6,
      constitutionModifier: 2,
    });
    expect(facts).toHaveProperty('currentSpendingDecision', expect.stringContaining('combat'));
    expect(facts).not.toHaveProperty('healingFromOneDie');
    for (const text of [
      'How much could one of my Hit Dice heal after a Short Rest? Does my Exhaustion lower that?',
      'Can I spend a Hit Die now, and how much HP would it give me later?',
    ]) {
      const amount = prompt([6], text);
      expect(JSON.parse(amount.turn) as unknown).toMatchObject({
        canSpendNow: false,
        healingFromOneDie: [{ die: 6, minimumHP: 3, maximumHP: 6 }],
      });
      expect(amount.instructions).not.toContain('Short Rest never restores spent dice');
      expect(JSON.parse(prompt([6], text, 1).turn) as unknown).toHaveProperty('healingFromOneDie', [
        { die: 6, exactHP: 1 },
      ]);
      expect(prompt([6], text, 1).turn).not.toContain('constitutionModifier');
      expect(prompt([6], text, 1).instructions).not.toContain('plus Constitution');
      expect(
        JSON.parse(
          prompt([6], text + ' How does Constitution affect my Hit Dice?', 1).turn,
        ) as unknown,
      ).toHaveProperty('constitutionModifier', 2);
      expect(JSON.parse(prompt([6], text, 0).turn) as unknown).not.toHaveProperty(
        'healingFromOneDie',
      );
      expect(JSON.parse(prompt([6, 6, 6], text).turn) as unknown).not.toHaveProperty(
        'healingFromOneDie',
      );
    }
    expect(prompt([6]).turn).not.toMatch(/preparation|brute|spellSlots|demo-wizard/);
    expect(JSON.parse(prompt([6, 6, 6]).turn) as unknown).toHaveProperty('hitDice.0.left', 0);
    for (const line of [
      'How do I get back my Hit Dice?',
      'Do I regain all my Hit Dice on a Short Rest?',
      'How can I get my Hit Point Dice back?',
    ]) {
      const refill = prompt([6, 6, 6], line);
      expect(refill.instructions).toContain('Short Rest never restores spent dice');
      expect(refill.instructions).not.toMatch(/uninterrupted hour|Prayer of Healing/);
    }
    expect(prompt([6], 'How much can I heal with my Hit Dice?').instructions).toContain(
      'Constitution',
    );
    expect(project([6], 'How does Exhaustion affect damage?')).not.toHaveProperty('recovery');
    expect(project([6], 'How many Hit Dice are left?', ['porter'])).not.toHaveProperty('recovery');
    expect(t.state.encounter).toEqual(before);
  });

  it('explains a spent Touch Reaction only for the controlled familiar until its own turn', async () => {
    const t = play();
    const owner = startFight(t);
    const { narration } = await ask(t, 'Aldric, can my owl deliver a second Touch spell now?');
    const record = t.state.adjudications[narration.adjudicationId]!;
    const spirit = 'brute-1';
    const state = t.state;
    const familiar = { form: 'owl', spirit: 'fey' } as const;
    const project = (spentBy: string) => {
      const { context } = adjudicationContext(
        t.session.world,
        {
          ...state,
          creatures: {
            ...state.creatures,
            [owner]: { ...state.creatures[owner]!, familiar },
            [spirit]: {
              ...state.creatures[spirit]!,
              templateId: 'spirit-form-owl',
              name: 'fey owl',
              faction: 'party',
              familiarOf: owner,
            },
          },
          encounter: {
            ...state.encounter!,
            effects: [
              {
                kind: 'reaction',
                creatureId: spentBy,
                targetId: spentBy,
                round: state.encounter!.round,
              },
            ],
          },
        },
        record,
        1,
        'C',
      );
      return context.scene.combat!;
    };
    const used = project(spirit);
    expect(used.yourFamiliar).toMatchObject({ reactionSpent: true, reactionReady: false });
    const show = (combat: typeof used) =>
      narrationPrompt({ ...narration, scene: { ...narration.scene, combat } });
    expect(show(used).turn).toContain('already spent its Reaction');
    expect(show(used).turn).toContain('start of its own next turn');
    const other = project(owner);
    expect(other.yourFamiliar?.reactionSpent).toBeUndefined();
    expect(show(other).turn).not.toContain('already spent');
    const far = show({
      ...other,
      yourFamiliar: { ...other.yourFamiliar!, withinTelepathy: false, reactionReady: false },
    });
    expect(far.turn).toContain('outside 100 feet');
    expect(far.turn).not.toContain('already spent');
    const ownTurn = show({
      ...other,
      yourFamiliar: { ...other.yourFamiliar!, reactionReady: true, takingTurnNow: true },
    });
    expect(ownTurn.turn).toContain('has its Reaction back');
    expect(ownTurn.instructions).toContain('has already returned');
    expect(JSON.parse(ownTurn.turn) as unknown).toMatchObject({
      familiar: { familiarTurnNow: true, reaction: 'ready' },
    });
    expect(JSON.parse(show(used).turn) as unknown).toMatchObject({
      familiar: { reaction: 'spent' },
    });
    expect(far.turn).not.toContain('"reaction":"spent"');
    expect(ownTurn.turn).toContain('cannot cast for you');
    expect(show(used).turn).not.toContain('brute-1');
    expect(show(used).instructions).toContain('Only when asked what to type');
  });

  it('describes the current link without quoting controls or treating earshot as speech', async () => {
    const t = play();
    startFight(t);
    const { narration } = await ask(t, 'Can I still see through my bat and when does that stop?');
    const prompt = (active: boolean, available: boolean, canSee = true, canHear = true) =>
      narrationPrompt({
        ...narration,
        scene: {
          ...narration.scene,
          combat: {
            ...narration.scene.combat!,
            yourFamiliar: {
              name: 'bat',
              form: 'bat',
              takingTurnNow: false,
              disengaged: false,
              openDirections: [],
              movementFeet: 30,
              helpTargets: [],
              withinTelepathy: true,
              reactionReady: false,
              reactionSpent: true,
              senses: {
                special: 'Blindsight 60 ft',
                active,
                available,
                canSee,
                canHear,
                visible: ['Porter · 5 ft'],
                earshot: ['Merchant'],
                region: 'Hall',
              },
            },
          },
        },
      });
    const active = prompt(true, false);
    expect(active.instructions).toContain('already sharing');
    expect(active.instructions).toContain('already spent the Bonus Action');
    expect(active.instructions).toContain('special senses use their own ranges');
    expect(active.instructions).not.toContain('spend your Bonus Action');
    expect(active.instructions).toContain('start of your next turn');
    expect(active.turn).toContain('Blindsight 60 ft');
    expect(active.turn).toContain('Porter · 5 ft');
    expect(active.turn).toContain('Merchant');
    expect(active.turn).not.toMatch(
      /"(available|active|canSee|canHear|reaction|familiarTurnNow)":/,
    );
    expect(prompt(true, false, false).turn).not.toContain('Porter');
    expect(prompt(true, false, true, false).turn).not.toContain('Merchant');
    const waiting = prompt(false, true);
    expect(waiting.instructions).toContain('available now');
    expect(waiting.turn).not.toMatch(/Hall|Merchant|Porter/);
    const blocked = prompt(false, false);
    expect(blocked.instructions).toContain('cannot start now');
    expect(blocked.turn).not.toMatch(/Hall|Merchant|Porter/);
  });

  it('offers familiar Help only for legal targets while its action remains available', async () => {
    const t = play();
    startFight(t);
    const request = (await ask(t, 'Can my owl use Help?')).narration;
    const combat = request.scene.combat!;
    const options = (
      actionUsed: boolean,
      helpTargets: string[],
      form: 'bat' | 'owl' = 'owl',
      disengaged = false,
    ) =>
      narrationPrompt({
        ...request,
        intent: {
          ...request.intent,
          text:
            form === 'owl'
              ? request.intent.text
              : 'Aldric, can my bat fly away without risking an Opportunity Attack?',
        },
        scene: {
          ...request.scene,
          combat: {
            ...combat,
            turn: { ...combat.turn!, actorTurn: false, actionUsed },
            yourFamiliar: {
              name: form,
              form,
              disengaged,
              movementFeet: 55,
              openDirections: ['east'],
              takingTurnNow: true,
              withinTelepathy: true,
              senses: undefined,
              reactionReady: true,
              helpTargets,
            },
          },
        },
      }).turn;
    expect(options(true, [])).toContain('This owl can fly away');
    expect(options(false, [], 'bat')).toContain('Disengage before moving');
    expect(options(true, [], 'bat')).toContain('Disengage is unavailable');
    expect(options(true, [], 'bat', true)).toContain('Already Disengaged');
    expect(options(true, [], 'bat', true)).not.toContain('This owl');
    expect(options(false, ['Enemy · 2'])).toContain('Help · Enemy (initiative slot 2)');
    expect(options(false, ['Enemy · 2'])).toContain('already within 5 feet');
    expect(options(false, [])).toContain('No legal Help target');
    expect(options(false, [], 'bat')).toContain(
      'Can move 5 feet now in any of these directions: east',
    );
    expect(options(true, [], 'bat')).toContain(
      'Can move 5 feet now in any of these directions: east',
    );
    expect(options(true, ['Enemy · 2'])).toContain('No action available');
    expect(options(true, ['Enemy · 2'])).not.toContain('Help · Enemy');
    expect(options(false, [])).not.toContain('Help ·');
  });
  it('pairs only eligible weapons with their projected Steady Aim targets', async () => {
    const t = play();
    startFight(t);
    const { narration } = await ask(t, 'Can I use Steady Aim to get Sneak Attack?');
    const combat = narration.scene.combat!;
    const setup = (targets: string[], canSteadyAim = true, actorTurn = true) =>
      JSON.parse(
        narrationPrompt({
          ...narration,
          scene: {
            ...narration.scene,
            combat: {
              ...combat,
              turn: { ...combat.turn!, actorTurn, canSteadyAim },
              attacks: [
                { name: 'Dagger', type: 'melee', 'Sneak Attack after Steady Aim': targets },
                {
                  name: 'Shortsword',
                  type: 'melee',
                  'Sneak Attack after Steady Aim': targets.slice(0, 1),
                },
                { name: 'Shortbow', type: 'ranged' },
              ],
            },
          },
        }).turn,
      ) as { steadyAimRuling?: { result: string; cost: string } };
    const targets = ['Wolf · 2', 'Wolf · 4'];
    const ruling = setup(targets).steadyAimRuling!;
    expect(ruling.result).toContain(
      'Dagger against Wolf · 2 or Dagger against Wolf · 4 or Shortsword against Wolf · 2',
    );
    expect(ruling.result).not.toMatch(/Shortbow|Shortsword against Wolf · 4/);
    expect(ruling.cost).toContain('Bonus Action');
    expect(setup([]).steadyAimRuling?.result).toContain('no weapon and target');
    expect(setup(targets, false).steadyAimRuling).toBeUndefined();
    expect(setup(targets, true, false).steadyAimRuling).toBeUndefined();
    const aimed = narrationPrompt({
      ...narration,
      scene: {
        ...narration.scene,
        combat: {
          ...combat,
          turn: {
            ...combat.turn!,
            actorTurn: true,
            canSteadyAim: false,
            steadyAim: 'Already used and ACTIVE.',
            'Sneak Attack now': ['Dagger vs Wolf · 2 adds 2d6 on hit'],
          },
        },
      },
    });
    expect(JSON.parse(aimed.turn) as unknown).toMatchObject({
      aimedAttack: { sneak: ['Dagger vs Wolf · 2 adds 2d6 on hit'] },
    });
    expect(aimed.turn).not.toMatch(/steadyAimRuling|Already used and ACTIVE|inReachOf/);
    expect(aimed.instructions).toContain('name all legal bow targets');
    expect(aimed.turn).toContain('No movement or Dash');
    expect(aimed.turn).toContain('legalAttacks');
  });

  it('keeps distant shots legal and explains close interference before and after aiming', async () => {
    const t = play();
    startFight(t);
    const { narration } = await ask(t, 'Can I shoot the farther foe with Steady Aim?');
    const combat = narration.scene.combat!;
    const enemy = combat.combatants.find((c) => c.side === 'foes')!;
    const shot = (aimed: boolean, near: boolean, reachable = true) => {
      const data = narrationPrompt({
        ...narration,
        scene: {
          ...narration.scene,
          combat: {
            ...combat,
            combatants: [
              {
                ...enemy,
                name: 'Wolf',
                distanceFeet: 5,
                imposesRangedDisadvantage: near,
                inReachOf: [],
              },
              {
                ...enemy,
                name: 'Archer',
                distanceFeet: 30,
                inReachOf: reachable ? ['Shortbow'] : [],
              },
            ],
            turn: {
              ...combat.turn!,
              canSteadyAim: !aimed,
              ...(aimed ? { steadyAim: 'ACTIVE' } : {}),
            },
            attacks: [{ name: 'Shortbow', type: 'ranged' }],
          },
        },
      });
      const result = JSON.parse(data.turn) as {
        steadyAimRuling?: { rangedRoll?: string };
        aimedAttack?: { rangedRoll?: string };
      };
      return (aimed ? result.aimedAttack : result.steadyAimRuling)!.rangedRoll;
    };
    for (const aimed of [false, true]) {
      expect(shot(aimed, true)).toMatch(
        /legal with a bow.*Wolf.*Disadvantage.*another target.*cancels.*one d20/,
      );
      expect(shot(aimed, false)).toMatch(/TWO d20s and keep the higher.*Disadvantage/);
      expect(shot(aimed, false)).not.toContain('Wolf');
      expect(shot(aimed, true, false)).toBeUndefined();
    }
  });

  it('answers before and after Dash from the projected fight, without rolling or spending the turn', async () => {
    const t = play();
    const characterId = startFight(t);
    const before = t.state.encounter!;
    const first = await ask(t, 'Whose turn is it and what can I do?');
    expect(t.state.encounter).toEqual(before);
    expect(first.context.scene.combat).toEqual(first.narration.scene.combat);
    const combat = first.narration.scene.combat!;
    expect(combat.turn).toMatchObject({ actorTurn: true, actionUsed: false, movementLeftFeet: 30 });
    expect(combat.attacks).toEqual([{ name: 'Club', type: 'melee', reachFeet: 5 }]);
    expect(combat.combatants).toHaveLength(2);
    expect(JSON.stringify(combat)).not.toMatch(
      /unseen|armorClass|hitPoints|attackId|attackBonus|turnId/,
    );
    expect(first.text).toContain('Dash');
    expect(
      t.player({ type: 'CombatDash', payload: { characterId, turnId: before.turn!.turnId } })
        .outcome,
    ).toBe('accepted');
    const dashed = t.state.encounter;
    const next = await ask(t, 'Can I still attack?');
    expect(t.state.encounter).toEqual(dashed);
    expect(next.narration.scene.combat).toMatchObject({
      attacks: [],
      turn: { actionUsed: true, movementLeftFeet: 60 },
    });
    expect(next.narration.scene.combat?.yourAttack).toBeUndefined();
    const prompt = narrationPrompt(next.narration);
    expect(prompt.instructions).toContain(
      'only offer listed bonus attacks, bonus spells or Cunning Action',
    );
    expect(prompt.instructions).toContain('cannot spend another spell slot THIS TURN');
    expect(prompt.instructions).toContain('lead with the answer from canCastNow');
    expect(prompt.turn).toContain('"actionUsed":true');
    expect(prompt.turn).not.toMatch(/Porter|Whose turn|recent|openObjectives/);
    expect(next.text).toMatch(/60 feet.*used your action/);
    expect(next.text).not.toMatch(/no visible foe|choose an attack/i);
    expect(deterministicSummary(next.narration)).toBe(next.text);
    const check = (line: string) =>
      groundingProblem(
        t.session.world,
        t.state,
        t.state.adjudications[next.context.adjudicationId]!,
        line,
      );
    const aimed = {
      ...t.state,
      encounter: {
        ...dashed!,
        turn: { ...dashed!.turn!, movementLeftFeet: 0, aimed: true, bonusUsed: true },
      },
    };
    const movement = (line: string) =>
      groundingProblem(
        t.session.world,
        aimed,
        t.state.adjudications[next.context.adjudicationId]!,
        line,
      );
    expect(movement('You can still move or end your turn.')).toMatch(/zero feet/);
    expect(movement('You cannot move. You can move next turn.')).toBeUndefined();
    expect(check('Your action is still unspent.')).toMatch(/already spent/);
    expect(check('You can still attack.')).toMatch(/already spent/);
    expect(check('You cannot attack again.')).toBeUndefined();
    expect(check('You missed because yourAttack shows hit: false.')).toMatch(/internal wording/);
    expect(check('Your attack missed.')).toBeUndefined();
    expect(t.metrics.map((m) => m.stage)).toEqual(['narration', 'narration']);
    const rules = await ask(t, 'Can I split my movement around an attack?');
    const reference = rules.narration.scene.combat?.reference;
    expect(reference).toHaveLength(1);
    expect(reference?.[0]?.source).toBe('srd-5.2.1');
    expect(reference?.[0]?.rule).toMatch(/split movement.*Speed/);
    const beforeRules = t.metrics.length;
    const dodge = await ask(t, 'Can I Dodge?');
    expect(dodge.text).toMatch(/attackers you see.*zero Speed/);
    expect(dodge.text).toMatch(/Disadvantage.*Dodge is available/);
    expect(dodge.context.scene.combat?.reference).toEqual(dodge.narration.scene.combat?.reference);
    const speech = await ask(t, 'Does talking cost an action?');
    expect(speech.text).toMatch(/persuasion costs an action.*permits dialogue/);
    const help = await ask(t, 'Can I Help?');
    expect(help.text).toMatch(
      /within 5 feet.*Advantage until the helper.s next turn starts.*Combat Help needs an ally/,
    );
    expect(help.narration.scene.combat?.turn).toMatchObject({
      helpAction:
        'Your action is spent. You cannot GIVE Help now. This says nothing about receiving Help. Never infer another character’s actions.',
    });
    const ready = await ask(t, 'Can I Ready?');
    const how = await ask(t, 'How does the Help action work?');
    expect(how.text).toMatch(/within 5 feet.*Advantage.*Help needs an ally/);
    expect(ready.text).toMatch(/trigger.*Reaction.*Ready can trigger/);
    const hypothetical = await ask(t, 'Can I Dodge if I attack?');
    expect(hypothetical.text).toContain('Dodge is available');
    expect(t.metrics).toHaveLength(beforeRules);
    expect(t.state.encounter).toEqual(dashed);
    expect(t.errors).toEqual([]);
  });

  it('supports dictated spell declarations in referee prompts and rejects click-only instructions', async () => {
    const t = play();
    startFight(t);
    const question = await ask(t, 'Aldric, what exact words can I say to cast a spell?');
    const prompt = narrationPrompt(question.narration);
    expect(prompt.instructions).toContain('type or use Dictate');
    expect(prompt.instructions).toContain('exact declaration');
    const check = (line: string) =>
      groundingProblem(
        t.session.world,
        t.state,
        t.state.adjudications[question.context.adjudicationId]!,
        line,
      );
    expect(check("You can't cast Magic Missile by speaking words to me.")).toMatch(
      /requires clicking/,
    );
    expect(check('You have to click the spell.')).toMatch(/requires clicking/);
    expect(check('Type or dictate the spell and target.')).toBeUndefined();
  });

  it('keeps SRD alternatives and movement risks separate from available controls', async () => {
    const t = play();
    startFight(t);
    const before = t.state.encounter;
    const count = t.metrics.length;
    for (const [text, rules] of [
      [
        'Can I shove a foe away instead of stabbing?',
        /one size larger.*Strength or Dexterity.*push.*5 feet.*Prone.*Choose Shove or Trip/,
      ],
      ['Can I grapple it?', /DC 8.*free hand.*Speed is 0.*Choose Grapple/],
      [
        'Can I knock it out without killing it?',
        /melee attack.*1 HP and Unconscious.*Choose Knock out/,
      ],
      ['Can I end this fight by surrendering?', /both sides agree.*no surrender action/],
      [
        'If I back away now, can it hit me as I leave?',
        /Reaction.*before it leaves.*Disengage prevents automatic Opportunity Attacks/,
      ],
    ] as const) {
      const result = await ask(t, text);
      expect(result.narration.scene.combat?.reference?.[0]?.source).toBe('srd-5.2.1');
      expect(result.text).toMatch(rules);
      expect(rulingPrompt('adjudication', result.context).turn).toContain('Attack, Dash, Dodge');
    }
    expect(t.metrics).toHaveLength(count);
    expect(t.state.encounter).toEqual(before);
  });

  it('keeps Help and Ready out of a prior conversation without spending the action', async () => {
    const t = play();
    await ask(t, 'How big is this house?', 'porter');
    startFight(t);
    const before = t.state.encounter;
    const count = t.metrics.length;
    const help = await ask(t, 'Can I Help?');
    expect(help.text).toMatch(/Advantage.*Help needs an ally/);
    expect(help.narration.scene.combat?.turn).toMatchObject({
      helpAction: 'No ally can attack. Help is unavailable.',
    });
    expect((await ask(t, 'Can I Ready?')).text).toMatch(/trigger.*Ready can trigger/);
    expect(t.metrics).toHaveLength(count);
    expect(t.state.encounter).toEqual(before);
  });

  it.each([
    { text: 'Can I Dodge? Then I attack the enemy.', targets: [] },
    { text: 'Can I Ready, Porter?', targets: ['porter'] },
    { text: 'Is the porter ready?', targets: [] },
    { text: 'Does the porter need help?', targets: [] },
    { text: 'Can I help him?', targets: [] },
  ])(
    'keeps the complete request and listeners for normal adjudication of "$text"',
    async ({ text, targets }) => {
      const t = play();
      startFight(t);
      const before = t.state.encounter;
      const start = t.metrics.length;
      const id = t.declare(text, 'talk', targets, 'hero-1');
      const record = t.state.adjudications[id]!;
      const { context } = adjudicationContext(t.session.world, t.state, record, 1, 'C');
      await t.settle();
      expect(t.metrics[start]?.stage).toBe('adjudication');
      expect(context.intent.text).toBe(text);
      expect(context.intent.targetIds).toEqual(targets);
      expect(context.scene.combat?.reference).toBeUndefined();
      expect(t.state.encounter).toEqual(before);
      expect(t.errors).toEqual([]);
    },
  );
});
