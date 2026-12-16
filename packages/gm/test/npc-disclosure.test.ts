import { loadContent, type ContentBundle } from '@btb/content';
import { disclosureRawContent } from '@btb/content/testing';
import { describe, expect, it } from 'vitest';
import {
  adjudicationContext,
  leanContext,
  Playtest,
  type InterpretationContext,
  type NarrationContext,
  type NarrationStream,
  type ProviderAnswer,
} from '../src';
import { GM_IDS, realContent } from './content';
import { ScriptedProvider } from './scripted';

/**
 * Task #74 through the orchestrator with the mock GM and all five GM profiles, on the neutral
 * fixture `disclosureAdventureData`: the GM sees each topic's `about` and how it may be shared
 * now; a paraphrase finds the topic; free topics need no roll; guarded ones take a check; an
 * unguarded topic outside its condition is not told; narration never sees the fields.
 */
function content(): ContentBundle {
  const result = loadContent(disclosureRawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  const real = realContent();
  return {
    ...result.bundle,
    gameMasters: real.gameMasters,
    comparisonScenarios: real.comparisonScenarios,
  };
}

class Recording extends ScriptedProvider {
  readonly narrated: unknown[] = [];
  override narrate(context: NarrationContext): NarrationStream {
    this.narrated.push(context);
    return super.narrate(context);
  }
  override interpretAndNarrate(context: InterpretationContext): Promise<ProviderAnswer> {
    this.narrated.push(context);
    return super.interpretAndNarrate(context);
  }
}

function playtest(gameMasterId: string, bundle = content()) {
  const provider = new Recording();
  const t = new Playtest({
    content: bundle,
    gameMasterId,
    adventureId: 'test-dungeon',
    characterIds: ['hero-1', 'hero-2'],
    provider,
  });
  return { t, provider };
}

const told = (t: Playtest) => (t.state.knowledge['party']?.told ?? []).map((entry) => entry.topic);

/** The fields' keys and authored words; the player's own question may echo an `about`. */
const NEVER_NARRATED = [
  'watch rounds on the wall',
  '"about"',
  '"disclosure"',
  'shareWhen',
  'attitude-at-least',
];

describe('NPC disclosure fields through the GM (task #74)', () => {
  it('shows the adjudicating GM each topic’s about and disclosure, in full and lean alike', () => {
    const { t } = playtest('magnus');
    const id = t.declare('Hello.', 'talk', ['guard'], 'hero-1');
    const record = t.state.adjudications[String(id)]!;
    const { context } = adjudicationContext(t.session.world, t.state, record, 1, 'C');
    for (const shaped of [context, leanContext(context)]) {
      const guard = shaped.scene.creatures.find((creature) => creature.id === 'guard')!;
      const topics = Object.fromEntries(
        (guard.mind?.topics ?? []).map((topic) => [
          topic.topic,
          { about: topic.about, disclosure: topic.disclosure },
        ]),
      );
      expect(topics).toEqual({
        // No fields authored: nothing added, exactly as before.
        flood: { about: undefined, disclosure: undefined },
        patrols: { about: 'watch rounds on the wall', disclosure: 'free' },
        'vault door': { about: 'another way down below the den', disclosure: 'check' },
        bell: { about: undefined, disclosure: 'withheld' },
      });
    }
  });

  it('finds a topic from a natural paraphrase and tells a free one with no roll', async () => {
    const bundle = content();
    for (const gameMasterId of GM_IDS) {
      const { t } = playtest(gameMasterId, bundle);
      const id = t.declare(
        'How often does the watch make its rounds along the wall?',
        'talk',
        ['guard'],
        'hero-1',
      );
      await t.settle();
      expect(t.state.adjudications[String(id)]?.check, gameMasterId).toBeNull();
      expect(told(t), gameMasterId).toEqual(['patrols']);
    }
  });

  it('asks for a check on a guarded topic, and only success tells it', async () => {
    const bundle = content();
    for (const gameMasterId of GM_IDS) {
      for (const [roll, expected] of [
        [20, ['vault door']],
        [1, []],
      ] as const) {
        const { t, provider } = playtest(gameMasterId, bundle);
        const id = t.declare(
          'Is there another way down below the den?',
          'talk',
          ['guard'],
          'hero-1',
        );
        await t.settle();
        expect(t.state.adjudications[String(id)]?.status, gameMasterId).toBe('awaiting-roll');
        t.rollManual(id, roll);
        await t.settle();
        expect(told(t), `${gameMasterId} rolled ${roll}`).toEqual(expected);
        const seen = JSON.stringify(provider.narrated);
        for (const canary of NEVER_NARRATED) expect(seen, gameMasterId).not.toContain(canary);
      }
    }
  });

  it('keeps an unguarded topic untold while its condition is unmet, with no rejected proposal', async () => {
    const bundle = content();
    for (const gameMasterId of GM_IDS) {
      const { t } = playtest(gameMasterId, bundle);
      const id = t.declare('Tell me about the bell.', 'talk', ['guard'], 'hero-1');
      await t.settle();
      expect(t.state.adjudications[String(id)]?.check, gameMasterId).toBeNull();
      expect(told(t), gameMasterId).toEqual([]);
      expect(
        t.metrics.filter((m) => m.adjudicationId === id).map((m) => m.outcome),
        gameMasterId,
      ).not.toContain('rejected');
    }
  });
});
