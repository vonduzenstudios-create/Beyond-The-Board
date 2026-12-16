import { loadContent, type ContentBundle } from '@btb/content';
import { doorsRawContent, type DoorsFixture } from '@btb/content/testing';
import { describe, expect, it } from 'vitest';
import { Playtest } from '../src';
import { checkInvariants, createSaveFile, creatureFootprint, restoreSession } from '@btb/session';
import { realContent } from './content';
import { answer, ScriptedProvider } from './scripted';

/**
 * "I open the door" as at a table (task #86): the door the player means, found from the room and
 * what the character can see; the character walks up to it through the session's own movement;
 * then it opens. Several plausible doors with nothing to tell them apart are asked about first;
 * no door is never invented. On the neutral doors hall (`doorsAdventureData`), turned on its side
 * and with its objects reversed too, through the orchestrator with a scripted provider that
 * records every model call (none is made for these: they are local rulings, offline and free).
 */
function content(options: DoorsFixture): ContentBundle {
  const result = loadContent(doorsRawContent(options));
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  const real = realContent();
  return {
    ...result.bundle,
    gameMasters: real.gameMasters,
    comparisonScenarios: real.comparisonScenarios,
  };
}

function table(options: DoorsFixture = {}) {
  const provider = new ScriptedProvider();
  const t = new Playtest({
    content: content(options),
    gameMasterId: 'magnus',
    adventureId: 'test-dungeon',
    characterIds: ['hero-1', 'hero-2'],
    provider,
  });
  return { t, provider };
}

const VARIANTS: DoorsFixture[] = [
  {},
  { rotate: true },
  { reverse: true },
  { rotate: true, reverse: true },
];
/** A cell of the fixture's own drawing, in the variant's coordinates. */
const at = (v: DoorsFixture, col: number, row: number): [number, number] =>
  v.rotate ? [row, col] : [col, row];

const doorState = (t: Playtest, id: string) => t.state.objects[id]?.state;
const heroCell = (t: Playtest) =>
  creatureFootprint(t.session.world, t.state.creatures['hero-1']!)[0]!;
const eventsOf = (t: Playtest, from: number) =>
  t.session
    .getEventLog()
    .filter((recorded) => recorded.event.seq > from)
    .map((recorded) => recorded.event);

async function act(t: Playtest, text: string, targetIds: string[] = []) {
  const before = t.state.lastSeq;
  const id = t.declare(text, 'interact', targetIds, 'hero-1');
  await t.settle();
  return { id, events: eventsOf(t, before) };
}

/** Chebyshev distance in squares from hero-1 to the nearer side of a door. */
function squaresTo(t: Playtest, doorId: string): number {
  const door = t.session.world.adventure.objects.find((object) => object.id === doorId)!;
  const cells = door.place.kind === 'door' ? door.place.between : [];
  const hero = heroCell(t);
  return Math.min(
    ...cells.map(([col, row]) => Math.max(Math.abs(col - hero.col), Math.abs(row - hero.row))),
  );
}

describe('one clear door (task #86)', () => {
  for (const variant of VARIANTS) {
    it(`walks across the room to it and opens it ${JSON.stringify(variant)}`, async () => {
      const { t, provider } = table({ ...variant, doors: { b: 'closed' } });
      expect(squaresTo(t, 'door-b')).toBeGreaterThan(2);
      const { id, events } = await act(t, 'I open the door.');
      expect(doorState(t, 'door-b')).toBe('open');
      // The approach is the session's own movement, shown before the door opens.
      const types = events.map((event) => event.type);
      expect(types).toContain('CreatureMoved');
      expect(types.indexOf('CreatureMoved')).toBeLessThan(types.indexOf('ObjectStateChanged'));
      expect(squaresTo(t, 'door-b')).toBeLessThanOrEqual(1);
      // Nothing else changed and no model was asked.
      expect(doorState(t, 'window')).toBe('closed');
      expect(doorState(t, 'table')).toBe('closed');
      expect(provider.calls).not.toContain('adjudicate');
      expect(t.narrationFor(id)).toMatch(/iron door/i);
      expect(checkInvariants(t.session.world, t.state, t.session.getCommandLedger())).toEqual([]);
    });
  }

  it('opens it in place when the character already stands beside it', async () => {
    const v = {};
    const { t } = table({ ...v, doors: { b: 'closed' }, hero: at(v, 8, 3) });
    const { events } = await act(t, 'I open the door');
    expect(doorState(t, 'door-b')).toBe('open');
    expect(events.map((event) => event.type)).not.toContain('CreatureMoved');
  });

  it('keeps the walk after a save and a restore', async () => {
    const { t } = table({ doors: { b: 'closed' } });
    await act(t, 'I open the door.');
    const moved = t.state.creatures['hero-1']!.position;
    const back = restoreSession(
      JSON.parse(JSON.stringify(createSaveFile(t.session))) as unknown,
      t.session.world.content,
    );
    if (!back.ok) throw new Error(back.problems.join('\n'));
    expect(back.session.getState().creatures['hero-1']!.position).toEqual(moved);
    expect(back.session.getState().objects['door-b']!.state).toBe('open');
  });
});

