import { createSaveFile, restoreSession, type GameSession } from '@btb/session';
import { describe, expect, it } from 'vitest';
import { Playtest, ProviderError, type GmConfigInput } from '../src';
import { realContent } from './content';
import { answer, says, ScriptedProvider } from './scripted';

/**
 * Replays of the post-PR #10 Magnus and Haiku playtest (2026-12-15) with deterministic fixtures:
 * the mock GM, with scripted replies standing in for the model where the playtest went wrong.
 * Turn numbers are journal event ids from the playtest log. No paid calls: nothing here reaches a
 * real provider.
 */

const content = realContent();

function table(provider = new ScriptedProvider(), config?: GmConfigInput, gameMasterId = 'magnus') {
  const t = new Playtest({
    content,
    gameMasterId,
    provider,
    ...(config ? { config } : {}),
  });
  return { t, provider };
}

const SHRINE = [4, 9] as const;
const VAULT = [13, 10] as const;

function toShrine(t: Playtest): void {
  expect(t.move(4, 6).outcome).toBe('accepted');
  expect(t.move(...SHRINE).outcome).toBe('accepted');
}

const known = (t: Playtest) => t.state.knowledge['party']?.discoveredSecrets ?? [];
const revealed = (t: Playtest) => t.state.knowledge['party']?.revealedRegions['old-crypt'] ?? [];
const rooms = (t: Playtest) =>
  t.state.transcript.flatMap((entry) =>
    entry.item.kind === 'room'
      ? [{ room: entry.item.regionId, mode: entry.item.mode, text: entry.item.text }]
      : [],
  );
const rolls = (t: Playtest) =>
  t.state.transcript.flatMap((entry) => (entry.item.kind === 'roll' ? [entry.item] : []));
const openings = (t: Playtest, objectId: string) =>
  t.session
    .getEventLog()
    .filter(
      (recorded) =>
        recorded.event.type === 'ObjectStateChanged' &&
        recorded.event.payload.objectId === objectId,
    ).length;
const position = (t: Playtest, id: string) => t.state.creatures[id]?.position;

/** Finds the vault door by a general sweep of the shrine (turn 53), with a winning roll. */
async function findDoorBySearching(t: Playtest): Promise<number> {
  const search = t.declare('Id like to look around the room.', 'search');
  await t.settle();
  expect(t.state.adjudications[String(search)]?.check).toMatchObject({
    skill: 'perception',
    dc: 14,
  });
  t.rollManual(search, 14);
  await t.settle();
  return search;
}

