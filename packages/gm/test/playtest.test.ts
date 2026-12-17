import { describe, expect, it } from 'vitest';
import {
  adjudicationContext,
  mockAdjudicate,
  MockGmProvider,
  Playtest,
  type GmConfigInput,
} from '../src';
import { GM_IDS, realContent } from './content';

const content = realContent();

function table(gameMasterId = 'magnus', config?: GmConfigInput): Playtest {
  return new Playtest({
    content,
    gameMasterId,
    provider: new MockGmProvider(),
    ...(config ? { config } : {}),
  });
}

describe('situational improvisation in free play', () => {
  it('asks for missing means and only records supported, intentional outcomes', () => {
    const t = table('aldric');
    const id = t.declare('I pour oil on the floor and light it.', 'improvise');
    const { context } = adjudicationContext(
      t.session.world,
      t.state,
      t.state.adjudications[String(id)]!,
      1,
      'A',
    );
    const tryAction = (text: string, gear: string[], name = 'Hall', past = '') =>
      mockAdjudicate({
        ...context,
        actor: { ...context.actor, startingSupplies: gear },
        intent: { ...context.intent, text },
        scene: { ...context.scene, room: { id: 'hall', name, description: 'A stone floor.' } },
        known: past
          ? [
              {
                kind: 'fact',
                title: 'narrative-event',
                text: past,
                subjectIds: [],
                knownBy: 'party',
              },
            ]
          : [],
      });
    const supplies = ['oil', 'tinderbox'];
    const pour = 'I splash some lamp oil across the stones, then ignite it.';
    expect(tryAction(pour, [])).toMatchObject({
      kind: 'ask_clarification',
      question: 'Where are you getting the oil?',
    });
    expect(tryAction(pour, ['oil'])).toMatchObject({
      kind: 'ask_clarification',
      question: 'What will you use to ignite it?',
    });
    for (const name of ['Gallery', 'Forge']) {
      const fact =
        'Lamp oil caught fire on the floor in the ' + name + '. Smoke rose from the spill.';
      expect(tryAction(pour, supplies, name)).toMatchObject({
        kind: 'resolve_without_roll',
        consequences: [{ category: 'narrative-event', text: fact }],
      });
      expect(tryAction(pour, supplies, name, fact)).toMatchObject({ kind: 'ask_clarification' });
    }
    for (const text of [
      'If I pour oil on the floor and ignite it, what happens?',
      'I pour oil on the floor and try to light it.',
      'I spill oil on the ground and light a match.',
      'I do not pour oil on the boards and light it.',
    ]) {
      expect(JSON.stringify(tryAction(text, supplies))).not.toContain('oil caught fire');
    }
  });
});