describe('an open door behind and a closed one ahead (task #86)', () => {
  for (const variant of VARIANTS) {
    it(`opens the closed one ${JSON.stringify(variant)}`, async () => {
      const { t, provider } = table({
        ...variant,
        doors: { a: 'open', b: 'closed' },
        hero: at(variant, 2, 3),
      });
      await act(t, 'I open the door');
      expect(doorState(t, 'door-b')).toBe('open');
      expect(doorState(t, 'door-a')).toBe('open');
      expect(provider.calls).not.toContain('adjudicate');
    });
  }

  it('honours an explicit reference to the open one', async () => {
    const v = {};
    const { t } = table({ ...v, doors: { a: 'open', b: 'closed' }, hero: at(v, 2, 3) });
    const { id, events } = await act(t, 'I open the open door');
    expect(doorState(t, 'door-b')).toBe('closed');
    expect(events.map((event) => event.type)).not.toContain('ObjectStateChanged');
    expect(t.narrationFor(id)).toMatch(/oak door already stands open/i);
  });
});

describe('several plausible doors (task #86)', () => {
  for (const variant of VARIANTS) {
    it(`asks which before moving or changing anything ${JSON.stringify(variant)}`, async () => {
      const { t, provider } = table(variant);
      const start = heroCell(t);
      const { id, events } = await act(t, 'I open the door.');
      const record = t.state.adjudications[String(id)]!;
      expect(record.status).toBe('clarifying');
      expect(record.clarification?.question).toMatch(/oak door/i);
      expect(record.clarification?.question).toMatch(/iron door/i);
      // Nothing about what lies beyond the doors.
      expect(record.clarification?.question).not.toMatch(/storeroom|wine cellar/i);
      expect(heroCell(t)).toEqual(start);
      expect(events.map((event) => event.type)).not.toContain('CreatureMoved');
      expect(doorState(t, 'door-a')).toBe('closed');
      expect(doorState(t, 'door-b')).toBe('closed');
      expect(provider.calls).not.toContain('adjudicate');

      // The answer settles it, and only that door opens.
      t.answer(id, 'The iron one.');
      await t.settle();
      expect(doorState(t, 'door-b')).toBe('open');
      expect(doorState(t, 'door-a')).toBe('closed');
      expect(provider.calls).not.toContain('adjudicate');
    });
  }

  it('opens the one named, without asking', async () => {
    const { t } = table();
    await act(t, 'I open the oak door');
    expect(doorState(t, 'door-a')).toBe('open');
    expect(doorState(t, 'door-b')).toBe('closed');
    // The oak table shares a word with it and is left alone.
    expect(doorState(t, 'table')).toBe('closed');
  });

  it('respects the door chosen on the board over the plain words', async () => {
    const { t } = table();
    await act(t, 'I open the door', ['door-a']);
    expect(doorState(t, 'door-a')).toBe('open');
    expect(doorState(t, 'door-b')).toBe('closed');
  });

  it('asks with state or distance when the names are the same, and takes the answer', async () => {
    const { t } = table({ sameNames: true });
    const { id } = await act(t, 'I open the door');
    const question = t.state.adjudications[String(id)]!.clarification?.question ?? '';
    expect(question).toMatch(/nearer/i);
    expect(question).toMatch(/farther/i);
    t.answer(id, 'the nearer one');
    await t.settle();
    // hero-1 starts at (10,1): the door at (8,4) is the nearer.
    expect(doorState(t, 'door-b')).toBe('open');
    expect(doorState(t, 'door-a')).toBe('closed');
  });
});

