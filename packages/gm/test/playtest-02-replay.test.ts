import { describe, expect, it } from 'vitest';
import { Playtest, type GmConfigInput } from '../src';
import { realContent } from './content';
import { answer, ScriptedProvider } from './scripted';

/**
 * Regression replays of BTB-Playtest-Log-02 (2026-12-15, commit 264e9f1, Magnus with Haiku 5.5),
 * P0 state integrity (ADR 0023). Event numbers are journal events from that log. The model is
 * replaced by scripted answers that reproduce what it proposed; the mock GM answers the rest. The
 * assertions are about state and rulings, never about generated prose. The Old Crypt's names,
 * ids and utterances stay in this file: production code knows nothing of them. The same rules are
 * shown on independent fixtures in packages/session/test/effect-validation.test.ts.
 */

const content = realContent();

function table(provider = new ScriptedProvider(), config?: GmConfigInput) {
  const t = new Playtest({
    content,
    gameMasterId: 'magnus',
    provider,
    ...(config ? { config } : {}),
  });
  return { t, provider };
}

const SHRINE = [4, 9] as const;
const VAULT = [13, 10] as const;

function walk(t: Playtest, ...cells: (readonly [number, number])[]): void {
  for (const [col, row] of cells) expect(t.move(col, row).outcome).toBe('accepted');
}

const events = (t: Playtest, type: string) =>
  t.session.getEventLog().filter((recorded) => recorded.event.type === type);
const outcomes = (t: Playtest, id: number) =>
  t.metrics.filter((metric) => metric.adjudicationId === id).map((metric) => metric.outcome);

/** Into the vault by the authored route: inspect the clean strip, press the square, walk in. */
async function intoVault(t: Playtest): Promise<void> {
  walk(t, [4, 6], SHRINE);
  t.declare('I study the clean strip of stone along the east wall.', 'search');
  await t.settle();
  t.declare('I press the worn square.', 'interact');
  await t.settle();
  expect(t.state.objects['stone-door']?.state).toBe('open');
  walk(t, VAULT);
}

describe('run 1 events 71 to 75, run 2 events 77 to 81 and 197 to 201: taking is not opening', () => {
  it('a pickup request never opens or breaks the locked reliquary, however it is worded', async () => {
    const provider = new ScriptedProvider();
    const { t } = table(provider);
    await intoVault(t);
    const before = JSON.stringify(t.state.objects['reliquary']);
    const notes: (readonly string[] | undefined)[] = [];
    provider.adjudicateOnce.push(
      // What the model proposed at event 73: open it, no roll, as a way of taking it.
      answer({
        kind: 'resolve_without_roll',
        purpose: 'acquire',
        consequences: [{ category: 'environment', objectId: 'reliquary', state: 'open' }],
        narration: 'You lift the lid and take everything inside.',
      }),
      // The same change reworded, with another purpose and conflicting prose.
      (context) => {
        notes.push(context.retry?.problems);
        return answer({
          kind: 'resolve_without_roll',
          purpose: 'other',
          consequences: [{ category: 'environment', objectId: 'reliquary', state: 'open' }],
          narration: 'The casket was never really locked. It falls open in your hands.',
        })();
      },
      // Event 199: "broken" with no roll while the prose describes lifting it.
      (context) => {
        notes.push(context.retry?.problems);
        return answer({
          kind: 'resolve_without_roll',
          purpose: 'force',
          consequences: [{ category: 'environment', objectId: 'reliquary', state: 'broken' }],
          narration: 'You reach out and take it.',
        })();
      },
    );
    const take = t.declare('Take everything, open the stuff.', 'interact', ['reliquary']);
    await t.settle();
    expect(outcomes(t, take).filter((outcome) => outcome === 'rejected')).toHaveLength(3);
    expect(notes[0]?.join(' ')).toMatch(/Does not follow from the action/);
    expect(notes[1]?.join(' ')).toMatch(/Not possible now: .*locked and .* does not carry its key/);
    expect(JSON.stringify(t.state.objects['reliquary'])).toBe(before);
    expect(t.state.objectivesCompleted).toEqual([]);
    expect(events(t, 'ObjectiveCompleted')).toHaveLength(0);
    expect(events(t, 'ItemTransferred')).toHaveLength(0);
  });

  it('the mock GM says the reliquary cannot be carried off rather than doing something else', async () => {
    const { t } = table();
    await intoVault(t);
    const take = t.declare('reach out and take the damn silver reliquary', 'interact', [
      'reliquary',
    ]);
    await t.settle();
    expect(t.state.adjudications[String(take)]?.terminal).toEqual({ reason: 'declined' });
    expect(t.state.objects['reliquary']?.state).toBe('locked');
    expect(t.narrationFor(take)).toMatch(/not something you can carry/);
  });
});

