import { loadContent, type ContentBundle } from '@btb/content';
import { interactionAdventureData, interactionRawContent } from '@btb/content/testing';
import { describe, expect, it } from 'vitest';
import {
  introductionContext,
  mockCombatLine,
  mockGreeting,
  mockIntroduction,
  MockGmProvider,
  Playtest,
  type CombatBeat,
} from '../src';
import { personaOf } from '../src/context';
import { groundingProblem } from '../src/grounding';
import { GM_IDS, realContent } from './content';

/**
 * The mock GM carrying the first playable slice (issue #95, part S5): taking a job an NPC offers
 * in plain words, a greeting that draws out what the NPC cares about, questions about the
 * surroundings answered from what the party can see, the portal introduction, and combat lines.
 * Neutral fixture: the interaction cave, with an errand the guard offers.
 */
function cave(overrides: Record<string, unknown> = {}): ContentBundle {
  const base = interactionAdventureData();
  const raw = interactionRawContent({
    state: [
      ...(base['state'] as unknown[]),
      {
        id: 'errand',
        label: "The guard's errand",
        values: ['open', 'accepted'],
        initial: 'open',
        visibility: 'party',
        setBy: 'gm',
        transitions: [['open', 'accepted']],
      },
    ],
    interactions: [
      ...(base['interactions'] as unknown[]),
      {
        id: 'take-errand',
        on: { npc: 'guard' },
        label: "Take the guard's errand",
        words: ['accept', 'agree', 'take'],
        requires: { not: { 'state-is': ['errand', 'accepted'] } },
        purpose: 'converse',
        resolution: 'no-roll',
        success: [{ category: 'set-state', id: 'errand', value: 'accepted' }],
        text: { success: 'The guard nods and points you at the den.' },
        provenance: 'homebrew',
      },
    ],
    ...overrides,
  });
  const result = loadContent(raw);
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return { ...result.bundle, gameMasters: realContent().gameMasters };
}

function table(gameMasterId = 'aldric', content = cave()) {
  return new Playtest({
    content,
    gameMasterId,
    adventureId: 'test-dungeon',
    characterIds: ['hero-1', 'hero-2'],
    provider: new MockGmProvider(),
  });
}

async function say(t: Playtest, text: string, type: string, targets: string[] = []) {
  const id = t.declare(text, type as Parameters<Playtest['declare']>[1], targets, 'hero-1');
  await t.settle();
  return { id, narration: t.narrationFor(id) ?? '' };
}

describe('the mock GM takes a job offered in plain words', () => {
  for (const [text, targets] of [
    ["I'll take the errand.", ['guard']],
    // The fixture guard is built from the hero template, so "hero" is its name.
    ['I accept the errand, hero.', ['guard']],
    ['Hero, I accept the errand.', ['guard']],
    ['Deal.', ['guard']],
    ["Okay, I'm in.", ['guard']],
    ['I tell the guard I will bring them back.', ['guard']],
    // An acceptance with the goal restated after it (slice browser run).
    ["Hero, I'll take the errand. I'll find the thief and deal with your goblin.", ['guard']],
    ["I'll take the errand. I'll find the thief and the guard.", ['guard']],
    ["I'll take the errand. Count on me.", ['guard']],
  ] as const) {
    it(`"${text}"`, async () => {
      for (const gm of GM_IDS) {
        const t = table(gm);
        const { narration } = await say(t, text, 'talk', [...targets]);
        expect(t.state.adventureState['errand']?.value, gm).toBe('accepted');
        expect(narration, gm).toContain('The guard nods and points you at the den.');
      }
    });
  }

  for (const [text, targets, why] of [
    ['Deal.', [], 'no one spoken to'],
    ["I won't take the errand.", ['guard'], 'refused'],
    ['Should I take the errand?', ['guard'], 'a question'],
    ['Deal, and then I attack the goblin.', ['guard'], 'more than assent'],
    ["I'll bring lunch back.", ['guard'], 'an unrelated promise (review of PR 98)'],
    ["I'll bring the goblin home.", ['guard'], 'a promise about something else'],
    ["I take the guard's money.", ['guard'], 'taking a possession of the label (review of PR 98)'],
    ['I take the guard.', ['guard'], 'the possessor alone'],
    ["I'll take the errand. Then I stab the goblin.", ['guard'], 'acceptance then an attack'],
    ["I'll take the errand. I'll take the winch too.", ['guard'], 'two interactions'],
    [
      "I'll take the errand. Only if you pay me first.",
      ['guard'],
      'conditional (review of PR 101)',
    ],
    ["I'll take the errand. I cast a spell.", ['guard'], 'a second action (review 2 of PR 101)'],
    ["I'll take the errand. I'll find the thief and the guard must pay me.", ['guard'], 'demand'],
    [
      "I'll take the errand. I'll find the thief or you must pay me.",
      ['guard'],
      'alternative demand',
    ],
    ["I'll take the errand. I leave the room.", ['guard'], 'leaving'],
    ["I'll take the errand. Pay me ten coins.", ['guard'], 'a demand for payment'],
    ["I'll take the errand. I'll take a nap.", ['guard'], 'a promise that is no goal'],
    ["I'll take the errand. But not today.", ['guard'], 'held back'],
    ["I'll take the errand. What does it pay?", ['guard'], 'a question after it'],
  ] as const) {
    it(`not "${text}" (${why})`, async () => {
      for (const gm of GM_IDS) {
        const t = table(gm);
        const { narration } = await say(t, text, 'talk', [...targets]);
        expect(t.state.adventureState['errand']?.value, gm).toBe('open');
        expect(narration, gm).not.toContain('The guard nods and points you at the den.');
      }
    });
  }
});