describe('locked doors stay the target (task #86)', () => {
  it('never switches to an easier door: the locked one is the GM’s to rule on', async () => {
    const { t, provider } = table({ doors: { a: 'closed', b: 'locked' } });
    const start = heroCell(t);
    await act(t, 'I open the iron door');
    expect(provider.calls).toContain('adjudicate');
    expect(doorState(t, 'door-b')).toBe('locked');
    expect(doorState(t, 'door-a')).toBe('closed');
    expect(heroCell(t)).toEqual(start);
  });

  it('asks rather than picking the unlocked one when the words do not say', async () => {
    const { t } = table({ doors: { a: 'closed', b: 'locked' } });
    const { id } = await act(t, 'I open the door');
    expect(t.state.adjudications[String(id)]!.status).toBe('clarifying');
    expect(doorState(t, 'door-a')).toBe('closed');
  });
});

describe('no door, a window and shared words (task #86)', () => {
  it('never invents a door', async () => {
    const { t, provider } = table({ doors: {} });
    const start = heroCell(t);
    const { id, events } = await act(t, 'I open the door');
    expect(events.map((event) => event.type)).not.toContain('ObjectStateChanged');
    expect(heroCell(t)).toEqual(start);
    expect(t.narrationFor(id)).toMatch(/no door/i);
    expect(provider.calls).not.toContain('adjudicate');
  });
});

describe('a blocked approach (task #86)', () => {
  it('neither walks through the wall nor opens the door from afar', async () => {
    const v = {};
    // A wall splits the hall: hero-1 is in its western half, the iron door in the eastern.
    const { t } = table({ ...v, split: true, doors: { b: 'closed' }, hero: at(v, 3, 1) });
    const start = heroCell(t);
    const { id, events } = await act(t, 'I open the door');
    expect(doorState(t, 'door-b')).toBe('closed');
    expect(heroCell(t)).toEqual(start);
    expect(events.map((event) => event.type)).not.toContain('CreatureMoved');
    expect(t.narrationFor(id)).toMatch(/no clear way/i);
  });

  it('leaves a walk past a hostile creature to the GM', async () => {
    const { t, provider } = table({ hostile: true, doors: { b: 'closed' } });
    provider.adjudicateOnce.push(
      answer({
        kind: 'ask_clarification',
        question: 'With the brute watching, how do you go about it?',
      }),
    );
    const start = heroCell(t);
    const { id } = await act(t, 'I open the door');
    expect(provider.calls).toContain('adjudicate');
    expect(t.state.adjudications[String(id)]!.status).toBe('clarifying');
    expect(heroCell(t)).toEqual(start);
    expect(doorState(t, 'door-b')).toBe('closed');
  });
});

describe('what lies beyond stays unnamed until seen (task #86)', () => {
  it('does not confirm a room behind a shut door from the player guessing its name', async () => {
    const v = {};
    const { t } = table({ ...v, doors: { a: 'open', b: 'closed' }, hero: at(v, 2, 3) });
    const before = t.state.lastSeq;
    const id = t.declare('I walk into the wine cellar.', 'improvise', [], 'hero-1');
    await t.settle();
    expect(t.narrationFor(id)).not.toMatch(/into the wine cellar/i);
    expect(eventsOf(t, before).map((event) => event.type)).not.toContain('CreatureMoved');
    // Once the door is open and the room seen, it is named like any other.
    await act(t, 'I open the door');
    expect(doorState(t, 'door-b')).toBe('open');
    const again = t.declare('I walk into the wine cellar.', 'improvise', [], 'hero-1');
    await t.settle();
    expect(t.narrationFor(again)).toMatch(/into the wine cellar/i);
  });
});

