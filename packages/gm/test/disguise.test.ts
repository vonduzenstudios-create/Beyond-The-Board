import { loadContent, type ContentBundle } from '@btb/content';
import { disguiseRawContent } from '@btb/content/testing';
import { describe, expect, it } from 'vitest';
import {
  groundingProblem,
  isNarrationSafe,
  narrationSafe,
  Playtest,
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
});