describe('conversation with an NPC', () => {
  it('a greeting draws out the first topic the NPC tells freely, then the next', async () => {
    const result = loadContent(
      interactionRawContent({
        placements: (interactionAdventureData()['placements'] as Record<string, unknown>[]).map(
          (placement) =>
            placement['entityId'] === 'guard'
              ? {
                  ...placement,
                  npc: {
                    attitude: 'indifferent',
                    description: 'A bored guard.',
                    gmNotes: 'Bored.',
                    knows: [
                      {
                        topic: 'vault door',
                        text: 'CANARY: a door under the den floor.',
                        secretId: 'vault-door',
                      },
                      { topic: 'goblin', text: 'The goblin in the den bites.' },
                      { topic: 'pay', text: 'Nobody has paid me in a month.' },
                    ],
                  },
                }
              : placement,
        ),
      }),
    );
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
    const t = table('seraphina', { ...result.bundle, gameMasters: realContent().gameMasters });
    const first = await say(t, 'Hello there!', 'talk', ['guard']);
    expect(first.narration).toContain('The goblin in the den bites.');
    const second = await say(t, "What's going on?", 'talk', ['guard']);
    expect(second.narration).toContain('Nobody has paid me in a month.');
    // A guarded truth is never volunteered to someone who is not yet friendly.
    const told = (t.state.knowledge['party']?.told ?? []).map((entry) => entry.topic);
    expect(told).toEqual(['goblin', 'pay']);
    expect(JSON.stringify(t.state.chronicle ?? '')).not.toContain('CANARY');
  });
});

/** The cave with the guard holding a guarded topic and a free one (review 2 of PR 101). */
function talkative(): ContentBundle {
  return cave({
    placements: (interactionAdventureData()['placements'] as Record<string, unknown>[]).map(
      (placement) =>
        placement['entityId'] === 'guard'
          ? {
              ...placement,
              npc: {
                attitude: 'indifferent',
                description: 'A bored guard.',
                gmNotes: 'Bored.',
                knows: [
                  {
                    topic: 'missing thief',
                    text: 'The thief went down the old well.',
                    guarded: true,
                  },
                  { topic: 'pay', text: 'Nobody has paid me in a month.' },
                ],
              },
            }
          : placement,
    ),
  });
}