/** A short neutral demonstration (task #86): what the table sees, line by line. */
describe('demonstration (task #86)', () => {
  async function transcript(options: DoorsFixture, lines: string[]): Promise<string[]> {
    const { t } = table(options);
    const out: string[] = [];
    let id: number | undefined;
    for (const line of lines) {
      const before = t.state.lastSeq;
      const record = id === undefined ? undefined : t.state.adjudications[String(id)];
      if (record?.status === 'clarifying') {
        out.push(`Player: ${line}`);
        t.answer(id!, line);
        await t.settle();
      } else {
        out.push(`Player: ${line}`);
        id = t.declare(line, 'interact', [], 'hero-1');
        await t.settle();
      }
      const now = t.state.adjudications[String(id)]!;
      if (now.status === 'clarifying') out.push(`GM asks: ${now.clarification?.question}`);
      else out.push(`GM: ${t.narrationFor(id!)}`);
      for (const event of eventsOf(t, before)) {
        if (event.type === 'CreatureMoved') {
          out.push(`  (walks ${event.payload.distanceFeet} ft)`);
        }
        if (event.type === 'ObjectStateChanged') {
          out.push(`  (${event.payload.objectId}: ${event.payload.from} -> ${event.payload.to})`);
        }
      }
    }
    return out;
  }

  it('one clear door, an ambiguous pair and a blocked approach', async () => {
    expect(await transcript({ doors: { b: 'closed' } }, ['I open the door.']))
      .toMatchInlineSnapshot(`
      [
        "Player: I open the door.",
        "GM: You cross to the iron door and open it.",
        "  (walks 10 ft)",
        "  (door-b: closed -> open)",
      ]
    `);
    expect(await transcript({}, ['I open the door.', 'The iron one.'])).toMatchInlineSnapshot(`
      [
        "Player: I open the door.",
        "GM asks: Which door do you mean: the oak door or the iron door?",
        "Player: The iron one.",
        "GM: You cross to the iron door and open it.",
        "  (walks 10 ft)",
        "  (door-b: closed -> open)",
      ]
    `);
    expect(
      await transcript({ split: true, doors: { b: 'closed' }, hero: [3, 1] }, ['I open the door.']),
    ).toMatchInlineSnapshot(`
      [
        "Player: I open the door.",
        "GM: You have no clear way to the iron door from here. Nothing changes.",
      ]
    `);
  });
});

describe('only an opening of the door itself, and only a plain answer (review of PR 94)', () => {
  it('does not open the door for something else said beside it', async () => {
    const { t } = table({ doors: { b: 'closed' } });
    const start = heroCell(t);
    await act(t, 'I open my backpack beside the door.');
    expect(doorState(t, 'door-b')).toBe('closed');
    expect(heroCell(t)).toEqual(start);
  });

  for (const reply of [
    'Do not open the iron door.',
    'The iron one, if it is not trapped.',
    'The iron one?',
  ]) {
    it(`leaves "${reply}" to the GM rather than opening`, async () => {
      const { t, provider } = table();
      provider.adjudicateOnce.push(
        answer({
          kind: 'resolve_without_roll',
          purpose: 'other',
          consequences: [],
          narration: 'You hold back.',
        }),
      );
      const { id } = await act(t, 'I open the door.');
      t.answer(id, reply);
      await t.settle();
      expect(provider.calls).toContain('adjudicate');
      expect(doorState(t, 'door-a')).toBe('closed');
      expect(doorState(t, 'door-b')).toBe('closed');
    });
  }
});

describe('look-alike doors and an open one behind (review from the doors-on-the-board thread)', () => {
  it('takes the door picked on the board with the answer', async () => {
    const { t, provider } = table({ sameNames: true });
    const { id } = await act(t, 'I open the door');
    expect(t.state.adjudications[String(id)]!.status).toBe('clarifying');
    t.answer(id, 'This one.', ['door-a']);
    await t.settle();
    expect(doorState(t, 'door-a')).toBe('open');
    expect(doorState(t, 'door-b')).toBe('closed');
    expect(provider.calls).not.toContain('adjudicate');
  });

  it('asks only about the shut doors, and never says which one is locked', async () => {
    // A third look-alike would need a bigger hall: here the open one is the oak door behind.
    const { t, provider } = table({ doors: { a: 'open', b: 'locked' }, hero: [2, 3] });
    // One shut door ahead: not asked which; it is locked, so the GM rules on it.
    const { id } = await act(t, 'I open the door');
    expect(t.state.adjudications[String(id)]!.clarification?.question ?? '').not.toMatch(
      /which door/i,
    );
    expect(provider.calls).toContain('adjudicate');
    const same = table({ sameNames: true, doors: { a: 'closed', b: 'locked' } });
    const asked = await act(same.t, 'I open the door');
    const question = same.t.state.adjudications[String(asked.id)]!.clarification?.question ?? '';
    expect(question).not.toMatch(/locked/i);
    expect(question).toMatch(/nearer|farther/i);
  });
});