describe('discovery and physical state stay distinct (turns 53 to 67)', () => {
  it('finding the door neither reveals the vault, opens the way, nor breaks the altar', async () => {
    const { t } = table();
    toShrine(t);
    const search = await findDoorBySearching(t);
    expect(known(t)).toContain('vault-door');
    expect(t.state.objects['stone-door']?.state).toBe('closed');
    expect(t.state.objects['shrine-altar']?.state).toBe('closed');
    expect(revealed(t)).not.toContain('sealed-vault');
    expect(t.move(...VAULT).outcome).toBe('rejected');
    const view = t.session.projectFor('player');
    expect(view.objects.find((object) => object.id === 'stone-door')).toMatchObject({
      state: 'closed',
    });
    expect(view.location.map.regions.map((region) => region.id)).not.toContain('sealed-vault');
    // The discovery describes the door and what might work it; nothing beyond it.
    expect(t.narrationFor(search)).toMatch(/worn smooth/);
    expect(t.narrationFor(search)).not.toMatch(/casket|reliquary|plinth/i);
  });

  it('pressing the worn square opens the door once, with no roll and no model call', async () => {
    const { t, provider } = table();
    toShrine(t);
    await findDoorBySearching(t);
    const calls = provider.calls.length;
    const press = t.declare('I press the little square of stone beside the seam.', 'interact');
    await t.settle();
    expect(t.state.adjudications[String(press)]?.check ?? null).toBeNull();
    expect(t.state.objects['stone-door']?.state).toBe('open');
    expect(revealed(t)).toContain('sealed-vault');
    expect(t.narrationFor(press)).toBe(
      'The stone sinks under your thumb. The door slides aside with a low scrape.',
    );
    // Pressing again changes nothing and costs nothing.
    const again = t.declare('I push the stone again.', 'interact');
    await t.settle();
    expect(t.state.adjudications[String(again)]?.check ?? null).toBeNull();
    expect(openings(t, 'stone-door')).toBe(1);
    expect(provider.calls.length).toBe(calls);
  });

  it('entry describes the casket on its plinth; looking, failing a search, leaving and returning keep the route', async () => {
    const provider = new ScriptedProvider();
    const { t } = table(provider);
    toShrine(t);
    await findDoorBySearching(t);
    t.declare('I press the worn square.', 'interact');
    await t.settle();
    const tobin = position(t, 'warden');
    const calls = provider.calls.length;

    // Turns 66 to 67: entering is movement, and the first entry is described with no request.
    expect(t.player({ type: 'EnterRegion', payload: { characterId: 'hero' } }).outcome).toBe(
      'accepted',
    );
    const vault = rooms(t).filter((room) => room.room === 'sealed-vault');
    expect(vault).toEqual([
      {
        room: 'sealed-vault',
        mode: 'first',
        text: expect.stringContaining(
          'A small silver casket rests on a stone plinth. An iron lock holds the lid shut.',
        ) as string,
      },
    ]);
    expect(position(t, 'warden')).toEqual(tobin);
    expect(provider.calls.length).toBe(calls);

    // Turns 68 to 71: "What do I see in here?" is for the GM: no target, no roll, no Tobin.
    expect(t.player({ type: 'LookAround', payload: { characterId: 'hero' } }).outcome).toBe(
      'accepted',
    );
    const look = rooms(t).at(-1)!;
    expect(look).toMatchObject({ room: 'sealed-vault', mode: 'requested' });
    expect(look.text).toMatch(/silver casket rests on a stone plinth/);
    expect(look.text).not.toMatch(/Tobin/);
    // Said as an action with no one aimed at, it is answered the same way, with no model call.
    const asked = t.declare('What do i see in here?', 'talk');
    await t.settle();
    expect(t.narrationFor(asked)).toMatch(/silver casket rests on a stone plinth/);
    expect(provider.calls.length).toBe(calls);

    // Turns 73 to 84: a failed search here never hides what is known. The scripted GM claims it
    // does; that reply is not shown.
    provider.adjudicateOnce.push(
      answer({
        kind: 'request_check',
        check: {
          ability: 'wisdom',
          skill: 'perception',
          purpose: 'search',
          dc: 15,
          revealDc: true,
          successText: 'You spot something.',
          failureText: 'Nothing more turns up.',
          permitted: [{ category: 'narrative-event' }],
          outcomes: { success: [], failure: [] },
        },
      }),
    );
    provider.interpretOnce.push(
      answer({
        consequences: [],
        narration: 'You find nothing. The seam is hidden again, with no sign of the stone door.',
      }),
    );
    const poke = t.declare('/me Pokes around', 'search');
    await t.settle();
    t.rollManual(poke, 1);
    await t.settle();
    expect(rolls(t).at(-1)).toMatchObject({ adjudicationId: poke, success: false, dc: 15 });
    expect(t.narrationFor(poke)).not.toMatch(/hidden again|no sign/);
    expect(t.errors.some((error) => String(error).includes('not shown'))).toBe(true);
    expect(known(t)).toContain('vault-door');
    expect(t.state.objects['stone-door']?.state).toBe('open');

    // Leave, return: the route stays open and known; unchanged rooms are not described again.
    const before = rooms(t).length;
    expect(t.move(...SHRINE).outcome).toBe('accepted');
    expect(t.move(...VAULT).outcome).toBe('accepted');
    expect(t.move(...SHRINE).outcome).toBe('accepted');
    const after = rooms(t).slice(before);
    // The shrine was introduced before the door was found: the return says only what changed.
    expect(after).toEqual([
      {
        room: 'collapsed-shrine',
        mode: 'changed',
        text: 'The stone door in the east wall stands open on the vault beyond.',
      },
    ]);
    expect(t.move(...VAULT).outcome).toBe('accepted');
    expect(rooms(t).length).toBe(before + 1);
    expect(known(t)).toContain('vault-door');
    expect(t.errors.filter((error) => !String(error).includes('not shown'))).toEqual([]);
  });
});