describe('a statement that names a topic is heard, not answered (review 2 of PR 101)', () => {
  const told = (t: Playtest) => (t.state.knowledge['party']?.told ?? []).map((e) => e.topic);
  const checked = (t: Playtest, id: number) => t.state.adjudications[String(id)]?.check ?? null;

  for (const line of [
    "I promise I'll catch the missing thief.",
    "I promise I'll ask about the missing thief tomorrow.",
    'I ask him to keep quiet about the pay.',
    'I ask him to say nothing about the missing thief.',
    'I will not ask for any news about the missing thief.',
    'I will not ask about the missing thief.',
    "I'll ask about the pay tomorrow.",
    'I do not ask about the pay.',
    'I go to the counter and do not ask about the pay.',
    'I walk to the counter and ask about the pay only if the guard smiles.',
    'I walk to the counter and promise to ask about the pay tomorrow.',
    'I walk to the counter and ask about the weather. I promise to recover the pay.',
    'I will get you your pay.',
    'The missing thief will be caught.',
  ]) {
    it(`"${line}": no roll, nothing told`, async () => {
      for (const gm of GM_IDS) {
        const t = table(gm, talkative());
        const said = await say(t, line, 'talk', ['guard']);
        expect(checked(t, said.id), gm).toBeNull();
        expect(told(t), gm).toEqual([]);
        expect(said.narration, gm).not.toMatch(/old well|paid me/);
      }
    });
  }

  for (const line of [
    'What about the missing thief?',
    'I ask about the missing thief.',
    'I ask the village guard about the missing thief.',
    'I ask Captain Reed about the missing thief.',
    'I go to the counter and ask the guard about the missing thief.',
    'Tell me about the missing thief.',
  ]) {
    it(`"${line}" asks: the guarded topic takes a check`, async () => {
      for (const gm of GM_IDS) {
        const t = table(gm, talkative());
        const said = await say(t, line, 'talk', ['guard']);
        expect(checked(t, said.id), gm).not.toBeNull();
      }
    });
  }

  for (const line of [
    'Tell me about the pay.',
    'I ask the guard about the pay.',
    'I ask Captain Reed about the pay.',
    'I ask the village guard about the pay.',
    'I walk to the counter and ask the guard about the pay.',
    'We go up to the missing thief and ask the guard about the pay.',
    'Hello there!',
  ]) {
    it(`"${line}" asks: the free topic is told`, async () => {
      for (const gm of GM_IDS) {
        const t = table(gm, talkative());
        const said = await say(t, line, 'talk', ['guard']);
        expect(checked(t, said.id), gm).toBeNull();
        expect(told(t), gm).toEqual(['pay']);
      }
    });
  }
});

describe('promises and going places (slice browser run)', () => {
  it('a promise to a friendly NPC is acknowledged, never "answered your questions"', async () => {
    for (const gm of GM_IDS) {
      const t = table(gm);
      t.state.creatures['guard'] = { ...t.state.creatures['guard']!, attitude: 'friendly' };
      const { narration } = await say(t, "I tell the guard I'll be careful.", 'talk', ['guard']);
      expect(narration, gm).not.toMatch(/questions freely/);
      expect(narration, gm).toMatch(/nod/i);
      expect(t.state.knowledge['party']?.facts ?? [], gm).toEqual([]);
    }
  });

  it('never narrates arriving when nobody moved: says how to go, or what is shut', async () => {
    for (const gm of GM_IDS) {
      const t = table(gm);
      const here = { ...t.state.creatures['hero-1']!.position };
      const open = await say(t, 'I climb down into the arch.', 'improvise');
      expect(open.narration, gm).toContain('walk there on the board');
      expect(t.state.adjudications[String(open.id)]?.check ?? null, gm).toBeNull();
      expect(t.state.creatures['hero-1']!.position, gm).toEqual(here);
      t.state.objects['gate'] = { ...t.state.objects['gate']!, state: 'closed' };
      expect(t.move(4, 2, 'hero-1').outcome).toBe('accepted');
      const shut = await say(t, 'I go through the gate.', 'improvise', ['gate']);
      expect(shut.narration, gm).toContain('The gate is shut. Open it first, then go through.');
      const climbShut = await say(t, 'I climb through the gate into the den.', 'improvise');
      expect(climbShut.narration, gm).toContain('The gate is shut. Open it first');
      // The way is not named, but the one way here leads there: the shut gate, not success.
      const described = await say(t, 'I climb down the steps into the den.', 'improvise');
      expect(described.narration, gm).toContain('The gate is shut. Open it first');
      // Climbing something, even towards a known room, is an attempt for the GM; so is a way
      // that is not there. Neither is promised (review of PR 101).
      for (const line of [
        'I climb down into the arch. I search the desk.',
        'I climb down into the arch in an hour.',
        'I climb down into the arch after the bell rings.',
        'I climb down into the arch and open the chest.',
        'I climb up the wall.',
        'I climb up the wall into the den.',
        'I climb down the ladder.',
      ]) {
        const other = table(gm);
        const tried = await say(other, line, 'improvise');
        expect(tried.narration, `${gm}: ${line}`).not.toMatch(/Nothing stops you|on the board/);
        expect(other.state.creatures['hero-1']!.position, gm).toEqual(here);
      }
    }
  });
});

