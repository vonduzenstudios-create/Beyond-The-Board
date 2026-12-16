import { loadContent, type ContentBundle } from '@btb/content';
import { knowledgeRawContent } from '@btb/content/testing';
import { describe, expect, it } from 'vitest';
import {
  adjudicationContext,
  isNarrationSafe,
  Playtest,
  type InterpretationContext,
  type NarrationContext,
  type NarrationStream,
  type ProviderAnswer,
} from '../src';
import { GM_IDS, realContent } from './content';
import { ScriptedProvider } from './scripted';

/**
 * ADR 0024 R4 through the orchestrator with the mock GM and all five real GM profiles: NPCs tell
 * only what the adventure gives them, routine questions need no roll, guarded truths take
 * persuading, a heard topic is not re-rolled, and narration sees only what was told. Neutral
 * fixture (`knowledgeAdventureData`) with canaries in every server-only text.
 */
function content(): ContentBundle {
  const result = loadContent(knowledgeRawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  const real = realContent();
  return {
    ...result.bundle,
    gameMasters: real.gameMasters,
    comparisonScenarios: real.comparisonScenarios,
  };
}

/** The mock GM, recording every context a narrating call receives. */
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

const told = (t: Playtest) =>
  (t.state.knowledge['party']?.told ?? []).map((entry) => `${entry.npcId}:${entry.topic}`);

/** Never in anything a narrating call receives, whatever was told. */
const NEVER_NARRATED = [
  'CANARY-GUARD-NOTES',
  'CANARY-GUARD-GOAL',
  'CANARY-GUARD-LIMITS',
  'CANARY-GUARD-MOVED',
  'CANARY-GUARD-VOICE',
  'CANARY-KEEPER-NOTES',
  'doesNotKnow',
  '"truth"',
  'sincere',
];

describe('NPC knowledge through the GM (ADR 0024 R4)', () => {
  it('answers routine questions with no roll, the same facts under every GM', async () => {
    const bundle = content();
    for (const gameMasterId of GM_IDS) {
      const { t, provider } = playtest(gameMasterId, bundle);
      const flood = t.declare('What do you know about the flood?', 'talk', ['guard'], 'hero-1');
      await t.settle();
      expect(t.state.adjudications[String(flood)]?.check, gameMasterId).toBeNull();
      expect(told(t), gameMasterId).toEqual(['guard:flood']);
      expect(t.narrationFor(flood), gameMasterId).toContain('took the mill');

      // The keeper tells the same event differently: a deliberate lie, told as fact.
      const lie = t.declare('And what do you say about the flood?', 'talk', ['keeper'], 'hero-1');
      await t.settle();
      expect(told(t), gameMasterId).toEqual(['guard:flood', 'keeper:flood']);
      expect(t.narrationFor(lie), gameMasterId).toContain('opened the sluice');

      // A sincere but wrong belief, and a question he honestly cannot answer.
      t.declare('What about the bell?', 'talk', ['guard'], 'hero-1');
      await t.settle();
      const ringer = t.declare('Who was the bell ringer?', 'talk', ['guard'], 'hero-1');
      await t.settle();
      expect(told(t), gameMasterId).toEqual(['guard:flood', 'keeper:flood', 'guard:bell']);
      expect(t.state.adjudications[String(ringer)]?.check, gameMasterId).toBeNull();

      // Asked again: no roll, nothing new, and no rejected proposal.
      const again = t.declare('Tell me about the flood again.', 'talk', ['guard'], 'hero-1');
      await t.settle();
      expect(t.state.adjudications[String(again)]?.check, gameMasterId).toBeNull();
      expect(told(t), gameMasterId).toHaveLength(3);
      expect(
        t.metrics.filter((m) => m.adjudicationId === again).map((m) => m.outcome),
        gameMasterId,
      ).not.toContain('rejected');

      for (const context of provider.narrated) {
        const seen = JSON.stringify(context);
        for (const canary of NEVER_NARRATED) expect(seen, gameMasterId).not.toContain(canary);
        // The guarded truth was never told, so it never reached narration.
        expect(seen, gameMasterId).not.toContain('CANARY-GUARD-VAULT');
      }
    }
  });

  it('takes persuading for a guarded truth, which then reveals its secret', async () => {
    const bundle = content();
    for (const gameMasterId of GM_IDS) {
      const { t, provider } = playtest(gameMasterId, bundle);
      const id = t.declare('Tell me about the vault door.', 'persuade', ['guard'], 'hero-1');
      await t.settle();
      const record = t.state.adjudications[String(id)]!;
      expect(record.status, gameMasterId).toBe('awaiting-roll');
      expect(record.check?.skill, gameMasterId).toBe('persuasion');
      // Nothing about it has reached a narrating call before the roll.
      expect(JSON.stringify(provider.narrated), gameMasterId).not.toContain('CANARY-GUARD-VAULT');
      t.rollManual(id, 20);
      await t.settle();
      expect(told(t), gameMasterId).toEqual(['guard:vault door']);
      expect(t.state.knowledge['party']?.discoveredSecrets, gameMasterId).toContain('vault-door');
    }
  });

  it('gives the adjudicating GM the NPC mind, and keeps it out of narration-safe paths', async () => {
    const { t } = playtest('magnus');
    const id = t.declare('Hello.', 'talk', ['guard'], 'hero-1');
    const record = t.state.adjudications[String(id)]!;
    const { context } = adjudicationContext(t.session.world, t.state, record, 1, 'C');
    const guard = context.scene.creatures.find((creature) => creature.id === 'guard')!;
    const topics = guard.mind?.topics ?? [];
    expect(topics.find((topic) => topic.topic === 'flood')).toMatchObject({
      truth: 'fact',
      heard: false,
    });
    expect(topics.find((topic) => topic.topic === 'vault door')).toMatchObject({
      truth: 'fact',
      secretId: 'vault-door',
    });
    expect(topics.find((topic) => topic.topic === 'bell')).toMatchObject({ truth: 'belief' });
    expect(guard.mind?.doesNotKnow).toEqual(['bell ringer']);
    expect(guard.mind?.goals).toEqual(['CANARY-GUARD-GOAL: keep his post', 'pay the goblin back']);
    const keeper = context.scene.creatures.find((creature) => creature.id === 'keeper')!;
    expect(keeper.mind?.topics).toContainEqual(
      expect.objectContaining({ topic: 'flood', truth: 'lie' }),
    );
    // Neither NPC's mind names the other's topics.
    expect(keeper.mind?.topics.map((topic) => topic.topic)).not.toContain('vault door');
    expect(isNarrationSafe(context)).toBe(false);
    await t.settle();
  });
});