describe('a cue that fits no door, or an answer that changes the action (second review of PR 94)', () => {
  for (const line of [
    'I open the open door',
    'I open the oak door',
    'I open the door to the cellar',
  ]) {
    it(`never opens the one shut door for "${line}"`, async () => {
      const { t } = table({ doors: { b: 'closed' } });
      const start = heroCell(t);
      const { events } = await act(t, line);
      expect(doorState(t, 'door-b')).toBe('closed');
      expect(heroCell(t)).toEqual(start);
      expect(events.map((event) => event.type)).not.toContain('CreatureMoved');
    });
  }

  it('leaves "Close the iron door." to the GM after asking which', async () => {
    const { t, provider } = table();
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'other',
        consequences: [],
        narration: 'It stays shut.',
      }),
    );
    const { id } = await act(t, 'I open the door.');
    t.answer(id, 'Close the iron door.');
    await t.settle();
    expect(provider.calls).toContain('adjudicate');
    expect(doorState(t, 'door-a')).toBe('closed');
    expect(doorState(t, 'door-b')).toBe('closed');
  });

  it('does not take a pick of something else as no pick', async () => {
    const { t, provider } = table();
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'other',
        consequences: [],
        narration: 'Hm.',
      }),
    );
    const { id } = await act(t, 'I open the door.');
    t.answer(id, 'This one.', ['window']);
    await t.settle();
    expect(provider.calls).toContain('adjudicate');
    expect(doorState(t, 'door-a')).toBe('closed');
    expect(doorState(t, 'door-b')).toBe('closed');
  });

  it('does not open a picked door the words contradict', async () => {
    const { t, provider } = table();
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'other',
        consequences: [],
        narration: 'Which?',
      }),
    );
    await act(t, 'I open the iron door', ['door-a']);
    expect(provider.calls).toContain('adjudicate');
    expect(doorState(t, 'door-a')).toBe('closed');
    expect(doorState(t, 'door-b')).toBe('closed');
  });
});

describe('an authored lever across the room (second review of PR 94)', () => {
  it('opens the far door without walking the actor to it', async () => {
    const { t } = table({ lever: true });
    const start = heroCell(t);
    const { events } = await act(t, 'I pull the lever.');
    expect(doorState(t, 'door-a')).toBe('open');
    expect(heroCell(t)).toEqual(start);
    expect(events.map((event) => event.type)).not.toContain('CreatureMoved');
  });
});

describe('a state said beside a name (review of PR 94)', () => {
  it('does not open the shut iron door for "the open iron door"', async () => {
    const { t, provider } = table({ doors: { b: 'closed' } });
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'other',
        consequences: [],
        narration: 'Hm.',
      }),
    );
    const start = heroCell(t);
    await act(t, 'I open the open iron door');
    // Not opened here: the contradiction is the GM's to read.
    expect(provider.calls).toContain('adjudicate');
    expect(doorState(t, 'door-b')).toBe('closed');
    expect(heroCell(t)).toEqual(start);
  });

  it('does not take "The open iron one." as the shut iron door', async () => {
    const { t, provider } = table();
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'other',
        consequences: [],
        narration: 'Hm.',
      }),
    );
    const { id } = await act(t, 'I open the door.');
    t.answer(id, 'The open iron one.');
    await t.settle();
    expect(doorState(t, 'door-a')).toBe('closed');
    expect(doorState(t, 'door-b')).toBe('closed');
  });
});

describe('a door placed by a landmark (third review of PR 94)', () => {
  const unsure = () =>
    answer({
      kind: 'resolve_without_roll',
      purpose: 'other',
      consequences: [],
      narration: 'Which door is that?',
    });

  for (const variant of VARIANTS) {
    for (const suggested of [[], ['door-b']]) {
      it(`never walks to or opens the landmark ${JSON.stringify(variant)} ${suggested.join()}`, async () => {
        const { t, provider } = table(variant);
        provider.adjudicateOnce.push(unsure());
        const start = heroCell(t);
        const { events } = await act(t, 'I open the door beside the iron door', suggested);
        expect(doorState(t, 'door-a')).toBe('closed');
        expect(doorState(t, 'door-b')).toBe('closed');
        expect(heroCell(t)).toEqual(start);
        expect(events.map((event) => event.type)).not.toContain('CreatureMoved');
        expect(events.map((event) => event.type)).not.toContain('ObjectStateChanged');
      });
    }
  }

  it('leaves it to the GM even when only one door is shut', async () => {
    const { t, provider } = table({ doors: { a: 'open', b: 'closed' } });
    provider.adjudicateOnce.push(unsure());
    const start = heroCell(t);
    await act(t, 'I open the door next to the iron door', ['door-b']);
    expect(provider.calls).toContain('adjudicate');
    expect(doorState(t, 'door-b')).toBe('closed');
    expect(heroCell(t)).toEqual(start);
  });

  it('still opens "the iron door" named directly', async () => {
    const { t, provider } = table();
    await act(t, 'I open the iron door', ['door-b']);
    expect(provider.calls).not.toContain('adjudicate');
    expect(doorState(t, 'door-b')).toBe('open');
  });
});
