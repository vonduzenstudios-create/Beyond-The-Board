import { loadContent, type RawContent } from '@btb/content';
import { knowledgeRawContent } from '@btb/content/testing';
import {
  MockGmProvider,
  memorySpendStore,
  Playtest,
  type AdjudicationContext,
  type NarrationContext,
  type NarrationStream,
  type ProviderAnswer,
} from '@btb/gm';
import { describe, expect, it } from 'vitest';
import { narrationPrompt } from '../../src/gm/prompts';
import { realContent } from './fake-api';
import { ServerGm } from '../../src/gm/runtime';
import { DEFAULT_GM_CONFIG_PATH, loadGmConfig } from '../../src/gm/config';
import { realClock } from '../../src/gm/clock';
import { startGameServer } from '../../src/server';
import { fixtureSetup, selectGm, tempSessionDir, TestClient } from '../helpers';

/**
 * What a live narrator receives (PR 52 review): an NPC's spoken words reach it, the topic key an
 * adventure files them under never does (ADR 0024 R4a). Offline: the mock rules, and the prompt
 * the live provider would send is built from the real narration contexts.
 */
const LABEL = 'CANARY_FALSE_ALIBI';
const SPOKEN = 'I was home.';
const USAGE = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };

class Recording extends MockGmProvider {
  readonly narrated: NarrationContext[] = [];
  readonly scripted: unknown[] = [];
  override adjudicate(context: AdjudicationContext): Promise<ProviderAnswer> {
    const next = this.scripted.shift();
    return next === undefined
      ? super.adjudicate(context)
      : Promise.resolve({ output: next, usage: USAGE });
  }
  override narrate(context: NarrationContext): NarrationStream {
    this.narrated.push(context);
    return super.narrate(context);
  }
}

function content() {
  const raw: RawContent = knowledgeRawContent();
  const adventure = raw.adventures[0]!.data as Record<string, unknown>;
  adventure['placements'] = (adventure['placements'] as Record<string, unknown>[]).map(
    (placement) => {
      if (placement['entityId'] !== 'guard') return placement;
      const npc = placement['npc'] as Record<string, unknown>;
      return {
        ...placement,
        npc: { ...npc, knows: [...(npc['knows'] as unknown[]), { topic: LABEL, text: SPOKEN }] },
      };
    },
  );
  const loaded = loadContent(raw);
  if (!loaded.ok) throw new Error(loaded.problems.map((p) => p.message).join('\n'));
  return { ...loaded.bundle, gameMasters: realContent().gameMasters };
}

describe('live narration prompts carry spoken words, not topic keys', () => {
  it('lets the live profile play a whole conversation even with a single confirmed tell', async () => {
    const loaded = loadGmConfig(DEFAULT_GM_CONFIG_PATH);
    if (!loaded.ok) throw new Error(loaded.problems.join('\n'));
    const provider = new Recording({});
    provider.scripted.push({
      kind: 'resolve_without_roll',
      purpose: 'converse',
      consequences: [{ category: 'tell', npcId: 'guard', topic: LABEL, knownBy: 'party' }],
    });
    const gm = new ServerGm({
      config: loaded.config,
      initialProfile: 'haiku',
      clock: realClock,
      unavailable: {},
      spend: memorySpendStore(),
      paidProvider: () => provider,
    });
    const server = await startGameServer({
      content: content(),
      sessionDir: tempSessionDir(),
      newSession: fixtureSetup,
      port: 0,
      gm,
      log: () => undefined,
    });
    try {
      const host = await TestClient.connect(server.port, 'host');
      try {
        await host.next('welcome');
        host.send(selectGm('magnus', 'gm-1'));
        expect(await host.result('gm-1')).toMatchObject({ outcome: 'accepted' });
        const text = 'Where were you, and why do you look so tired?';
        host.send({
          id: 'ask',
          type: 'DeclareIntent',
          payload: { actorId: 'hero-1', intentType: 'talk', targetIds: ['guard'], text },
        });
        expect(await host.result('ask')).toMatchObject({ outcome: 'accepted' });
        await host.next('narration', (m) => m.done);
        expect(provider.narrated).toHaveLength(1);
        expect(provider.narrated[0]).toMatchObject({
          intent: { text },
          outcomes: [{ kind: 'told', text: SPOKEN }],
        });
        expect(narrationPrompt(provider.narrated[0]!).turn).not.toContain(LABEL);
      } finally {
        await host.close();
      }
    } finally {
      await server.close();
    }
  });

  it('keeps the label out of every narration turn while the words survive', async () => {
    for (const knownBy of ['party', 'actor'] as const) {
      const provider = new Recording();
      const t = new Playtest({
        content: content(),
        gameMasterId: 'magnus',
        adventureId: 'test-dungeon',
        characterIds: ['hero-1', 'hero-2'],
        provider,
      });
      const tell = { category: 'tell', npcId: 'guard', topic: LABEL, knownBy };
      const converse = (consequences: unknown[]) => ({
        kind: 'resolve_without_roll',
        purpose: 'converse',
        consequences,
      });
      // Told, then asked again: the second turn's narration knows the words already.
      provider.scripted.push(converse([tell]), converse([]));
      t.declare('Where were you that night?', 'talk', ['guard'], 'hero-1');
      await t.settle();
      t.declare('Say again where you were that night.', 'talk', ['guard'], 'hero-1');
      await t.settle();
      t.orchestrator.stop();

      expect(provider.narrated, knownBy).toHaveLength(2);
      for (const context of provider.narrated) {
        const turn = narrationPrompt(context).turn;
        expect(turn, knownBy).not.toContain(LABEL);
        expect(JSON.stringify(context), knownBy).not.toContain(LABEL);
      }
      // The words reach the narrator: as told on the first turn, as known on the second.
      expect(narrationPrompt(provider.narrated[0]!).turn, knownBy).toContain(SPOKEN);
      expect(narrationPrompt(provider.narrated[1]!).turn, knownBy).toContain(SPOKEN);
    }
  });
});