describe('run 2 events 27 to 48: knowing about a door or an NPC is not reaching them', () => {
  it('a check on a door at the far end of the crypt is refused before any roll, with no alert', async () => {
    const provider = new ScriptedProvider();
    const { t } = table(provider);
    walk(t, [4, 6], SHRINE);
    // Event 30: no target; the model chose the iron door and recorded a guardian alert on failure.
    provider.adjudicateOnce.push(
      answer({
        kind: 'request_check',
        check: {
          ability: 'strength',
          skill: 'athletics',
          purpose: 'force',
          dc: 17,
          successText: 'The door gives.',
          failureText: 'The noise carries.',
          permitted: [
            { category: 'environment', objectId: 'iron-door', states: ['open', 'broken'] },
            { category: 'narrative-event' },
          ],
          outcomes: {
            success: [{ category: 'environment', objectId: 'iron-door', state: 'broken' }],
            failure: [
              {
                category: 'narrative-event',
                subjectIds: ['bones'],
                text: 'The guardian has been alerted.',
              },
            ],
          },
        },
      }),
    );
    const press = t.declare('open the secret button now', 'interact');
    await t.settle();
    expect(outcomes(t, press)).toContain('rejected');
    expect(
      events(t, 'RollRequested').filter(
        (recorded) =>
          recorded.event.type === 'RollRequested' &&
          recorded.event.payload.adjudicationId === press,
      ),
    ).toHaveLength(0);
    expect(events(t, 'FactRecorded')).toHaveLength(0);
    expect(t.state.objects['iron-door']?.state).toBe('locked');
    expect(t.state.creatures['bones']?.memory).toEqual([]);
  });

  it('an untargeted plea never moves the warden in another room; targeting him changes that, a remote handover still fails', async () => {
    const persuade = (consequences: unknown[]) =>
      answer({
        kind: 'request_check',
        check: {
          ability: 'charisma',
          skill: 'persuasion',
          purpose: 'acquire',
          dc: 15,
          successText: 'He relents.',
          failureText: 'He refuses.',
          permitted: [
            { category: 'npc-attitude', npcId: 'warden', maxSteps: 1 },
            {
              category: 'custody',
              items: [{ kind: 'key', objectId: 'iron-door' }],
              recipients: ['hero'],
            },
          ],
          outcomes: { success: consequences, failure: [] },
        },
      });
    const friendly = { category: 'npc-attitude', npcId: 'warden', attitude: 'friendly' };
    const key = {
      category: 'custody',
      item: { kind: 'key', objectId: 'iron-door' },
      from: 'warden',
      to: 'hero',
    };

    // Event 39: no target, from the shrine.
    const provider = new ScriptedProvider();
    const { t } = table(provider);
    walk(t, [4, 6], SHRINE);
    provider.adjudicateOnce.push(persuade([friendly]));
    const plea = t.declare('give me the keys i need them for science', 'persuade');
    await t.settle();
    expect(outcomes(t, plea)[1]).toBe('rejected');
    expect(t.state.creatures['warden']?.attitude).toBe('indifferent');

    // The same words aimed at Tobin carry up the stair: the attitude may move...
    const second = new ScriptedProvider();
    const aimed = table(second).t;
    walk(aimed, [4, 6], SHRINE);
    second.adjudicateOnce.push(persuade([friendly]));
    const heard = aimed.declare('give me the keys i need them for science', 'persuade', ['warden']);
    await aimed.settle();
    expect(aimed.state.adjudications[String(heard)]?.status).toBe('awaiting-roll');
    aimed.rollManual(heard, 20);
    await aimed.settle();
    expect(aimed.state.creatures['warden']?.attitude).toBe('friendly');
    // ...but nobody hands a key across rooms, and nothing unlocks (event 46).
    second.adjudicateOnce.push(persuade([key]));
    const again = aimed.declare('Throw me the keys, Tobin!', 'persuade', ['warden']);
    await aimed.settle();
    expect(outcomes(aimed, again)).toContain('rejected');
    expect(aimed.state.keys?.['iron-door']).toEqual(['warden']);
    expect(aimed.state.objects['iron-door']?.state).toBe('locked');
  });
});