describe('questions about the surroundings', () => {
  it.each(['attack the guard', 'cast Light'])(
    'keeps a new action after a plain look even for "%s"',
    async (action) => {
      const t = table();
      const text = 'Describe the room and ' + action + '.';
      const { id } = await say(t, text, 'improvise');
      expect(t.state.adjudications[String(id)]).toMatchObject({
        text,
        status: 'clarifying',
        check: null,
      });
    },
  );

  it('keeps spatial qualifiers and lists of objects in the description', async () => {
    const t = table();
    expect(t.move(5, 2, 'hero-1').outcome).toBe('accepted');
    t.state.objects['gate'] = { ...t.state.objects['gate']!, state: 'closed' };
    for (const text of [
      'What do I see on the gate, from here?',
      'What do I see on the gate and the floor?',
      'Describe the room around the gate, near the stairs.',
    ]) {
      const { id, narration } = await say(t, text, 'improvise', ['gate']);
      expect(narration, text).toContain('It is shut.');
      expect(t.state.objects['gate'].state).toBe('closed');
      expect(t.state.adjudications[String(id)]?.check).toBeNull();
    }
  });

  it.each(['first', 'second'])(
    'keeps the chosen part of a detailed look followed by a search (%s)',
    async (choice) => {
      const t = table();
      expect(t.move(5, 2, 'hero-1').outcome).toBe('accepted');
      t.state.objects['gate'] = { ...t.state.objects['gate']!, state: 'closed' };
      const text = 'Describe the room around the gate, then I search the floor.';
      const { id } = await say(t, text, 'search');
      expect(t.state.adjudications[String(id)]).toMatchObject({
        text,
        status: 'clarifying',
        check: null,
      });
      t.answer(id, choice);
      await t.settle();
      expect(t.state.objects['gate'].state).toBe('closed');
      const record = t.state.adjudications[String(id)]!;
      if (choice === 'first') {
        expect(t.narrationFor(id)).toContain('It is shut.');
        expect(record.check).toBeNull();
      } else {
        const control = table();
        expect(control.move(5, 2, 'hero-1').outcome).toBe('accepted');
        control.state.objects['gate'] = { ...control.state.objects['gate']!, state: 'closed' };
        const plain = await say(control, 'I search the floor.', 'search');
        const expected = control.state.adjudications[String(plain.id)]!;
        expect(record.status).toBe(expected.status);
        expect(record.check).toEqual(expected.check);
        expect(t.narrationFor(id)).toEqual(plain.narration);
      }
    },
  );
  it('treats an imperative description as an observation even under an interaction override', async () => {
    const t = table();
    expect(t.move(5, 2, 'hero-1').outcome).toBe('accepted');
    t.state.objects['gate'] = { ...t.state.objects['gate']!, state: 'closed' };
    for (const text of [
      'Describe the room when I open the iron gate.',
      'Describe the room if I turn the winch and open the gate.',
      '/me look at this room if I open the gate.',
    ]) {
      const { id, narration } = await say(t, text, 'interact', ['gate']);
      expect(t.state.objects['gate'].state).toBe('closed');
      expect(t.state.adjudications[String(id)]?.check).toBeNull();
      expect(narration).toContain('It is shut.');
    }
  });

  it('clarifies a second search before applying the ordinary search ruling', async () => {
    const t = table();
    const text = 'What do I see here? Then I search the winch.';
    const { id } = await say(t, text, 'search', ['winch']);
    const record = t.state.adjudications[String(id)]!;
    expect(record.status).toBe('clarifying');
    expect(record.text).toBe(text);
    expect(record.clarification?.question).toMatch(/first/i);
    expect(record.check).toBeNull();
    t.answer(id, 'second');
    await t.settle();
    const result = t.state.adjudications[String(id)]!;
    expect(result.status).toBe('awaiting-roll');
    expect(result.check?.purpose).toBe('search');
    expect(t.state.adventureState['winch']?.value).toBe('jammed');
  });

  it.each(['interact', 'improvise'] as const)(
    'never operates a gate for a selected question (%s)',
    async (intent) => {
      const t = table();
      expect(t.move(5, 2, 'hero-1').outcome).toBe('accepted');
      t.state.objects['gate'] = { ...t.state.objects['gate']!, state: 'closed' };
      const text = 'What do I see here? Can I open the gate?';
      const { id } = await say(t, text, intent, ['gate']);
      expect(t.state.adjudications[String(id)]?.status).toBe('clarifying');
      expect(t.state.objects['gate'].state).toBe('closed');
      t.answer(id, 'second');
      await t.settle();
      expect(t.state.objects['gate'].state).toBe('closed');
      expect(t.state.adjudications[String(id)]).toMatchObject({
        text,
        check: null,
        intentType: intent,
      });
      expect(t.narrationFor(id)).toMatch(/try|intend/i);

      const next = await say(t, 'What do I see here? Then I open the gate.', 'interact', ['gate']);
      expect(t.state.adjudications[String(next.id)]?.status).toBe('clarifying');
      t.answer(next.id, 'second');
      await t.settle();
      expect(t.state.objects['gate'].state).toBe('open');
    },
  );

  it.each(['Ada', 'Ada Vale'])(
    'keeps a first question addressed to %s separate from the search',
    async (name) => {
      const bundle = talkative();
      const creatures = new Map(bundle.creatures);
      creatures.set('hero', { ...creatures.get('hero')!, name });
      const t = table('aldric', { ...bundle, creatures });
      const text = 'What do I see about the pay, ' + name + '? Then I search the winch.';
      const { id } = await say(t, text, 'search', ['winch']);
      expect(t.state.adjudications[String(id)]?.status).toBe('clarifying');
      t.answer(id, 'first');
      await t.settle();
      expect(t.narrationFor(id)).toContain('Nobody has paid me in a month.');
      expect(t.state.adjudications[String(id)]).toMatchObject({
        text,
        targetIds: ['winch'],
        check: null,
      });
      expect(t.state.adventureState['winch']?.value).toBe('jammed');
    },
  );

  it('keeps a specific first question distinct from the second target', async () => {
    const t = table();
    const { id } = await say(
      t,
      'What do I see on the winch? Then I search the strongbox.',
      'search',
      ['strongbox'],
    );
    expect(t.state.adjudications[String(id)]?.status).toBe('clarifying');
    t.answer(id, 'first');
    await t.settle();
    expect(t.narrationFor(id)).toContain('A rusted winch bolted to the floor.');
    expect(t.narrationFor(id)).not.toContain('An iron strongbox with a stiff lock.');
    expect(t.state.adjudications[String(id)]?.check).toBeNull();
  });

  it('can choose just the look without executing the next action', async () => {
    const t = table();
    const { id } = await say(t, 'What do I see here? Then I turn the winch.', 'interact', [
      'winch',
    ]);
    expect(t.state.adjudications[String(id)]?.status).toBe('clarifying');
    t.answer(id, 'look');
    await t.settle();
    expect(t.narrationFor(id)).toContain('winch');
    expect(t.state.adventureState['winch']?.value).toBe('jammed');
    expect(t.state.adjudications[String(id)]?.check).toBeNull();
  });

  it('distinguishes a question to a short-named listener from one about nearby scenery', async () => {
    const bundle = talkative();
    const hero = bundle.creatures.get('hero')!;
    const creatures = new Map(bundle.creatures);
    creatures.set('hero', { ...hero, name: 'Ada' });
    const t = table('aldric', { ...bundle, creatures });
    const described = await say(t, 'What do I see on the winch beside Ada?', 'improvise', [
      'winch',
    ]);
    expect(described.narration).toContain('A rusted winch bolted to the floor.');
    const heard = await say(t, 'What do I see about the pay, Ada?', 'talk', ['guard']);
    expect(heard.narration).toContain('Nobody has paid me in a month.');
  });

  it('clarifies a room request followed by an NPC question and answers the chosen topic', async () => {
    const t = table('aldric', talkative());
    const text = 'Describe the room and ask the guard about pay.';
    const { id } = await say(t, text, 'talk', ['guard']);
    expect(t.state.adjudications[String(id)]?.status).toBe('clarifying');
    expect(t.state.knowledge['party']?.told ?? []).toEqual([]);
    t.answer(id, 'second');
    await t.settle();
    expect(t.narrationFor(id)).toContain('Nobody has paid me in a month.');
  });

  it('does not infer an unrelated target from the verb in an untargeted observation', async () => {
    const t = table(
      'aldric',
      cave({
        objects: (interactionAdventureData()['objects'] as Record<string, unknown>[]).map(
          (object) =>
            object['id'] === 'winch' ? { ...object, name: 'Winch with notice' } : object,
        ),
      }),
    );
    const room = await say(t, 'What can we notice in the distance?', 'improvise');
    expect(room.narration).not.toContain('A rusted winch bolted to the floor.');
    const detail = await say(t, 'What can we notice on that notice?', 'improvise');
    expect(detail.narration).toContain('A rusted winch bolted to the floor.');
  });

  it('does not turn a visible landmark into a conversation partner', async () => {
    const t = table();
    const answer = await say(t, 'What do I see on the winch beside the guard?', 'improvise', [
      'winch',
    ]);
    expect(answer.narration).toContain('A rusted winch bolted to the floor.');
    expect(t.state.adventureState['winch']?.value).toBe('jammed');
  });

  it('describes the named feature without operating it or exposing concealed details', async () => {
    for (const gm of GM_IDS) {
      const t = table(gm);
      const winch = await say(t, 'What do I see on the winch?', 'improvise', ['winch']);
      expect(winch.narration, gm).toContain('A rusted winch bolted to the floor.');
      expect(winch.narration, gm).not.toMatch(
        /loose stone|flagstone|coin|DC \d+|Fixture briefing/i,
      );
      expect(t.state.adventureState['winch']?.value, gm).toBe('jammed');
      expect(t.move(5, 2, 'hero-1').outcome).toBe('accepted');
      t.state.objects['gate'] = { ...t.state.objects['gate']!, state: 'closed' };
      for (const text of [
        'What can we notice about the gate?',
        'What do I see when I open the gate?',
      ]) {
        const reply = await say(t, text, 'improvise', ['gate']);
        expect(reply.narration, gm).toContain('An iron gate between the arch and the den.');
        expect(reply.narration, gm).toContain('It is shut.');
        expect(t.state.objects['gate'].state, gm).toBe('closed');
      }
    }
  });

  it('answers from what the party can see: a named object, the ways out, the room', async () => {
    for (const gm of GM_IDS) {
      const t = table(gm);
      const winch = await say(t, 'What is that winch?', 'improvise');
      expect(winch.narration, gm).toContain('A rusted winch bolted to the floor.');
      const ways = await say(t, 'Is there a way out of here?', 'improvise');
      expect(ways.narration, gm).toMatch(/you can see|Hall|winch|strongbox/i);
      for (const answer of [winch.narration, ways.narration]) {
        // Never the hidden stone, the coin under it, GM notes or the briefing.
        expect(answer, gm).not.toMatch(/loose stone|flagstone|coin|DC \d+|Fixture briefing/i);
      }
      // Nothing changes for a question.
      expect(t.state.adventureState['winch']?.value, gm).toBe('jammed');
    }
  });

  it('describes a door by its committed state: open, broken open or shut (review of PR 98)', async () => {
    for (const [state, said] of [
      ['open', 'It stands open.'],
      ['broken', 'It has been broken open.'],
      ['closed', 'It is shut.'],
      ['locked', 'It is shut.'],
    ] as const) {
      const t = table();
      // To the arch, where the gate is in view.
      expect(t.move(5, 2, 'hero-1').outcome).toBe('accepted');
      t.state.objects['gate'] = { ...t.state.objects['gate']!, state };
      const { narration } = await say(t, 'What is that gate?', 'improvise', ['gate']);
      expect(narration, state).toContain('An iron gate between the arch and the den.');
      expect(narration, state).toContain(said);
    }
  });

  it('leaves "can I ..." to the usual rulings', async () => {
    const t = table();
    const { narration } = await say(t, 'Can I see the winch from here?', 'improvise');
    expect(narration).not.toContain('A rusted winch bolted to the floor.');
  });
});

