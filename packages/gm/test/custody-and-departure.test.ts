import { loadContent, type ContentBundle } from '@btb/content';
import { custodyRawContent } from '@btb/content/testing';
import { createSaveFile, restoreSession } from '@btb/session';
import { describe, expect, it } from 'vitest';
import {
  adjudicationContext,
  Playtest,
  type AdjudicationContext,
  type NarrationContext,
  type NarrationStream,
  type ProviderAnswer,
} from '../src';
import { GM_IDS, realContent } from './content';
import { answer, ScriptedProvider } from './scripted';

/**
 * R8 engine fixes through the GM, on the neutral custody fixture (`custodyAdventureData`) under
 * all five GM profiles: what the GM is told it can find (never lore on a page in a shut box), the
 * local inspection ruling, and an NPC who departs, gone from the GM's context also after a reload.
 */
function content(): ContentBundle {
  const result = loadContent(custodyRawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  const real = realContent();
  return {
    ...result.bundle,
    gameMasters: real.gameMasters,
    comparisonScenarios: real.comparisonScenarios,
  };
}

class Recording extends ScriptedProvider {
  readonly ruled: AdjudicationContext[] = [];
  readonly narrated: NarrationContext[] = [];
  override adjudicate(context: AdjudicationContext): Promise<ProviderAnswer> {
    this.ruled.push(context);
    return super.adjudicate(context);
  }
  override narrate(context: NarrationContext): NarrationStream {
    this.narrated.push(context);
    return super.narrate(context);
  }
}

function table(gameMasterId: string, bundle: ContentBundle) {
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

const SEARCH_FOR_THE_ENTRY = answer({
  kind: 'resolve_without_roll',
  purpose: 'search',
  consequences: [{ category: 'discovery', secretId: 'page-entry', knownBy: 'actor' }],
});
/** The GM's retry after a refusal: it explains the limitation and changes nothing. */
const NOTHING_FOUND = answer({ kind: 'resolve_without_roll', purpose: 'search', consequences: [] });

function knowsEntry(t: Playtest): boolean {
  return Object.values(t.state.knowledge).some((record) =>
    record.discoveredSecrets.includes('page-entry'),
  );
}

describe('custody and departure through the GM (R8 engine fixes)', () => {
  it('never offers or grants lore on a page in a shut box, under every GM', async () => {
    const bundle = content();
    for (const gameMasterId of GM_IDS) {
      const { t, provider } = table(gameMasterId, bundle);
      provider.adjudicateOnce.push(SEARCH_FOR_THE_ENTRY, NOTHING_FOUND);
      t.declare('I search the hall for anything written down.', 'search', [], 'hero-1');
      await t.settle();
      const seen = provider.ruled[0]!;
      expect(
        seen.scene.secrets.map((secret) => secret.id),
        gameMasterId,
      ).not.toContain('page-entry');
      expect(knowsEntry(t), gameMasterId).toBe(false);
      expect(t.state.objectivesCompleted, gameMasterId).not.toContain('learn-entry');

      // Unlocked but still shut: the same.
      provider.adjudicateOnce.push(
        answer({ kind: 'request_check', interactionId: 'pick-strongbox' }),
      );
      const pick = t.declare('I pick the strongbox lock.', 'interact', ['strongbox'], 'hero-1');
      await t.settle();
      t.rollManual(pick, 20);
      await t.settle();
      expect(t.state.objects['strongbox']!.state, gameMasterId).toBe('closed');
      provider.adjudicateOnce.push(SEARCH_FOR_THE_ENTRY, NOTHING_FOUND);
      const searchAgain = provider.ruled.length;
      t.declare('I search the hall again.', 'search', [], 'hero-1');
      await t.settle();
      const again = provider.ruled[searchAgain]!;
      expect(
        again.scene.secrets.map((secret) => secret.id),
        gameMasterId,
      ).not.toContain('page-entry');
      expect(knowsEntry(t), gameMasterId).toBe(false);

      // Open: now it can be found, by the one who looks.
      provider.adjudicateOnce.push(
        answer({
          kind: 'resolve_without_roll',
          purpose: 'operate',
          consequences: [{ category: 'environment', objectId: 'strongbox', state: 'open' }],
        }),
      );
      t.declare('I lift the strongbox lid.', 'interact', ['strongbox'], 'hero-1');
      await t.settle();
      expect(t.state.objects['strongbox']!.state, gameMasterId).toBe('open');
      provider.adjudicateOnce.push(SEARCH_FOR_THE_ENTRY);
      t.declare('I search the strongbox.', 'search', ['strongbox'], 'hero-1');
      await t.settle();
      const open = provider.ruled.at(-1)!;
      expect(
        open.scene.secrets.find((secret) => secret.id === 'page-entry')?.searchableHere,
        gameMasterId,
      ).toBe(true);
      expect(t.state.knowledge['character:hero-1']?.discoveredSecrets, gameMasterId).toContain(
        'page-entry',
      );
      expect(t.state.objectivesCompleted, gameMasterId).toContain('learn-entry');
    }
  });

  it('a departed NPC is out of the GM context, the view and the narration, also after a reload', async () => {
    const bundle = content();
    for (const gameMasterId of GM_IDS) {
      const { t, provider } = table(gameMasterId, bundle);
      provider.adjudicateOnce.push(
        answer({
          kind: 'resolve_without_roll',
          purpose: 'other',
          consequences: [],
          interactionId: 'dismiss-guard',
        }),
      );
      const gone = t.declare('Go home, the night is quiet.', 'talk', ['guard'], 'hero-1');
      await t.settle();
      expect(t.state.creatures['guard'], gameMasterId).toBeUndefined();
      const told = provider.narrated.find((context) => context.adjudicationId === gone)!;
      expect(told.outcomes, gameMasterId).toContainEqual({ kind: 'departed', name: 'hero' });
      expect(
        t.session.projectFor('player').creatures.map((creature) => creature.entityId),
        gameMasterId,
      ).not.toContain('guard');

      provider.adjudicateOnce.push(
        answer({ kind: 'resolve_without_roll', purpose: 'search', consequences: [] }),
      );
      const look = t.declare('I look around the hall.', 'search', [], 'hero-1');
      await t.settle();
      const after = provider.ruled.at(-1)!;
      expect(
        after.scene.creatures.map((creature) => creature.id),
        gameMasterId,
      ).not.toContain('guard');
      expect(JSON.stringify(after), gameMasterId).not.toContain('"guard"');

      const back = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
      if (!back.ok) throw new Error(back.problems.join('\n'));
      const restored = back.session.getState();
      const record = restored.adjudications[String(look)]!;
      const { context } = adjudicationContext(back.session.world, restored, record, 1, 'A');
      expect(
        context.scene.creatures.map((creature) => creature.id),
        gameMasterId,
      ).not.toContain('guard');
      expect(JSON.stringify(context), gameMasterId).not.toContain('"guard"');
      expect(back.session.projectFor('player'), gameMasterId).toEqual(
        t.session.projectFor('player'),
      );
    }
  });
});