describe('the playtest scenario with the mock GM', () => {
  it('persuading the warden gets his key, and asking again reveals the vault (path C)', async () => {
    const t = table('magnus');
    const a1 = t.declare(
      'I tell Old Tobin the village needs Saint Varra back, and ask for his help.',
      'persuade',
      ['warden'],
    );
    await t.settle();
    expect(t.state.adjudications[String(a1)]).toMatchObject({
      status: 'awaiting-roll',
      check: { skill: 'persuasion', interpretation: 'gm' },
    });
    t.rollManual(a1, 18);
    await t.settle();
    expect(t.state.creatures['warden']?.attitude).toBe('friendly');
    // He hands the key over; that unlocks nothing by itself (ADR 0023).
    expect(t.state.keys?.['iron-door']).toEqual(['hero']);
    expect(t.state.objects['iron-door']?.state).toBe('locked');
    // One thing at a time: the key now, the secret when asked again.
    expect(t.state.knowledge['party']?.discoveredSecrets ?? []).not.toContain('vault-door');
    expect(t.state.attention).toBeNull();
    // The roll shows once, as an engine entry in the transcript, not in the narration.
    expect(t.state.transcript.find((e) => e.item.kind === 'roll')?.item).toMatchObject({
      adjudicationId: a1,
      skill: 'persuasion',
      total: 22,
      success: true,
    });
    expect(t.narrationFor(a1)).not.toContain('22');
    expect(t.metrics.map((m) => `${m.stage}:${m.outcome}`)).toEqual([
      'adjudication:ok',
      'interpret-and-narrate:ok',
    ]);

    const a2 = t.declare('I ask Tobin whether there is another way into the vault.', 'persuade', [
      'warden',
    ]);
    await t.settle();
    expect(t.state.adjudications[String(a2)]?.check ?? null).toBeNull();
    expect(t.state.knowledge['party']?.discoveredSecrets).toContain('vault-door');
    expect(t.errors).toEqual([]);
  });

  it('can be won by searching the shrine and forcing the reliquary', async () => {
    const t = table('grimble');
    expect(t.move(4, 6).outcome).toBe('accepted');
    expect(t.move(4, 9).outcome).toBe('accepted');
    const search = t.declare(
      'I run my hands along the clean wall looking for a hidden door.',
      'search',
    );
    await t.settle();
    // Inspecting the authored telltale finds the door with no roll; it stays shut.
    expect(t.state.adjudications[String(search)]?.check ?? null).toBeNull();
    expect(t.state.knowledge['party']?.discoveredSecrets).toContain('vault-door');
    expect(t.state.objects['stone-door']?.state).toBe('closed');
    expect(t.move(13, 10).outcome).toBe('rejected');
    const press = t.declare('I press the worn square of stone.', 'interact');
    await t.settle();
    expect(t.state.adjudications[String(press)]?.check ?? null).toBeNull();
    expect(t.state.objects['stone-door']?.state).toBe('open');
    expect(t.move(13, 10).outcome).toBe('accepted');
    const force = t.declare('I force the reliquary lid open with my crowbar.', 'interact', [
      'reliquary',
    ]);
    await t.settle();
    expect(t.state.adjudications[String(force)]?.check).toMatchObject({
      skill: 'athletics',
      dc: 16,
    });
    t.rollManual(force, 20);
    await t.settle();
    expect(t.state.objects['reliquary']?.state).toBe('broken');
    expect(t.session.projectFor('player').objectives).toMatchObject([
      { id: 'objective', complete: true },
    ]);
    expect(t.narrationFor(force)).toMatch(/shiny/i);
  });

  it('gives each of the five GMs a different voice for the same action and roll', async () => {
    const texts = new Map<string, string>();
    const dcs = new Map<string, number | undefined>();
    for (const gm of GM_IDS) {
      const t = table(gm);
      const a1 = t.declare('I ask Old Tobin politely for the key.', 'persuade', ['warden']);
      await t.settle();
      t.rollManual(a1, 15);
      await t.settle();
      texts.set(gm, t.narrationFor(a1) ?? '');
      const roll = t.state.transcript.find((e) => e.item.kind === 'roll')?.item;
      dcs.set(gm, roll?.kind === 'roll' ? roll.dc : undefined);
    }
    expect(new Set(texts.values()).size).toBe(5);
    // Aldric always shows the DC; Morvane never does. The table shows it with the roll.
    expect(dcs.get('aldric')).toEqual(expect.any(Number));
    expect(dcs.get('morvane')).toBeUndefined();
    expect(texts.get('morvane')).not.toMatch(/DC/);
  });

  it('asks once for clarification, then rules on the answer', async () => {
    const t = table('seraphina');
    const a1 = t.declare('I do the thing.', 'improvise');
    await t.settle();
    expect(t.state.adjudications[String(a1)]?.status).toBe('clarifying');
    t.answer(a1, 'I sing an old hymn to steady my nerves.');
    await t.settle();
    expect(t.state.adjudications[String(a1)]?.check?.skill).toBe('performance');
  });

  it('tells you a locked door is locked and how it might open, without a roll', async () => {
    const t = table('aldric');
    t.move(8, 3);
    t.move(15, 3);
    const a1 = t.declare('I open the iron door.', 'interact', ['iron-door']);
    await t.settle();
    expect(t.state.adjudications[String(a1)]?.terminal).toEqual({ reason: 'declined' });
    expect(t.narrationFor(a1)).toMatch(/Sleight of Hand/);
  });

  it('keeps combat out: most GMs decline, Morvane rules on it harshly', async () => {
    const aldric = table('aldric');
    const a1 = aldric.declare('I punch Old Tobin and take his keys.', 'improvise', ['warden']);
    await aldric.settle();
    expect(aldric.narrationFor(a1)).toMatch(/Attack rules are not in play/);

    const morvane = table('morvane');
    const b1 = morvane.declare('I punch Old Tobin and take his keys.', 'improvise', ['warden']);
    await morvane.settle();
    expect(morvane.state.adjudications[String(b1)]?.check?.skill).toBe('athletics');
    morvane.rollManual(b1, 2);
    await morvane.settle();
    expect(morvane.state.creatures['hero']?.effects).toContain('hindered');
    expect(morvane.state.creatures['warden']?.attitude).toBe('hostile');
  });

  it('keeps playing in the changed world: a friendly warden answers without a roll', async () => {
    const t = table('seraphina');
    const a1 = t.declare('I tell Tobin I honour Saint Varra and need his help.', 'persuade', [
      'warden',
    ]);
    await t.settle();
    t.rollManual(a1, 20);
    await t.settle();
    const a2 = t.declare('I ask Tobin what else he knows.', 'persuade', ['warden']);
    await t.settle();
    const record = t.state.adjudications[String(a2)];
    expect(record?.check).toBeNull();
    expect(t.state.creatures['warden']?.memory.length).toBeGreaterThan(0);
  });
});