describe('grounding lets known words and visible things through', () => {
  it('a word a hidden object shares with something in view is not a leak', () => {
    const t = table(
      'aldric',
      cave({
        objects: (interactionAdventureData()['objects'] as Record<string, unknown>[]).map(
          (object) =>
            object['id'] === 'winch' ? { ...object, aliases: ['crank', 'loose stone'] } : object,
        ),
      }),
    );
    const record = { actorId: 'hero-1', targetIds: [] } as unknown as Parameters<
      typeof groundingProblem
    >[2];
    // "loose stone" is also what the party calls the winch here, so it names that.
    expect(
      groundingProblem(t.session.world, t.state, record, 'The loose stone creaks.'),
    ).toBeUndefined();
    const plain = table();
    expect(
      groundingProblem(plain.session.world, plain.state, record, 'The loose stone creaks.'),
    ).toMatch(/loose-stone/);
  });

  it('grounds just the current public testimony addressed to one character (ADR 0027)', () => {
    const t = table();
    const record = { actorId: 'hero-1', targetIds: ['guard'] } as unknown as Parameters<
      typeof groundingProblem
    >[2];
    const holder = { kind: 'character', characterId: 'hero-1' } as const;
    const told = {
      seq: 1,
      type: 'TopicTold',
      payload: {
        npcId: 'guard',
        topic: 'work',
        holder,
        private: false,
        text: 'One loose stone as payment.',
      },
    } as const;
    const found = {
      seq: 2,
      type: 'SecretDiscovered',
      payload: {
        secretId: 'notice',
        name: 'Notice',
        locationId: 'hall',
        holder,
        private: false,
        clue: 'The contract offers one loose stone.',
      },
    } as const;
    const check = (prose: string, events: Parameters<typeof groundingProblem>[4]) =>
      groundingProblem(t.session.world, t.state, record, prose, events);
    const quote = 'Guard to Hero: "One loose stone as payment."';
    expect(check(quote + ' ' + found.payload.clue, [told, found])).toBeUndefined();
    expect(check(quote, [])).toMatch(/loose-stone/);
    expect(check(quote, [{ ...told, payload: { ...told.payload, private: true } }])).toMatch(
      /loose-stone/,
    );
    expect(
      check(quote, [told, { ...found, payload: { ...found.payload, private: true } }]),
    ).toMatch(/loose-stone/);
    expect(
      check(quote, [
        {
          ...told,
          payload: { ...told.payload, holder: { kind: 'character', characterId: 'hero-2' } },
        },
      ]),
    ).toMatch(/loose-stone/);
    expect(check(quote + ' Take it from beneath the loose stone.', [told])).toMatch(/loose-stone/);
    expect(check('Behind the loose stone: ' + told.payload.text, [told])).toMatch(/loose-stone/);
    expect(check('One loose stone as payment, from under the stairs.', [told])).toMatch(
      /loose-stone/,
    );
  });

  it('repeating what the party was told is not a leak', () => {
    const t = table();
    const record = { actorId: 'hero-1', targetIds: [] } as unknown as Parameters<
      typeof groundingProblem
    >[2];
    const prose = 'There is a loose stone in the corner of the hall.';
    expect(groundingProblem(t.session.world, t.state, record, prose)).toMatch(/loose-stone/);
    // Once an NPC has said those very words, repeating them tells the table nothing new.
    t.state.knowledge['party'] = {
      ...(t.state.knowledge['party'] ?? {
        discoveredSecrets: [],
        facts: [],
        told: [],
        introduced: [],
      }),
      told: [
        {
          npcId: 'guard',
          topic: 'stones',
          text: 'There is a loose stone in the corner of the hall.',
        },
      ],
    } as never;
    expect(groundingProblem(t.session.world, t.state, record, prose)).toBeUndefined();
  });

  it('exempts only whole known sentences, never one that embeds or extends them (review of PR 98)', () => {
    const t = table();
    const record = { actorId: 'hero-1', targetIds: [] } as unknown as Parameters<
      typeof groundingProblem
    >[2];
    const blank = { ...t.state.knowledge['party']!, told: [] };
    const knows = (holder: string, text: string) => {
      t.state.knowledge[holder] = {
        ...blank,
        told: [{ npcId: 'guard', topic: 'stones', text }],
      } as never;
    };
    const check = (prose: string, audience?: Parameters<typeof groundingProblem>[5]) =>
      groundingProblem(t.session.world, t.state, record, prose, [], audience);
    knows('party', 'A loose stone.');
    // An exact repeat, also as an NPC's quoted line, is not news.
    expect(check('A loose stone.')).toBeUndefined();
    expect(check('Hero: "A loose stone."')).toBeUndefined();
    // Embedding or extending a known sentence still discloses the hidden thing.
    expect(check('The hidden switch is under a loose stone.')).toMatch(/loose-stone/);
    expect(check('A loose stone. The coin is under the loose stone.')).toMatch(/loose-stone/);
    expect(check('A loose stone, with the coin beneath.')).toMatch(/loose-stone/);
    // A known line behind a made-up tag: the tag is still grounded (review of PR 98).
    knows('party', 'Nobody has paid me in a month.');
    expect(check('Hero: "Nobody has paid me in a month."')).toBeUndefined();
    expect(check('Behind the loose stone: Nobody has paid me in a month.')).toMatch(/loose-stone/);
    expect(check('Behind the loose stone: "Nobody has paid me in a month."')).toMatch(
      /loose-stone/,
    );
    // Known to one character alone: exempt only in a narration for that character.
    t.state.knowledge['party'] = blank;
    knows('character:hero-2', 'A loose stone.');
    expect(check('A loose stone.')).toMatch(/loose-stone/);
    expect(check('A loose stone.', { kind: 'character', characterId: 'hero-1' })).toMatch(
      /loose-stone/,
    );
    expect(check('A loose stone.', { kind: 'character', characterId: 'hero-2' })).toBeUndefined();
  });
});