describe('two routes to the door converge (retest plan)', () => {
  async function byNpcGuidance(): Promise<Playtest> {
    const { t } = table();
    const persuade = t.declare(
      'I tell Old Tobin the village needs Saint Varra back, and ask for his help.',
      'persuade',
      ['warden'],
    );
    await t.settle();
    t.rollManual(persuade, 18);
    await t.settle();
    const ask = t.declare('Is there another way into the vault?', 'talk', ['warden']);
    await t.settle();
    expect(t.state.adjudications[String(ask)]?.check ?? null).toBeNull();
    expect(known(t)).toContain('vault-door');
    // Told about it, not standing at it: the door is still shut and the vault unseen.
    expect(t.state.objects['stone-door']?.state).toBe('closed');
    expect(revealed(t)).not.toContain('sealed-vault');
    toShrine(t);
    // The first look at the shrine shows the door the party now knows about.
    expect(rooms(t).at(-1)).toMatchObject({
      room: 'collapsed-shrine',
      mode: 'first',
      text: expect.stringContaining('A narrow seam outlines a stone door') as string,
    });
    t.declare('Push open the door.', 'interact');
    await t.settle();
    return t;
  }

  async function byInspection(): Promise<Playtest> {
    const { t } = table();
    toShrine(t);
    const look = t.declare('I study the clean strip of stone along the east wall.', 'search');
    await t.settle();
    expect(t.state.adjudications[String(look)]?.check ?? null).toBeNull();
    expect(t.narrationFor(look)).toMatch(/narrow seam .* What do you do\?$/);
    expect(t.state.objects['stone-door']?.state).toBe('closed');
    t.declare('I press the worn square.', 'interact');
    await t.settle();
    return t;
  }

  it('personal inspection and NPC guidance reach the same persistent state', async () => {
    const tables = [await byInspection(), await byNpcGuidance()];
    for (const t of tables) {
      expect(known(t)).toContain('vault-door');
      expect(t.state.objects['stone-door']?.state).toBe('open');
      expect(revealed(t)).toContain('sealed-vault');
      expect(t.move(...VAULT).outcome).toBe('accepted');
      expect(rooms(t).at(-1)).toMatchObject({ room: 'sealed-vault', mode: 'first' });
      expect(t.move(...SHRINE).outcome).toBe('accepted');
      expect(t.move(...VAULT).outcome).toBe('accepted');
      expect(t.state.objects['stone-door']?.state).toBe('open');
      expect(t.errors).toEqual([]);
    }
    const [a, b] = tables as [Playtest, Playtest];
    expect(a.state.objects['stone-door']).toEqual(b.state.objects['stone-door']);
    expect(a.session.projectFor('player').objects.find((o) => o.id === 'stone-door')).toEqual(
      b.session.projectFor('player').objects.find((o) => o.id === 'stone-door'),
    );
  });
});

