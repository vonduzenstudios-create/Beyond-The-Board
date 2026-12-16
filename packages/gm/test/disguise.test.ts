import { loadContent, type ContentBundle } from '@btb/content';
import { disguiseRawContent } from '@btb/content/testing';
import { describe, expect, it } from 'vitest';
import {
  deterministicSummary,
  groundingProblem,
  isNarrationSafe,
  narrationSafe,
  Playtest,
  PLAYTEST_PLAYER,
  type AdjudicationContext,
  type InterpretationContext,
  type NarrationContext,
  type NarrationStream,
  type ProviderAnswer,
} from '../src';
import { GM_IDS, realContent } from './content';
import { answer, says, ScriptedProvider } from './scripted';

/**
 * ADR 0024 R5 through the orchestrator with the mock GM and all five real GM profiles: the GM
 * rules knowing what the "weathered statue" really is, while every narrating call, and every line
 * the table reads, knows only the disguise until the party finds the secret. Neutral fixture
 * (`disguiseAdventureData`) with canaries in every true detail.
 */
function content(): ContentBundle {
  const result = loadContent(disguiseRawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  const real = realContent();
  return {
    ...result.bundle,
    gameMasters: real.gameMasters,
    comparisonScenarios: real.comparisonScenarios,
  };
}

const TRUTH = /CANARY-WATCHER|Stone Watcher|stone-watcher|trueName|trueDescription/;

/** The mock GM, recording every ruling context and every context a narrating call receives. */
class Recording extends ScriptedProvider {
  readonly ruled: AdjudicationContext[] = [];
  readonly narrated: unknown[] = [];
  override adjudicate(context: AdjudicationContext): Promise<ProviderAnswer> {
    this.ruled.push(context);
    return super.adjudicate(context);
  }
  override narrate(context: NarrationContext): NarrationStream {
    this.narrated.push(context);
    return super.narrate(context);
  }
  override interpretAndNarrate(context: InterpretationContext): Promise<ProviderAnswer> {
    this.narrated.push(context);
    return super.interpretAndNarrate(context);
  }
}

/** A playtest with hero-1 in the den, beside the figure. */
function inTheDen(gameMasterId: string, bundle = content()) {
  const provider = new Recording();
  const t = new Playtest({
    content: bundle,
    gameMasterId,
    adventureId: 'test-dungeon',
    characterIds: ['hero-1', 'hero-2'],
    provider,
  });
  for (const [col, row] of [
    [5, 2],
    [8, 1],
  ] as const) {
    const moved = t.move(col, row, 'hero-1');
    if (moved.outcome !== 'accepted') throw new Error(JSON.stringify(moved));
  }
  return { t, provider };
}

const figureIn = (context: AdjudicationContext) =>
  context.scene.creatures.find((creature) => creature.id === 'figure');

describe('disguised creatures through the GM (ADR 0024 R5)', () => {
  it('rules knowing the truth, and narrates only the disguise, under every GM', async () => {
    const bundle = content();
    for (const gameMasterId of GM_IDS) {
      const { t, provider } = inTheDen(gameMasterId, bundle);
      const id = t.declare('I knock on the statue and listen.', 'interact', ['figure'], 'hero-1');
      await t.settle();
      const ruled = provider.ruled.at(-1)!;
      expect(figureIn(ruled), gameMasterId).toMatchObject({
        name: 'Weathered statue',
        description: 'A weathered statue of a kneeling knight, moss in its joints.',
        disguise: {
          trueName: 'Stone Watcher',
          trueDescription: 'CANARY-WATCHER-LOOKS: grey stone that breathes, eyes like wet flint.',
          revealedBy: 'figure-alive',
        },
      });
      // A context that knows the truth never writes narration itself, and a narration-safe copy
      // keeps only the disguise.
      expect(isNarrationSafe(ruled), gameMasterId).toBe(false);
      for (const context of provider.narrated) {
        expect(JSON.stringify(context), gameMasterId).not.toMatch(TRUTH);
      }
      expect(t.narrationFor(id) ?? '', gameMasterId).not.toMatch(TRUTH);
    }
  });

  it('strips the truth from a narration-safe context', async () => {
    const { t, provider } = inTheDen(GM_IDS[0]);
    t.declare('I knock on the statue and listen.', 'interact', ['figure'], 'hero-1');
    await t.settle();
    const ruled = provider.ruled.at(-1)!;
    const safe = narrationSafe({
      ...ruled,
      stage: 'interpretation',
      check: { permitted: [] },
    } as unknown as InterpretationContext);
    expect(JSON.stringify(safe.scene)).not.toMatch(TRUTH);
    expect(safe.scene.creatures.find((c) => c.id === 'figure')?.name).toBe('Weathered statue');
  });

  it('keeps prose that names the truth from the table until the party knows it', async () => {
    const { t, provider } = inTheDen(GM_IDS[0]);
    provider.adjudicateOnce.push(
      answer({ kind: 'resolve_without_roll', purpose: 'other', consequences: [] }),
    );
    provider.narrateOnce.push(says('The Stone Watcher turns its head and stares at you.'));
    const id = t.declare('I wave at the statue.', 'interact', ['figure'], 'hero-1');
    await t.settle();
    // The ungrounded line is not shown; the table hears a narration built from the facts.
    expect(t.narrationFor(id) ?? '').not.toMatch(TRUTH);

    const record = t.state.adjudications[String(id)]!;
    const problem = (text: string) => groundingProblem(t.session.world, t.state, record, text);
    expect(problem('The stone watcher does not move.')).toMatch(/really is/);
    expect(problem('The weathered statue kneels, silent, moss in its joints.')).toBeUndefined();
  });

  it('describes the creature anew in the narration of the turn it is seen through', async () => {
    const { t, provider } = inTheDen(GM_IDS[0]);
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'search',
        consequences: [{ category: 'discovery', secretId: 'figure-alive', knownBy: 'party' }],
      }),
    );
    const id = t.declare('I study the statue for a long while.', 'search', ['figure'], 'hero-1');
    await t.settle();
    expect(t.state.knowledge['party']?.discoveredSecrets).toContain('figure-alive');
    const narrated = provider.narrated.at(-1) as NarrationContext;
    expect(narrated.scene.creatures.find((c) => c.id === 'figure')).toMatchObject({
      name: 'Stone Watcher',
      description: 'CANARY-WATCHER-LOOKS: grey stone that breathes, eyes like wet flint.',
    });
    const record = t.state.adjudications[String(id)]!;
    expect(
      groundingProblem(t.session.world, t.state, record, 'The Stone Watcher rises.'),
    ).toBeUndefined();
    // The GM's next ruling has nothing left to hide.
    t.declare('I step back from it.', 'interact', ['figure'], 'hero-1');
    await t.settle();
    expect(figureIn(provider.ruled.at(-1)!)?.disguise).toBeUndefined();
    expect(figureIn(provider.ruled.at(-1)!)?.name).toBe('Stone Watcher');
  });

  it('lets a private narration name what only its listener has seen through', async () => {
    const { t, provider } = inTheDen(GM_IDS[0]);
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'search',
        consequences: [
          { category: 'discovery', secretId: 'figure-alive', knownBy: 'actor', private: true },
        ],
      }),
    );
    const id = t.declare('Quietly, I study the statue.', 'search', ['figure'], 'hero-1');
    await t.settle();
    const record = t.state.adjudications[String(id)]!;
    const line = 'You realise the statue is a Stone Watcher.';
    expect(
      groundingProblem(t.session.world, t.state, record, line, [], {
        kind: 'character',
        characterId: 'hero-1',
      }),
    ).toBeUndefined();
    expect(groundingProblem(t.session.world, t.state, record, line)).toMatch(/really is/);
  });

  describe('attitude stays hidden with the disguise (review of PR 36)', () => {
    const calm = (consequences: unknown[] = [], purpose = 'converse') =>
      answer({
        kind: 'resolve_without_roll',
        purpose,
        consequences: [
          { category: 'npc-attitude', npcId: 'figure', attitude: 'indifferent' },
          ...consequences,
        ],
      });
    const ATTITUDE = /hostile|indifferent|"attitude"/;
    const figureInNarration = (context: unknown) =>
      (context as NarrationContext).scene.creatures.find((creature) => creature.id === 'figure');

    it('never gives a narrating call, the fallback or the table the change while it holds', async () => {
      for (const gameMasterId of GM_IDS) {
        const { t, provider } = inTheDen(gameMasterId);
        provider.adjudicateOnce.push(calm());
        const id = t.declare('I speak softly to the statue.', 'talk', ['figure'], 'hero-1');
        await t.settle();
        expect(t.state.creatures['figure']?.attitude, gameMasterId).toBe('indifferent');
        const narrated = provider.narrated.at(-1) as NarrationContext;
        expect(
          narrated.outcomes.map((o) => o.kind),
          gameMasterId,
        ).not.toContain('attitude');
        expect(figureInNarration(narrated)?.attitude, gameMasterId).toBeUndefined();
        for (const context of provider.narrated) {
          expect(JSON.stringify(context), gameMasterId).not.toMatch(ATTITUDE);
        }
        expect(deterministicSummary(narrated), gameMasterId).not.toMatch(/hostile|indifferent/);
        expect(t.narrationFor(id) ?? '', gameMasterId).not.toMatch(/hostile|indifferent/);
      }
    });

    it('keeps it out of the fallback narration too', async () => {
      const { t, provider } = inTheDen(GM_IDS[0]);
      provider.adjudicateOnce.push(calm());
      provider.narrateOnce.push(says('The Stone Watcher glares.'));
      const id = t.declare('I speak softly to the statue.', 'talk', ['figure'], 'hero-1');
      await t.settle();
      const shown = t.narrationFor(id) ?? '';
      expect(shown).not.toMatch(TRUTH);
      expect(shown).not.toMatch(/hostile|indifferent|attitude/i);
    });

    it('narrates later changes normally once the party has seen through it', async () => {
      const { t, provider } = inTheDen(GM_IDS[0]);
      provider.adjudicateOnce.push(
        answer({
          kind: 'resolve_without_roll',
          purpose: 'search',
          consequences: [{ category: 'discovery', secretId: 'figure-alive', knownBy: 'party' }],
        }),
      );
      t.declare('I study the statue.', 'search', ['figure'], 'hero-1');
      await t.settle();
      provider.adjudicateOnce.push(calm());
      t.declare('Easy now, I mean you no harm.', 'talk', ['figure'], 'hero-1');
      await t.settle();
      const narrated = provider.narrated.at(-1) as NarrationContext;
      expect(narrated.outcomes).toContainEqual(
        expect.objectContaining({ kind: 'attitude', name: 'Stone Watcher', to: 'indifferent' }),
      );
      expect(figureInNarration(narrated)?.attitude).toBe('indifferent');
    });

    it('shows it only in a private narration to the character who saw through it', async () => {
      const { t, provider } = inTheDen(GM_IDS[0]);
      // hero-1 alone sees through it, in a private search.
      provider.adjudicateOnce.push(
        answer({
          kind: 'resolve_without_roll',
          purpose: 'search',
          consequences: [
            { category: 'discovery', secretId: 'figure-alive', knownBy: 'actor', private: true },
          ],
        }),
      );
      t.declare('Quietly, I study the statue.', 'search', ['figure'], 'hero-1');
      await t.settle();
      expect(t.state.knowledge['character:hero-1']?.discoveredSecrets).toContain('figure-alive');

      // A change the whole table hears stays hidden: the party is still fooled.
      provider.adjudicateOnce.push(calm());
      t.declare('I speak softly to it.', 'talk', ['figure'], 'hero-1');
      await t.settle();
      const table = provider.narrated.at(-1) as NarrationContext;
      expect(table.audience).toEqual({ kind: 'party' });
      expect(JSON.stringify(table)).not.toMatch(/"attitude"|hostile|indifferent|Stone Watcher/);

      // A private turn for hero-1 alone may say it: its listener already knows what it is.
      provider.adjudicateOnce.push(
        answer({
          kind: 'resolve_without_roll',
          purpose: 'converse',
          consequences: [
            { category: 'npc-attitude', npcId: 'figure', attitude: 'friendly' },
            {
              category: 'narrative-event',
              subjectIds: ['figure'],
              text: 'It answered hero-1 in a whisper of grinding stone.',
              knownBy: 'actor',
              private: true,
            },
          ],
        }),
      );
      t.declare('I whisper to it that I know what it is.', 'talk', ['figure'], 'hero-1');
      await t.settle();
      const own = provider.narrated.at(-1) as NarrationContext;
      expect(own.audience).toEqual({ kind: 'character', characterId: 'hero-1' });
      expect(own.outcomes).toContainEqual(
        expect.objectContaining({ kind: 'attitude', name: 'Stone Watcher', to: 'friendly' }),
      );
      expect(figureInNarration(own)?.attitude).toBe('friendly');
    });

    it('interprets a check on its attitude alone, and narrates it from a safe context', async () => {
      const { t, provider } = inTheDen(GM_IDS[0]);
      provider.adjudicateOnce.push(
        answer({
          kind: 'request_check',
          check: {
            ability: 'charisma',
            skill: 'persuasion',
            dc: 10,
            purpose: 'converse',
            successText: 'It works.',
            failureText: 'It does not.',
            permitted: [{ category: 'npc-attitude', npcId: 'figure', maxSteps: 1 }],
            outcomes: { success: [], failure: [] },
            interpretation: 'gm',
            preconditions: [],
          },
        }),
      );
      const id = t.declare('I try to win the statue over.', 'persuade', ['figure'], 'hero-1');
      await t.settle();
      if (t.state.adjudications[String(id)]?.status === 'awaiting-roll') {
        t.rollManual(id, 20);
        await t.settle();
      }
      expect(provider.calls).toContain('interpret');
      expect(provider.calls).not.toContain('interpretAndNarrate');
      for (const context of provider.narrated) {
        expect(JSON.stringify(context)).not.toMatch(ATTITUDE);
      }
    });

    it('drops the attitude from a narration-safe copy of the ruling context', async () => {
      const { t, provider } = inTheDen(GM_IDS[0]);
      t.declare('I knock on the statue and listen.', 'interact', ['figure'], 'hero-1');
      await t.settle();
      const ruled = provider.ruled.at(-1)!;
      expect(figureIn(ruled)?.attitude).toBe('hostile'); // the GM keeps the truth
      const safe = narrationSafe({
        ...ruled,
        stage: 'interpretation',
        check: { permitted: [] },
      } as unknown as InterpretationContext);
      expect(safe.scene.creatures.find((c) => c.id === 'figure')?.attitude).toBeUndefined();
    });
  });

  describe('check prose names the truth (second review of PR 36)', () => {
    /** A check the GM may well write: its texts name what the statue really is. */
    const telling = (interpretation: 'committed' | 'gm', permitted: unknown[] = []) =>
      answer({
        kind: 'request_check',
        check: {
          ability: 'wisdom',
          skill: 'perception',
          dc: 10,
          purpose: 'search',
          successText: 'You realise the Stone Watcher is watching you back.',
          failureText: 'The Stone Watcher keeps perfectly still.',
          permitted,
          outcomes: { success: [], failure: [] },
          interpretation,
          preconditions: [],
        },
      });
    const reveal = [{ category: 'discovery', secretIds: ['figure-alive'] }];

    async function rolled(
      t: ReturnType<typeof inTheDen>['t'],
      text: string,
      value = 20,
    ): Promise<number> {
      const id = t.declare(text, 'search', ['figure'], 'hero-1');
      await t.settle();
      expect(t.state.adjudications[String(id)]?.status).toBe('awaiting-roll');
      t.rollManual(id, value);
      await t.settle();
      return id;
    }

    it('keeps it from the narration, the fallback and the table while the disguise holds', async () => {
      for (const value of [20, 1]) {
        const { t, provider } = inTheDen(GM_IDS[0]);
        provider.adjudicateOnce.push(telling('committed'));
        // The narrator answers with the very name grounding refuses: the fallback is shown.
        provider.narrateOnce.push(says('The Stone Watcher stirs.'));
        const id = await rolled(t, 'I look the statue over.', value);
        const narrated = provider.narrated.at(-1) as NarrationContext;
        expect(JSON.stringify(narrated), String(value)).not.toMatch(TRUTH);
        expect(narrated.check?.successText).toBe('It works.');
        expect(deterministicSummary(narrated)).not.toMatch(TRUTH);
        expect(t.narrationFor(id) ?? '', String(value)).not.toMatch(TRUTH);
        expect(JSON.stringify(t.session.projectFor(PLAYTEST_PLAYER)), String(value)).not.toMatch(
          TRUTH,
        );
        // The ruling itself is untouched: the committed check keeps the GM's words.
        expect(t.state.adjudications[String(id)]?.check?.successText).toContain('Stone Watcher');
      }
    });

    it('interprets such a check alone instead of in a combined narrating call', async () => {
      const { t, provider } = inTheDen(GM_IDS[0]);
      provider.adjudicateOnce.push(telling('gm', reveal));
      provider.interpretOnce.push(answer({ consequences: [] }));
      const id = await rolled(t, 'I look the statue over.');
      expect(provider.calls).toContain('interpret');
      expect(provider.calls).not.toContain('interpretAndNarrate');
      for (const context of provider.narrated) expect(JSON.stringify(context)).not.toMatch(TRUTH);
      expect(t.narrationFor(id) ?? '').not.toMatch(TRUTH);
    });

    it('keeps the GM words once the party sees through it in that very roll', async () => {
      const { t, provider } = inTheDen(GM_IDS[0]);
      provider.adjudicateOnce.push(telling('gm', reveal));
      provider.interpretOnce.push(
        answer({
          consequences: [{ category: 'discovery', secretId: 'figure-alive', knownBy: 'party' }],
        }),
      );
      await rolled(t, 'I look the statue over.');
      expect(t.state.knowledge['party']?.discoveredSecrets).toContain('figure-alive');
      const narrated = provider.narrated.at(-1) as NarrationContext;
      expect(narrated.check?.successText).toBe(
        'You realise the Stone Watcher is watching you back.',
      );
    });

    it('neutralises it for the table after a private reveal, as for a fooled party', async () => {
      const { t, provider } = inTheDen(GM_IDS[0]);
      provider.adjudicateOnce.push(
        answer({
          kind: 'resolve_without_roll',
          purpose: 'search',
          consequences: [
            { category: 'discovery', secretId: 'figure-alive', knownBy: 'actor', private: true },
          ],
        }),
      );
      t.declare('Quietly, I study the statue.', 'search', ['figure'], 'hero-1');
      await t.settle();
      provider.adjudicateOnce.push(telling('committed'));
      provider.narrateOnce.push(says('The Stone Watcher stirs.'));
      const id = await rolled(t, 'I look it over again.');
      const narrated = provider.narrated.at(-1) as NarrationContext;
      expect(narrated.audience).toEqual({ kind: 'party' });
      expect(JSON.stringify(narrated)).not.toMatch(TRUTH);
      expect(t.narrationFor(id) ?? '').not.toMatch(TRUTH);
      // The playtest's one player plays hero-1, so their own view already shows the truth.
    });
  });

  describe('GM facts that name the truth (third review of PR 36)', () => {
    const named = (knownBy: 'party' | 'actor' = 'party', isPrivate = false) =>
      answer({
        kind: 'resolve_without_roll',
        purpose: 'other',
        consequences: [
          {
            category: 'narrative-event',
            subjectIds: ['figure'],
            text: 'The Stone Watcher waits.',
            knownBy,
            private: isPrivate,
          },
        ],
      });

    it('is refused, so neither narration, the fallback nor the journal ever carries it', async () => {
      for (const gameMasterId of GM_IDS) {
        const { t, provider } = inTheDen(gameMasterId);
        provider.adjudicateOnce.push(named(), named('actor'));
        provider.narrateOnce.push(says('The Stone Watcher stirs.'));
        const id = t.declare('I watch the statue.', 'improvise', ['figure'], 'hero-1');
        await t.settle();
        expect(
          t.metrics.filter((m) => m.adjudicationId === id).map((m) => m.outcome),
          gameMasterId,
        ).toContain('rejected');
        expect(t.state.knowledge['party']?.facts ?? [], gameMasterId).toEqual([]);
        for (const context of provider.narrated) {
          expect(JSON.stringify(context), gameMasterId).not.toMatch(TRUTH);
        }
        const narrated = provider.narrated.at(-1) as NarrationContext | undefined;
        if (narrated) expect(deterministicSummary(narrated), gameMasterId).not.toMatch(TRUTH);
        expect(t.narrationFor(id) ?? '', gameMasterId).not.toMatch(TRUTH);
        expect(JSON.stringify(t.session.projectFor(PLAYTEST_PLAYER)), gameMasterId).not.toMatch(
          TRUTH,
        );
      }
    });

    it('is recorded and narrated once the party has seen through it', async () => {
      const { t, provider } = inTheDen(GM_IDS[0]);
      provider.adjudicateOnce.push(
        answer({
          kind: 'resolve_without_roll',
          purpose: 'search',
          consequences: [{ category: 'discovery', secretId: 'figure-alive', knownBy: 'party' }],
        }),
      );
      t.declare('I study the statue.', 'search', ['figure'], 'hero-1');
      await t.settle();
      provider.adjudicateOnce.push(named());
      t.declare('I watch it.', 'improvise', ['figure'], 'hero-1');
      await t.settle();
      expect(t.state.knowledge['party']?.facts.map((f) => f.text)).toContain(
        'The Stone Watcher waits.',
      );
      const narrated = provider.narrated.at(-1) as NarrationContext;
      expect(narrated.outcomes).toContainEqual(
        expect.objectContaining({ kind: 'fact', text: 'The Stone Watcher waits.' }),
      );
    });
  });
});