describe('greeting and portal introduction', () => {
  it('the table greets before a GM is chosen, the GM with its own welcome after', () => {
    expect(mockGreeting(undefined, 'Matt')).toContain('Welcome to the table, Matt.');
    const profile = realContent().gameMasters.get('magnus')!;
    expect(mockGreeting(profile)).toBe(profile.campaignIntroduction);
    expect(mockGreeting(profile, 'Matt')).toBe(`Hello, Matt. ${profile.campaignIntroduction}`);
  });

  it('introduces the world and scenario from player-safe adventure data, in each GM voice', () => {
    const lines = new Set<string>();
    for (const gm of GM_IDS) {
      const t = table(gm);
      const context = introductionContext(t.session.world, t.state, 'hero-1');
      expect(context.gm).toEqual(personaOf(realContent().gameMasters.get(gm)!));
      const text = mockIntroduction(context);
      expect(text, gm).toContain('Test Dungeon');
      expect(text, gm).toContain('Fixture.');
      expect(text, gm).toContain('Open the chest.');
      expect(text, gm).toMatch(/hall/i);
      // Never the GM briefing, GM notes, secrets or hidden things.
      expect(text, gm).not.toMatch(/briefing|owes the goblin|DC \d+|flagstone|vault/i);
      lines.add(text.split('\n\n')[0]!);
    }
    expect(lines.size).toBe(GM_IDS.length);
  });

  it('works before the character is placed', () => {
    const t = table();
    const text = mockIntroduction(introductionContext(t.session.world, t.state));
    expect(text).toContain('It begins in Cave.');
  });
});