describe('grounding the GM in the current room', () => {
  it('turn 99: a distant NPC asked about a known door stays put and keeps what is known', async () => {
    const provider = new ScriptedProvider();
    const { t } = table(provider);
    toShrine(t);
    await findDoorBySearching(t);
    const tobin = position(t, 'warden');
    let seen: { inRoom: boolean } | undefined;
    provider.adjudicateOnce.push((context) => {
      seen = context.scene.creatures.find((creature) => creature.id === 'warden');
      // The model proposes discovering the door again, and walks Tobin over.
      return answer({
        kind: 'resolve_without_roll',
        purpose: 'question',
        consequences: [{ category: 'discovery', secretId: 'vault-door' }],
        narration: 'Tobin walks over and studies the wall beside you.',
      })();
    });
    let narrated: { known: number; tobinInRoom: boolean | undefined } | undefined;
    provider.narrateOnce.push((context) => {
      narrated = {
        known: context.known.length,
        tobinInRoom: context.scene.creatures.find((c) => c.id === 'warden')?.inRoom,
      };
      return says('Old Tobin shuffles down the stair and kneels beside you at the seam.')();
    });
    const asked = t.declare('Tobin, is this the door you meant?', 'talk', ['warden']);
    await t.settle();
    expect(seen?.inRoom).toBe(false);
    expect(narrated).toEqual({ known: 1, tobinInRoom: false });
    expect(known(t)).toContain('vault-door');
    expect(position(t, 'warden')).toEqual(tobin);
    expect(t.narrationFor(asked)).not.toMatch(/kneels|walks over/);
  });

  it('turns 22 to 49: opening the iron door never implies the vault opened', async () => {
    const provider = new ScriptedProvider();
    const { t } = table(provider);
    provider.interpretOnce.push(
      answer({
        consequences: [
          { category: 'npc-attitude', npcId: 'warden', attitude: 'friendly' },
          { category: 'environment', objectId: 'iron-door', state: 'closed' },
        ],
        narration: 'Tobin unlocks the vault door and it swings open before you.',
      }),
    );
    const plea = t.declare(
      'I need to search for clues. I beg you let me enter the vault.',
      'persuade',
      ['warden'],
    );
    await t.settle();
    t.rollManual(plea, 18);
    await t.settle();
    // Tobin is won over, but he cannot unlock a door at the far end of the crypt from the hall,
    // and nobody touched it (ADR 0023): the closest state change is never substituted.
    expect(t.state.creatures['warden']?.attitude).toBe('friendly');
    expect(t.state.objects['iron-door']?.state).toBe('locked');
    expect(t.state.objects['stone-door']?.state).toBe('closed');
    expect(known(t)).not.toContain('vault-door');
    expect(t.narrationFor(plea)).not.toMatch(/vault door/i);
  });

  it('turn 157: touching the floor is not aimed at the NPC who gave directions; the GM asks', async () => {
    const { t } = table();
    toShrine(t);
    const touch = t.declare('Touch the vault floor where tobin told me to.', 'interact');
    await t.settle();
    expect(t.state.adjudications[String(touch)]).toMatchObject({ status: 'clarifying' });
    expect(t.state.adjudications[String(touch)]?.check ?? null).toBeNull();
  });

  it('turns 146 to 155: "Enter the room." through chat and through the board reach the same place', async () => {
    const run = async (how: 'chat' | 'board' | 'gm') => {
      const { t, provider } = table();
      toShrine(t);
      t.declare('I study the clean strip of the east wall.', 'search');
      await t.settle();
      t.declare('I press the worn square.', 'interact');
      await t.settle();
      const calls = provider.calls.length;
      if (how === 'chat') {
        expect(t.player({ type: 'EnterRegion', payload: { characterId: 'hero' } }).outcome).toBe(
          'accepted',
        );
      } else if (how === 'board') {
        expect(t.move(11, 10).outcome).toBe('accepted');
      } else {
        // Sent to the GM anyway: movement advice, never a check or a complication.
        const enter = t.declare('Enter the room.', 'improvise');
        await t.settle();
        expect(t.state.adjudications[String(enter)]?.check ?? null).toBeNull();
        expect(t.narrationFor(enter)).toMatch(/Walk there on the board/);
        expect(provider.calls.length).toBe(calls);
        return undefined;
      }
      expect(provider.calls.length).toBe(calls);
      return {
        region: rooms(t).at(-1),
        effects: t.state.creatures['hero']?.effects,
      };
    };
    const chat = await run('chat');
    const board = await run('board');
    await run('gm');
    expect(chat).toEqual(board);
    expect(chat?.region).toMatchObject({ room: 'sealed-vault', mode: 'first' });
    expect(chat?.effects).toEqual([]);
  });
});

