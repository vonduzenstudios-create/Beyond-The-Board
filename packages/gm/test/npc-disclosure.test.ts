import { loadContent, type ContentBundle } from '@btb/content';
import { disclosureAdventureData, disclosureRawContent } from '@btb/content/testing';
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
/** The disclosure fixture, with the guard's attitude and topics replaced when given. */
function content(
  guard: { attitude?: string; knows?: unknown[]; believes?: unknown[] } = {},
): ContentBundle {
  const raw = disclosureRawContent();
  const data = disclosureAdventureData();
  const placements = (data['placements'] as Record<string, unknown>[]).map((placement) =>
    placement['entityId'] === 'guard'
      ? { ...placement, npc: { ...(placement['npc'] as object), ...guard } }
      : placement,
  );
  const result = loadContent({
    ...raw,
    adventures: [{ path: 'adventures/test/adventure.json', data: { ...data, placements } }],
  });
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

  /** No roll, no rejected proposal, nothing told or discovered, nothing of the fields narrated. */
  async function nothingVolunteered(
    bundle: ContentBundle,
    text: string,
    label: string,
    volunteerable: readonly string[] = [],
  ) {
    for (const gameMasterId of GM_IDS) {
      const { t, provider } = playtest(gameMasterId, bundle);
      const id = t.declare(text, 'talk', ['guard'], 'hero-1');
      await t.settle();
      const where = `${label} / ${gameMasterId}`;
      expect(t.state.adjudications[String(id)]?.status, where).toBe('resolved');
      expect(t.state.adjudications[String(id)]?.check, where).toBeNull();
      expect(
        t.metrics.filter((m) => m.adjudicationId === id).map((m) => m.outcome),
        where,
      ).not.toContain('rejected');
      // A greeting may draw out a topic the NPC tells freely (the slice, issue #95), never the
      // restricted one.
      expect(told(t), where).not.toContain('vault door');
      expect(
        told(t).every((topic) => volunteerable.includes(topic)),
        where,
      ).toBe(true);
      expect(t.state.knowledge['party']?.discoveredSecrets ?? [], where).toEqual([]);
      const seen = JSON.stringify(provider.narrated);
      for (const canary of [...NEVER_NARRATED, 'CANARY-GUARD-VAULT']) {
        expect(seen, where).not.toContain(canary);
      }
    }
  }

  it('never volunteers a restricted secret to a friendly NPC’s greeting (review of PR 83)', async () => {
    const flood = {
      topic: 'flood',
      text: 'The river came over the wall at night and took the mill.',
    };
    // "Keeper at least hostile" always holds, so its negation never does.
    const never = { not: { 'attitude-at-least': ['keeper', 'hostile'] } };
    for (const [label, disclosure] of [
      ['check', { guarded: true }],
      ['withheld', { shareWhen: never }],
    ] as const) {
      const entry = {
        topic: 'vault door',
        text: 'CANARY-GUARD-VAULT: there is a door under the den floor.',
        secretId: 'vault-door',
        ...disclosure,
      };
      for (const knows of [
        [flood, entry],
        [entry, flood],
      ]) {
        await nothingVolunteered(
          content({ attitude: 'friendly', knows, believes: [] }),
          'Hello.',
          `${label}, ${knows[0]!.topic} first`,
          ['flood'],
        );
      }
    }
  });

  it('still gives a friendly NPC’s unconditioned secret door as before', async () => {
    const bundle = content({
      attitude: 'friendly',
      knows: [
        {
          topic: 'vault door',
          text: 'CANARY-GUARD-VAULT: there is a door under the den floor.',
          secretId: 'vault-door',
        },
      ],
      believes: [],
    });
    const { t } = playtest('magnus', bundle);
    t.declare('Hello.', 'talk', ['guard'], 'hero-1');
    await t.settle();
    expect(t.state.knowledge['party']?.discoveredSecrets).toContain('vault-door');
  });

  it('treats two topics with the same about as ambiguous and volunteers neither', async () => {
    const tide = { topic: 'tide', text: 'High at noon.', about: 'river water levels' };
    const sluice = { topic: 'sluice', text: 'Opened at dusk.', about: 'river water levels' };
    for (const knows of [
      [tide, sluice],
      [sluice, tide],
    ]) {
      await nothingVolunteered(
        content({ knows, believes: [] }),
        'What about the river water levels?',
        `${knows[0]!.topic} first`,
      );
    }
    // A unique match still finds its topic.
    const { t } = playtest('magnus', content({ knows: [tide], believes: [] }));
    t.declare('What about the river water levels?', 'talk', ['guard'], 'hero-1');
    await t.settle();
    expect(told(t)).toEqual(['tide']);
  });

  it('volunteers no secret when a friendly NPC’s topics tie on about (review of PR 83)', async () => {
    const vault = {
      topic: 'vault door',
      text: 'CANARY-GUARD-VAULT: there is a door under the den floor.',
      secretId: 'vault-door',
      about: 'river water levels',
    };
    const sluice = { topic: 'sluice', text: 'Opened at dusk.', about: 'river water levels' };
    for (const knows of [
      [vault, sluice],
      [sluice, vault],
    ]) {
      await nothingVolunteered(
        content({ attitude: 'friendly', knows, believes: [] }),
        'What about the river water levels?',
        `friendly tie, ${knows[0]!.topic} first`,
      );
    }
    // A unique match on the same secret topic is still told, with its secret.
    const { t } = playtest(
      'magnus',
      content({ attitude: 'friendly', knows: [vault], believes: [] }),
    );
    t.declare('What about the river water levels?', 'talk', ['guard'], 'hero-1');
    await t.settle();
    expect(told(t)).toEqual(['vault door']);
    expect(t.state.knowledge['party']?.discoveredSecrets).toContain('vault-door');
  });
});