describe('combat narration hooks', () => {
  const beats: CombatBeat[] = [
    { kind: 'start', order: ['Tamsin', 'Bram', 'Wolf'] },
    { kind: 'turn', name: 'Tamsin', isParty: true },
    { kind: 'turn', name: 'Wolf', isParty: false },
    {
      kind: 'attack',
      attacker: 'Tamsin',
      target: 'Wolf',
      attack: 'shortsword',
      hit: true,
      damage: 5,
      damageType: 'piercing',
      downed: true,
    },
    { kind: 'attack', attacker: 'Wolf', target: 'Tamsin', attack: 'bite', hit: false },
    {
      kind: 'attack',
      attacker: 'Bram',
      target: 'Wolf',
      hit: true,
      critical: true,
      damage: 14,
    },
    { kind: 'retreat', name: 'Wolf' },
    { kind: 'end', outcome: 'victory' },
    { kind: 'end', outcome: 'defeat' },
    { kind: 'end', outcome: 'foes-fled' },
    { kind: 'end', outcome: 'stopped' },
  ];

  it('gives every beat a line in every GM voice, with the engine numbers said plainly', () => {
    const content = realContent();
    for (const gm of GM_IDS) {
      const persona = personaOf(content.gameMasters.get(gm)!);
      for (const [i, beat] of beats.entries()) {
        const line = mockCombatLine(persona, beat, i);
        expect(line.length, `${gm} ${beat.kind}`).toBeGreaterThan(0);
        expect(line, `${gm} ${beat.kind}`).not.toMatch(/\{\w+\}/);
        expect(mockCombatLine(persona, beat, i)).toBe(line);
        if (beat.kind === 'attack' && beat.hit) expect(line).toContain(String(beat.damage));
        if (beat.kind === 'start') expect(line).toContain('Tamsin, Bram, then Wolf');
      }
    }
  });

  it('a custom GM borrows the closest bundled voice', () => {
    const persona = {
      ...personaOf(realContent().gameMasters.get('grimble')!),
      id: 'custom',
    };
    expect(mockCombatLine(persona, { kind: 'end', outcome: 'victory' }, 1)).toContain('You win!');
  });
});