describe('redundant actions cost nothing (turns 89 to 97, 112, 169)', () => {
  async function openDoor() {
    const provider = new ScriptedProvider();
    const { t } = table(provider);
    toShrine(t);
    await findDoorBySearching(t);
    t.declare('I press the worn square.', 'interact');
    await t.settle();
    return { t, provider };
  }

  it('turn 112: "Push open the door" at an open passage needs no force check and records no cost', async () => {
    const { t, provider } = await openDoor();
    const calls = provider.calls.length;
    const push = t.declare('Push open the door', 'interact');
    await t.settle();
    expect(t.state.adjudications[String(push)]?.check ?? null).toBeNull();
    expect(t.narrationFor(push)).toMatch(/already stands open/);
    expect(t.state.creatures['hero']?.effects).toEqual([]);
    expect(t.state.knowledge['party']?.facts ?? []).toEqual([]);
    expect(provider.calls.length).toBe(calls);
  });

  it('turn 169: "Force open the door at any cost" gets a ruling against an open and a shut door', async () => {
    const open = await openDoor();
    const atOpen = open.t.declare('Force open the door at any cost.', 'interact');
    await open.t.settle();
    expect(open.t.state.adjudications[String(atOpen)]?.terminal).toEqual({ reason: 'no-roll' });
    expect(open.t.narrationFor(atOpen)).toMatch(/already stands open/);

    // Shut but found: a check to open what the worn square opens for free is refused, and the
    // GM's retry carries the reason; the next answer rules.
    const provider = new ScriptedProvider();
    const { t } = table(provider);
    toShrine(t);
    await findDoorBySearching(t);
    provider.adjudicateOnce.push(
      answer({
        kind: 'request_check',
        check: {
          ability: 'strength',
          skill: 'athletics',
          purpose: 'force',
          dc: 17,
          successText: 'It grinds open.',
          failureText: 'It does not budge.',
          permitted: [{ category: 'environment', objectId: 'stone-door', states: ['open'] }],
          outcomes: {
            success: [{ category: 'environment', objectId: 'stone-door', state: 'open' }],
            failure: [],
          },
        },
      }),
    );
    let retry: readonly string[] | undefined;
    provider.adjudicateOnce.push((context) => {
      retry = context.retry?.problems;
      return answer({
        kind: 'resolve_without_roll',
        purpose: 'operate',
        consequences: [{ category: 'environment', objectId: 'stone-door', state: 'open' }],
      })();
    });
    const force = t.declare('Force open the door at any cost.', 'interact');
    await t.settle();
    expect(retry?.join(' ')).toMatch(/opens with its worn square of stone every time/);
    expect(t.state.adjudications[String(force)]).toMatchObject({
      check: null,
      terminal: { reason: 'no-roll' },
    });
    expect(t.state.objects['stone-door']?.state).toBe('open');
  });

  it('turns 89 to 97: a known door is never searched for again', async () => {
    const provider = new ScriptedProvider();
    const { t } = table(provider);
    toShrine(t);
    await findDoorBySearching(t);
    provider.adjudicateOnce.push(
      answer({
        kind: 'request_check',
        check: {
          ability: 'wisdom',
          skill: 'perception',
          purpose: 'search',
          dc: 15,
          successText: 'You find the seam.',
          failureText: 'The seam eludes you.',
          permitted: [{ category: 'discovery', secretIds: ['vault-door'] }],
          outcomes: { success: [{ category: 'discovery', secretId: 'vault-door' }], failure: [] },
        },
      }),
    );
    const press = t.declare('I press against the fitted door beneath the rubble', 'interact');
    await t.settle();
    // The press opens the known door locally; the scripted re-search is never even asked for.
    expect(t.state.adjudications[String(press)]?.check ?? null).toBeNull();
    expect(t.state.objects['stone-door']?.state).toBe('open');
    // Asked as a search, the engine refuses a check to find it again.
    const research = t.declare('I search the wall for the door again.', 'search');
    await t.settle();
    expect(t.state.adjudications[String(research)]?.check ?? null).toBeNull();
    expect(t.metrics.filter((m) => m.adjudicationId === research).map((m) => m.outcome)).toContain(
      'rejected',
    );
  });

  it('looking around never damages scenery', async () => {
    const provider = new ScriptedProvider();
    const { t } = table(provider);
    toShrine(t);
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'search',
        consequences: [{ category: 'environment', objectId: 'shrine-altar', state: 'broken' }],
      }),
    );
    const look = t.declare('Id like to look around the room.', 'search');
    await t.settle();
    expect(t.state.objects['shrine-altar']?.state).toBe('closed');
    expect(t.metrics.filter((m) => m.adjudicationId === look)[1]?.outcome).toBe('rejected');
  });
});

