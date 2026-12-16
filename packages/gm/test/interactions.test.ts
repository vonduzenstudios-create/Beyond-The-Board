import { loadContent, type ContentBundle } from '@btb/content';
import { interactionRawContent } from '@btb/content/testing';
import { DIFFICULTY_DC_SHIFT } from '@btb/rules';
import { describe, expect, it } from 'vitest';
import {
  adjudicationContext,
  isNarrationSafe,
  localRuling,
  MockGmProvider,
  narrationSafe,
  Playtest,
} from '../src';
import { narrationContext, outcomeEvents } from '../src/narration';
import { GM_IDS, realContent } from './content';
import { answer, ScriptedProvider } from './scripted';

/**
 * ADR 0024 R3 through the GM: local recognition is an optimization only, any phrasing can reach the
 * same authored interaction through the GM, every GM profile commits the authored DC (adjusted
 * only by the campaign difficulty), and narration never sees what did not happen. Neutral fixture
 * content (`interactionAdventureData`).
 */
function fixture(): ContentBundle {
  const result = loadContent(interactionRawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

/** The fixture cave run by the five real GM profiles. */
function withRealGms(): ContentBundle {
  const real = realContent();
  const cave = fixture();
  return { ...cave, gameMasters: real.gameMasters, comparisonScenarios: real.comparisonScenarios };
}

function playtest(provider = new ScriptedProvider(), gameMasterId = 'alpha', content = fixture()) {
  return {
    provider,
    t: new Playtest({
      content,
      gameMasterId,
      adventureId: 'test-dungeon',
      characterIds: ['hero-1', 'hero-2'],
      provider,
    }),
  };
}

function committedDc(t: Playtest, adjudicationId: number): number | undefined {
  return t.state.adjudications[String(adjudicationId)]?.check?.dc;
}

describe('authored interactions through the GM (ADR 0024 R3)', () => {
  it('recognizes an obvious action locally: no model call, no roll, the authored text', async () => {
    const { t, provider } = playtest();
    const id = t.declare('I oil the winch.', 'interact', ['winch'], 'hero-1');
    await t.settle();
    expect(provider.calls).not.toContain('adjudicate');
    expect(t.state.adventureState['winch']?.value).toBe('freed');
    expect(t.state.interactionsSucceeded).toEqual(['oil-winch']);
    expect(t.narrationFor(id)).toBe('The oil soaks in and the winch turns freely.');
  });

  it('sends phrasing the words miss to the GM, who can cite the same interaction', async () => {
    const { t, provider } = playtest();
    provider.adjudicateOnce.push((context) => {
      // The GM sees the interaction as available, with no requirement or outcome attached.
      expect(context.scene.interactions.map((i) => i.id)).toContain('oil-winch');
      expect(JSON.stringify(context.scene.interactions)).not.toMatch(/requires|freed|broken/);
      return answer({
        kind: 'resolve_without_roll',
        purpose: 'operate',
        consequences: [],
        interactionId: 'oil-winch',
      })();
    });
    t.declare('I work a little grease into the rusty gears.', 'interact', ['winch'], 'hero-1');
    await t.settle();
    expect(provider.calls).toContain('adjudicate');
    expect(t.state.adventureState['winch']?.value).toBe('freed');
    expect(t.state.interactionsSucceeded).toEqual(['oil-winch']);
  });

  it('never refuses or performs anything on a question, or on words it does not know', async () => {
    const { t, provider } = playtest();
    t.declare('Could I oil the winch?', 'interact', ['winch'], 'hero-1');
    await t.settle();
    expect(provider.calls).toContain('adjudicate');
    expect(t.state.adventureState['winch']?.value).toBe('jammed');
    expect(t.state.interactionsSucceeded).toEqual([]);
  });

  it('asks for the authored check locally when the words name it, at the authored DC', async () => {
    const { t, provider } = playtest();
    const id = t.declare('I heave on the winch.', 'interact', ['winch'], 'hero-1');
    await t.settle();
    expect(provider.calls).not.toContain('adjudicate');
    expect(t.state.adjudications[String(id)]).toMatchObject({
      status: 'awaiting-roll',
      interactionId: 'force-winch',
      check: { ability: 'strength', skill: 'athletics', dc: 14, interpretation: 'committed' },
    });
    t.rollManual(id, 2);
    await t.settle();
    expect(t.state.adventureState['winch']?.value).toBe('broken');
    // The authored failure text is read; the success text is not.
    expect(t.narrationFor(id)).toContain('SECRET-FAILURE-TEXT');
    expect(t.narrationFor(id)).not.toContain('gives way');
  });

  it('turns a GM check that shadows an authored one into the authored check', async () => {
    const { t, provider } = playtest();
    provider.adjudicateOnce.push(
      answer({
        kind: 'request_check',
        check: {
          ability: 'dexterity',
          skill: 'sleight-of-hand',
          tool: 'thieves-tools',
          dc: 9,
          purpose: 'operate',
          advantage: 'none',
          revealDc: false,
          successText: 'It clicks.',
          failureText: 'It holds.',
          permitted: [{ category: 'environment', objectId: 'strongbox', states: ['closed'] }],
          outcomes: {
            success: [{ category: 'environment', objectId: 'strongbox', state: 'closed' }],
            failure: [],
          },
          interpretation: 'gm',
          preconditions: [],
        },
      }),
    );
    const id = t.declare(
      'I work the strongbox lock with a bent nail.',
      'interact',
      ['strongbox'],
      'hero-1',
    );
    await t.settle();
    const outcomes = t.metrics.filter((m) => m.adjudicationId === id).map((m) => m.outcome);
    expect(outcomes.slice(0, 2)).toEqual(['ok', 'rejected']);
    // The mock GM reads the rejection and commits the authored check by id.
    expect(t.state.adjudications[String(id)]?.interactionId).toBe('pick-strongbox');
    expect(committedDc(t, id)).toBe(15);
  });

  it("lets a different approach with the same skill stand at the GM's own DC", async () => {
    const { t, provider } = playtest();
    provider.adjudicateOnce.push(
      answer({
        kind: 'request_check',
        check: {
          ability: 'strength',
          skill: 'athletics',
          dc: 10,
          purpose: 'other',
          advantage: 'none',
          revealDc: false,
          successText: 'You haul yourself up onto the ledge.',
          failureText: 'You slip back down.',
          permitted: [{ category: 'narrative-event' }],
          outcomes: {
            success: [
              { category: 'narrative-event', text: 'You reach the ledge.', subjectIds: [] },
            ],
            failure: [],
          },
          interpretation: 'gm',
          preconditions: [],
        },
      }),
    );
    const id = t.declare(
      'I climb onto the winch to reach the ledge.',
      'improvise',
      ['winch'],
      'hero-1',
    );
    await t.settle();
    expect(t.state.adjudications[String(id)]).toMatchObject({
      status: 'awaiting-roll',
      interactionId: null,
      check: { dc: 10, skill: 'athletics' },
    });
    t.rollManual(id, 20);
    await t.settle();
    expect(t.state.adventureState['winch']?.value).toBe('jammed');
    expect(t.state.interactionsSucceeded).toEqual([]);
  });

  it('never performs an authored interaction the player only examines, discusses or negates', async () => {
    // Through the orchestrator with the real mock GM and every real GM profile: neither the local
    // rulings nor the mock may run an interaction for these, whatever the intent chosen.
    const content = withRealGms();
    const cases: [string, string[], string[]][] = [
      ['I inspect the winch for traces of oil.', ['winch'], ['search', 'interact']],
      ['I look around the winch for some oil.', ['winch'], ['search', 'interact']],
      ['I pick up my belongings beside the strongbox.', [], ['interact']],
      ['I pick up my belongings beside the strongbox.', ['strongbox'], ['interact']],
      ['I consider whether to force the winch.', ['winch'], ['interact', 'improvise']],
      ["I don't oil the winch.", ['winch'], ['interact']],
      ['I examine the winch.', ['winch'], ['search', 'interact']],
      ['I talk to the guard.', ['guard'], ['talk']],
      ['I look at the strongbox.', ['strongbox'], ['search', 'interact']],
      // Conditional or contingent: the GM reads the condition, nothing runs by itself.
      ['I oil the winch if the guard gives me permission.', ['winch'], ['interact']],
      ['Once the guard looks away, I pick the strongbox lock.', ['strongbox'], ['interact']],
      ['I heave on the winch when nobody is watching.', ['winch'], ['interact', 'improvise']],
      ['I bribe the guard as long as he is alone.', ['guard'], ['persuade', 'interact']],
      // The words name another object: the board target gives context, never overrides them.
      ['I oil the hinges on the nearby cabinet.', ['winch'], ['interact']],
      ['I pick the lock of the cellar door.', ['strongbox'], ['interact']],
    ];
    for (const gameMasterId of GM_IDS) {
      for (const [text, targets, types] of cases) {
        for (const type of types) {
          const t = new Playtest({
            content,
            gameMasterId,
            adventureId: 'test-dungeon',
            characterIds: ['hero-1', 'hero-2'],
            provider: new MockGmProvider(),
          });
          const id = t.declare(text, type as never, targets, 'hero-1');
          await t.settle();
          // Roll high on whatever check the GM chose: any authored success would show now.
          if (t.state.adjudications[String(id)]?.status === 'awaiting-roll') {
            t.rollManual(id, 20);
            await t.settle();
          }
          const where = `${gameMasterId}: ${type} "${text}"`;
          expect(t.state.adjudications[String(id)]?.interactionId, where).toBeNull();
          expect(t.state.interactionsSucceeded, where).toEqual([]);
          expect(t.state.adventureState['winch']?.value, where).toBe('jammed');
          expect(t.state.objects['strongbox']?.state ?? 'locked', where).toBe('locked');
          expect(t.state.creatures['guard']?.attitude, where).toBe('indifferent');
        }
      }
    }
  });

  it('never matches a conditional or explicitly different action in the local rulings', () => {
    for (const [text, targets] of [
      ['I oil the winch if the guard gives me permission.', ['winch']],
      ['Once the guard looks away, I pick the strongbox lock.', ['strongbox']],
      ['I oil the hinges on the nearby cabinet.', ['winch']],
      ['I pick the lock of the cellar door.', ['strongbox']],
      ['I bribe the guard as long as he is alone.', ['guard']],
    ] as const) {
      const { t } = playtest();
      const id = t.declare(text, 'interact', [...targets], 'hero-1');
      const record = t.state.adjudications[String(id)]!;
      expect(localRuling(t.session.world, t.state, record)?.rule, text).not.toBe('interaction');
    }
    // The plain forms still match, with the target selected and the words naming nothing else.
    for (const [text, targets] of [
      ['I oil it.', ['winch']],
      ['I oil the winch.', []],
    ] as const) {
      const fresh = playtest().t;
      const id = fresh.declare(text, 'interact', [...targets], 'hero-1');
      const record = fresh.state.adjudications[String(id)]!;
      expect(localRuling(fresh.session.world, fresh.state, record)?.rule, text).toBe('interaction');
    }
  });

  it('keeps plain shortcuts local, in natural phrasing', async () => {
    for (const [text, targets, interactionId] of [
      ['I oil the winch.', ['winch'], 'oil-winch'],
      ['Carefully, I heave on the crank.', [], 'force-winch'],
      ['I pick the lock on the strongbox.', [], 'pick-strongbox'],
      ["Let me try to pick the strongbox's lock.", ['strongbox'], 'pick-strongbox'],
      ['Bribe him with five silver.', ['guard'], 'bribe-guard'],
      ['I wrench it.', ['winch'], 'force-winch'],
    ] as const) {
      const { t, provider } = playtest();
      const id = t.declare(text, 'interact', [...targets], 'hero-1');
      await t.settle();
      expect(provider.calls, text).not.toContain('adjudicate');
      expect(t.state.adjudications[String(id)]?.interactionId, text).toBe(interactionId);
    }
  });

  it('every GM profile commits the authored DC, adjusted only by its campaign difficulty', async () => {
    const content = withRealGms();
    const seen: Record<string, number> = {};
    for (const gameMasterId of GM_IDS) {
      const profile = content.gameMasters.get(gameMasterId)!;
      const expected = 14 + DIFFICULTY_DC_SHIFT[profile.defaultCampaignSettings.difficulty];
      // A persona's rule of cool may not lower an authored DC.
      const provider = new ScriptedProvider();
      provider.adjudicateOnce.push(
        answer({
          kind: 'request_check',
          interactionId: 'force-winch',
          check: {
            ability: 'strength',
            skill: 'athletics',
            dc: expected - 3,
            purpose: 'force',
            advantage: 'none',
            revealDc: true,
            successText: 'Style wins.',
            failureText: 'Not this time.',
            permitted: [],
            outcomes: { success: [], failure: [] },
            interpretation: 'committed',
            preconditions: [],
          },
        }),
        answer({ kind: 'request_check', interactionId: 'force-winch' }),
      );
      const { t } = playtest(provider, gameMasterId, content);
      const viaGm = t.declare('I put my back into the crank.', 'interact', ['winch'], 'hero-1');
      await t.settle();
      const outcomes = t.metrics.filter((m) => m.adjudicationId === viaGm).map((m) => m.outcome);
      expect(outcomes.slice(0, 3)).toEqual(['ok', 'rejected', 'ok']);
      expect(committedDc(t, viaGm)).toBe(expected);
      seen[gameMasterId] = committedDc(t, viaGm)!;

      // And the same through local recognition, with no model call.
      const local = playtest(new ScriptedProvider(), gameMasterId, content);
      const id = local.t.declare('I heave on the winch.', 'interact', ['winch'], 'hero-1');
      await local.t.settle();
      expect(local.provider.calls).not.toContain('adjudicate');
      expect(committedDc(local.t, id)).toBe(expected);
    }
    // Normal-difficulty personas agree exactly, whatever their rule of cool.
    expect(seen).toEqual({ magnus: 14, seraphina: 14, aldric: 14, grimble: 14, morvane: 16 });
  });

  it('keeps interactions out of narration-safe contexts and paths', async () => {
    const { t, provider } = playtest();
    provider.adjudicateOnce.push((context) => {
      expect(isNarrationSafe(context)).toBe(false);
      return answer({
        kind: 'resolve_without_roll',
        purpose: 'operate',
        consequences: [],
        interactionId: 'oil-winch',
        narration: 'CANARY-COMBINED-NARRATION',
      })();
    });
    const id = t.declare('I treat the gears kindly.', 'interact', ['winch'], 'hero-1');
    await t.settle();
    expect(t.state.adventureState['winch']?.value).toBe('freed');
    // Path D is not taken while the context lists interactions: narration is written separately.
    expect(t.narrationFor(id)).not.toBe('CANARY-COMBINED-NARRATION');
    expect(provider.calls).toContain('narrate');

    // The adjudication context lists only what is available: no hidden stone, no other room.
    const record = t.state.adjudications[String(id)]!;
    const { context } = adjudicationContext(t.session.world, t.state, record, 1, 'C');
    expect(context.scene.interactions.map((i) => i.id)).toEqual(['pick-strongbox', 'bribe-guard']);
    // A narration-safe interpretation context carries none at all.
    const safe = narrationSafe({
      ...context,
      stage: 'interpretation',
      check: {
        ability: 'strength',
        dc: 10,
        purpose: 'other',
        advantage: 'none',
        revealDc: false,
        successText: 'Yes.',
        failureText: 'No.',
        permitted: [],
        outcomes: { success: [], failure: [] },
        interpretation: 'gm',
        preconditions: [],
      },
      roll: {
        total: 12,
        success: true,
        margin: 2,
        kept: [10],
        method: 'virtual',
        initiatedBy: 'player',
      },
    });
    expect(safe.scene.interactions).toEqual([]);
  });

  it('gives narration the authored text of the result that happened, and nothing else', async () => {
    const { t } = playtest();
    const id = t.declare('I heave on the winch.', 'interact', ['winch'], 'hero-1');
    await t.settle();
    t.rollManual(id, 20);
    await t.settle();
    const record = t.state.adjudications[String(id)]!;
    const context = narrationContext(
      t.session.world,
      t.state,
      record,
      outcomeEvents(t.session.getEventLog(), id),
    );
    expect(context.interactionText).toBe('The winch groans and gives way.');
    const seen = JSON.stringify(context);
    for (const canary of ['SECRET-FAILURE-TEXT', 'broken', 'requires', 'oil-winch']) {
      expect(seen).not.toContain(canary);
    }
    expect(context.check).toMatchObject({ successText: 'Success: Force the jammed winch.' });
  });
});