describe('run 2 events 95 to 144 and 172 to 189: keys change hands only by custody', () => {
  /** Wins Tobin's key in the hall, unlocks the iron door and walks up to the skeleton. */
  async function toGuardRoom(t: Playtest): Promise<void> {
    const plea = t.declare(
      'I tell Old Tobin the village needs Saint Varra back, and ask for his help.',
      'persuade',
      ['warden'],
    );
    await t.settle();
    t.rollManual(plea, 18);
    await t.settle();
    expect(t.state.keys?.['iron-door']).toEqual(['hero']);
    walk(t, [8, 3], [14, 3]);
    const unlock = t.declare('I use the key on the iron door and open it.', 'interact', [
      'iron-door',
    ]);
    await t.settle();
    expect(t.state.adjudications[String(unlock)]?.check ?? null).toBeNull();
    expect(t.state.objects['iron-door']?.state).toBe('open');
    walk(t, [18, 2]);
  }

  it('willingness is not a transfer, and taking the key is a custody change the roll decides', async () => {
    const provider = new ScriptedProvider();
    const { t } = table(provider);
    await toGuardRoom(t);
    // Events 142 to 144: Bones is won over and "willing to part with the key"; no transfer yet.
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'converse',
        consequences: [
          {
            category: 'promise',
            subjectIds: ['bones'],
            text: 'The guardian seems willing to part with its key.',
          },
        ],
      }),
    );
    t.declare('HAnd over the key, you know you want to mr bones.', 'talk', ['bones']);
    await t.settle();
    expect(t.state.keys?.['reliquary']).toEqual(['bones']);

    // Event 101: "Take the key from it", a won Sleight of Hand: the key moves to Wren.
    const lift = t.declare('Take the key from it', 'interact', ['bones']);
    await t.settle();
    expect(t.state.adjudications[String(lift)]?.check).toMatchObject({
      skill: 'sleight-of-hand',
      purpose: 'acquire',
    });
    t.rollManual(lift, 20);
    await t.settle();
    expect(t.state.keys?.['reliquary']).toEqual(['hero']);
    expect(events(t, 'ItemTransferred').at(-1)?.event.payload).toEqual({
      item: { kind: 'key', objectId: 'reliquary' },
      from: 'bones',
      to: 'hero',
    });
    // The party sees what it carries, on every view and after a reconnect.
    expect(
      t.session.projectFor('player').creatures.find((c) => c.entityId === 'hero')?.keys,
    ).toEqual(['iron-door', 'reliquary']);

    // Event 172: a question about where to use the key performs nothing.
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'question',
        consequences: [{ category: 'environment', objectId: 'reliquary', state: 'open' }],
      }),
    );
    const where = t.declare('Is there anywhere to use the key i got from mr bones', 'interact', [
      'bones',
    ]);
    await t.settle();
    expect(outcomes(t, where)).toContain('rejected');
    expect(t.state.objects['reliquary']?.state).toBe('locked');
  });

  it('with the key in hand, opening the reliquary works with no roll and completes the objective once', async () => {
    const { t } = table();
    await toGuardRoom(t);
    const lift = t.declare('Take the key from it', 'interact', ['bones']);
    await t.settle();
    t.rollManual(lift, 20);
    await t.settle();
    walk(t, [14, 3], [8, 3], [4, 5], [4, 6], SHRINE);
    t.declare('I study the clean strip of stone along the east wall.', 'search');
    await t.settle();
    t.declare('I press the worn square.', 'interact');
    await t.settle();
    walk(t, VAULT);
    const open = t.declare('Open the casket with the key.', 'interact', ['reliquary']);
    await t.settle();
    expect(t.state.adjudications[String(open)]?.check ?? null).toBeNull();
    expect(t.state.objects['reliquary']?.state).toBe('open');
    expect(t.state.objectivesCompleted).toEqual(['objective']);
    // Event 187: asked again, nothing changes and completion is not repeated.
    t.declare('Open the caskets', 'interact', ['reliquary']);
    await t.settle();
    expect(events(t, 'ObjectiveCompleted')).toHaveLength(1);
  });
});

describe('run 2 events 152 to 170: the same failed check is not rolled again', () => {
  it('"Look around again" after a failed look is refused a fresh roll', async () => {
    const provider = new ScriptedProvider();
    const { t } = table(provider);
    const look = {
      kind: 'request_check',
      check: {
        ability: 'wisdom',
        skill: 'perception',
        purpose: 'search',
        dc: 10,
        revealDc: true,
        successText: 'You take in every corner.',
        failureText: 'The gloom hides the corners.',
        permitted: [{ category: 'narrative-event' }],
        outcomes: { success: [], failure: [] },
      },
    };
    provider.adjudicateOnce.push(answer(look));
    const first = t.declare('Inspect the area', 'search');
    await t.settle();
    t.rollManual(first, 2);
    await t.settle();
    let note: readonly string[] | undefined;
    provider.adjudicateOnce.push(answer(look), (context) => {
      note = context.retry?.problems;
      return answer({ kind: 'resolve_without_roll', purpose: 'search', consequences: [] })();
    });
    const again = t.declare('Look around again.', 'search');
    await t.settle();
    expect(note?.join(' ')).toMatch(/rejected your answer: Repeats a settled check/);
    expect(t.state.adjudications[String(again)]).toMatchObject({ check: null });
  });
});

describe('questions never execute what they ask about', () => {
  it('"can I press the worn square?" leaves the door shut', async () => {
    const { t } = table();
    walk(t, [4, 6], SHRINE);
    t.declare('I study the clean strip of stone along the east wall.', 'search');
    await t.settle();
    t.declare('Can I press the worn square?', 'interact');
    await t.settle();
    expect(t.state.objects['stone-door']?.state).toBe('closed');
  });
});