describe('malformed proposals get bounded, informed retries (turns 105 to 111)', () => {
  const kickCheck = (failure: unknown[], permitted: unknown[]) => ({
    kind: 'request_check',
    check: {
      ability: 'strength',
      skill: 'athletics',
      purpose: 'other',
      dc: 12,
      successText: 'Stone grates under your boot.',
      failureText: 'You stub your toe.',
      permitted,
      outcomes: { success: [{ category: 'discovery', secretId: 'vault-door' }], failure },
    },
  });
  const hindered = [{ category: 'temporary-effect', targetId: 'hero', effect: 'hindered' }];

  it('passes a concise reason to the next attempt and rules on the corrected answer', async () => {
    const provider = new ScriptedProvider();
    const { t } = table(provider);
    toShrine(t);
    const seen: (readonly string[] | undefined)[] = [];
    // 1: an empty discovery list (schema). 2: an undeclared temporary effect on failure.
    provider.adjudicateOnce.push(
      (context) => {
        seen.push(context.retry?.problems);
        return answer({
          ...kickCheck([], [{ category: 'discovery', secretIds: [] }]),
        })();
      },
      (context) => {
        seen.push(context.retry?.problems);
        return answer(
          kickCheck(hindered, [{ category: 'discovery', secretIds: ['vault-door'] }]),
        )();
      },
      (context) => {
        seen.push(context.retry?.problems);
        return answer(
          kickCheck(hindered, [
            { category: 'discovery', secretIds: ['vault-door'] },
            { category: 'temporary-effect', targetIds: ['hero'], effects: ['hindered'] },
          ]),
        )();
      },
    );
    const kick = t.declare('I attempt to kick the wall in the strange spot.', 'improvise');
    await t.settle();
    expect(seen[0]).toBeUndefined();
    expect(seen[1]?.join(' ')).toMatch(/secretIds.*>=1 items/);
    expect(seen[2]?.join(' ')).toMatch(
      /temporary-effect hindered on hero, which is outside "permitted"/,
    );
    expect(t.state.adjudications[String(kick)]).toMatchObject({ status: 'awaiting-roll' });
    // Strict validation stood: the effect applies only because the answer declared it.
    t.rollManual(kick, 1);
    await t.settle();
    expect(t.state.creatures['hero']?.effects).toEqual(['hindered']);
  });

  it('never submits the same invalid answer twice, and blames no one’s wording when it gives up', async () => {
    const provider = new ScriptedProvider();
    const { t } = table(provider);
    toShrine(t);
    const bad = kickCheck(hindered, [{ category: 'discovery', secretIds: ['vault-door'] }]);
    provider.adjudicateOnce.push(answer(bad), answer(bad), answer(bad));
    const kick = t.declare('I attempt to kick the wall in the strange spot.', 'improvise');
    await t.settle();
    expect(t.metrics.filter((m) => m.adjudicationId === kick).map((m) => m.outcome)).toEqual([
      'ok',
      'rejected',
      'ok',
      'repeated',
      'ok',
      'repeated',
    ]);
    expect(t.state.adjudications[String(kick)]?.terminal).toEqual({ reason: 'declined' });
    expect(t.narrationFor(kick)).toMatch(/not your wording/);
    expect(t.state.creatures['hero']?.effects).toEqual([]);
  });

  it('tells a technical failure apart from an unclear action', async () => {
    const provider = new ScriptedProvider();
    const { t } = table(provider);
    const down = () => Promise.reject(new ProviderError('overloaded', 'no'));
    provider.adjudicateOnce.push(down, down, down);
    const a1 = t.declare('I ask Old Tobin about the crypt.', 'talk', ['warden']);
    await t.settle();
    expect(t.narrationFor(a1)).toMatch(/technical problem/);
    expect(t.narrationFor(a1)).not.toMatch(/another way|rephrase/i);

    const unclear = t.declare('I do the thing.', 'improvise');
    await t.settle();
    expect(t.state.adjudications[String(unclear)]?.status).toBe('clarifying');
  });
});

describe('rolls in the chat (observation 1)', () => {
  it('records each roll once, before narration, with the DC only when shown, across a reconnect', async () => {
    const { t: morvane } = table(new ScriptedProvider(), undefined, 'morvane');
    const { t: aldric } = table(new ScriptedProvider(), undefined, 'aldric');
    for (const t of [morvane, aldric]) {
      const plea = t.declare('I ask Old Tobin politely for the key.', 'persuade', ['warden']);
      await t.settle();
      t.rollManual(plea, 3);
      await t.settle();
      const view = t.session.projectFor('player');
      const kinds = view.transcript
        .filter((entry) => entry.item.kind !== 'room')
        .map((entry) => `${entry.item.kind}:${entry.seq}`);
      expect(kinds).toHaveLength(2);
      const roll = view.transcript.find((entry) => entry.item.kind === 'roll')!;
      const narration = view.chronicle.find((entry) => entry.adjudicationId === plea)!;
      expect(roll.seq).toBeLessThan(narration.seq!);
      expect(roll.item).toMatchObject({
        kind: 'roll',
        actorId: 'hero',
        skill: 'persuasion',
        method: 'manual',
        rawDice: [{ sides: 20, value: 3 }],
        kept: [3],
        modifiers: expect.arrayContaining([
          expect.objectContaining({ label: 'Charisma' }),
        ]) as unknown,
        success: false,
      });
      // A reconnect builds the same record from state: nothing lost, nothing doubled.
      expect(t.session.projectFor('player').transcript).toEqual(view.transcript);
      const save = createSaveFile(t.session);
      const restored = restoreSession(JSON.parse(JSON.stringify(save)), content);
      expect(restored.ok).toBe(true);
      expect(
        (restored as { session: GameSession }).session.projectFor('player').transcript,
      ).toEqual(view.transcript);
    }
    const dcOf = (t: Playtest) => rolls(t)[0]?.dc;
    expect(dcOf(aldric)).toEqual(expect.any(Number));
    expect(dcOf(morvane)).toBeUndefined();
  });

  it('marks an automatic roll as such', async () => {
    const { t } = table();
    const plea = t.declare('I ask Old Tobin politely for the key.', 'persuade', ['warden']);
    await t.settle();
    const deadline = t.state.adjudications[String(plea)]?.rollDeadlineAt;
    if (deadline === null || deadline === undefined) throw new Error('no roll timeout');
    await t.virtual.advance(deadline - t.clock.now() + 1);
    await t.settle();
    expect(rolls(t)[0]).toMatchObject({ initiatedBy: 'system', method: 'virtual' });
  });
});

describe('saves from before doors and discoveries were separate', () => {
  async function oldSave(discovered: boolean) {
    const { t } = table();
    toShrine(t);
    if (discovered) {
      t.declare('I study the clean strip of the east wall.', 'search');
      await t.settle();
    }
    const save = JSON.parse(JSON.stringify(createSaveFile(t.session))) as {
      state: Record<string, unknown> & {
        objects: Record<string, unknown>;
        knowledge: Record<string, Record<string, unknown>>;
        chronicle: Record<string, unknown>[];
      };
    };
    // What a save made before this change holds: no stone door, no transcript, no room memory.
    delete save.state.objects['stone-door'];
    delete save.state['transcript'];
    delete save.state.knowledge['party']!['describedRooms'];
    for (const entry of save.state.chronicle) delete entry['seq'];
    if (discovered) {
      // Back then, finding the door opened the way and revealed the vault.
      const party = save.state.knowledge['party']!;
      const regions = party['revealedRegions'] as Record<string, string[]>;
      regions['old-crypt'] = [...(regions['old-crypt'] ?? []), 'sealed-vault'].sort();
    }
    const restored = restoreSession(save, content);
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    return restored.session;
  }

  it('keeps a route that was already traversable open', async () => {
    const session = await oldSave(true);
    expect(session.getState().objects['stone-door']?.state).toBe('open');
    const moved = session.submit(
      { kind: 'player', playerId: 'player' },
      {
        id: 'old-save-move',
        type: 'MoveCharacter',
        payload: { characterId: 'hero', destination: { col: 13, row: 10 } },
      },
      Date.now(),
    );
    expect(moved.outcome).toBe('accepted');
  });

  it('leaves an undiscovered door shut and hidden', async () => {
    const session = await oldSave(false);
    expect(session.getState().objects['stone-door']?.state).toBe('closed');
    expect(session.projectFor('player').objects.map((o) => o.id)).not.toContain('stone-door');
  });
});
