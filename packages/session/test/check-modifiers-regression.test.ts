import { loadContent, type ContentBundle } from '@btb/content';
import { creatureData, rawContent } from '@btb/content/testing';
import { CheckSpecSchema, type CheckSpecInput, type DiceRequest, type RollEdge } from '@btb/rules';
import { describe, expect, it } from 'vitest';
import { createInitialState, createWorld, type AdjudicationRecord } from '../src';
import { checkAdvantage, checkModifiers, diceRequestFor } from '../src/adjudication/resolution';

/**
 * Regression for C1a (the shared character derivation): the modifier breakdown, advantage and
 * dice request of every kind of ability check. The snapshot was recorded on main before the
 * arithmetic moved to `rules/src/statistics.ts`, and must not change.
 */
function content(): ContentBundle {
  const raw = rawContent();
  const result = loadContent({
    ...raw,
    creatures: [
      ...raw.creatures,
      {
        path: 'creatures/locksmith.json',
        data: creatureData('locksmith', {
          abilities: {
            strength: 8,
            dexterity: 17,
            constitution: 13,
            intelligence: 15,
            wisdom: 11,
            charisma: 9,
          },
          proficiencyBonus: 3,
          skillProficiencies: ['investigation', 'stealth', 'sleight-of-hand'],
          toolProficiencies: ['thieves-tools', 'tinkers-tools'],
        }),
      },
    ],
    adventures: raw.adventures.map((entry) => {
      const data = entry.data as Record<string, unknown>;
      const placements = data['placements'] as Record<string, unknown>[];
      const hero = placements.find((p) => p['entityId'] === 'hero-2')!;
      return {
        ...entry,
        data: {
          ...data,
          placements: placements.map((p) => (p === hero ? { ...p, templateId: 'locksmith' } : p)),
        },
      };
    }),
  });
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

/**
 * C2c replaced the advantage booleans with a list of sources (`edges`) and records them on the dice
 * request. The snapshot keeps the pre-C2c shape: these project the new result back onto it, so
 * any change in behaviour still shows as a snapshot change.
 */
function legacy(result: { edges: RollEdge[]; consumed: ('inspired' | 'hindered')[] }) {
  return {
    advantage: result.edges.some((edge) => edge.effect === 'advantage'),
    disadvantage: result.edges.some((edge) => edge.effect === 'disadvantage'),
    consumed: result.consumed,
  };
}

function withoutEdges(request: DiceRequest): DiceRequest {
  const { edges: _edges, ...rest } = request;
  return rest;
}

const BASE = {
  dc: 12,
  successText: 'It works.',
  failureText: 'It does not.',
  permitted: [],
  outcomes: { success: [], failure: [] },
} satisfies Partial<CheckSpecInput>;

const CHECKS: Record<string, Omit<CheckSpecInput, keyof typeof BASE>> = {
  'ability only': { ability: 'wisdom' },
  'proficient skill, usual ability': { ability: 'charisma', skill: 'persuasion' },
  'proficient skill, unusual ability': { ability: 'strength', skill: 'persuasion' },
  'skill not proficient': { ability: 'dexterity', skill: 'stealth' },
  'skill not proficient, unusual ability': { ability: 'intelligence', skill: 'stealth' },
  'tool proficient, skill not': {
    ability: 'dexterity',
    skill: 'acrobatics',
    tool: 'thieves-tools',
  },
  'tool and skill proficient': {
    ability: 'dexterity',
    skill: 'sleight-of-hand',
    tool: 'thieves-tools',
  },
  'tool and skill proficient, unusual ability': {
    ability: 'intelligence',
    skill: 'investigation',
    tool: 'tinkers-tools',
  },
  'tool alone, proficient': { ability: 'intelligence', tool: 'tinkers-tools' },
  'tool not proficient, skill proficient': {
    ability: 'charisma',
    skill: 'persuasion',
    tool: 'disguise-kit',
  },
  'tool not proficient, nothing else': { ability: 'charisma', tool: 'disguise-kit' },
  'situational bonus': {
    ability: 'charisma',
    skill: 'persuasion',
    situational: { value: 2, label: 'Bribe in hand' },
  },
  'situational penalty with advantage': {
    ability: 'dexterity',
    skill: 'stealth',
    advantage: 'advantage',
    situational: { value: -3, label: 'Gravel underfoot' },
  },
  'committed disadvantage': { ability: 'strength', skill: 'athletics', advantage: 'disadvantage' },
};

function record(actorId: string, assistants: readonly string[] = []): AdjudicationRecord {
  return {
    actorId,
    participants: assistants.map((characterId) => ({
      characterId,
      kind: 'assist' as const,
      text: 'I help.',
      resolved: false,
    })),
  } as unknown as AdjudicationRecord;
}

describe('ability check modifiers (C1a regression, recorded before the refactor)', () => {
  const world = createWorld(content(), 'test-dungeon');
  const state = createInitialState(world, {
    sessionId: 'session-1',
    seed: 1,
    players: [
      { playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1', 'hero-2'] },
    ],
  });
  const withEffect = (id: string, effects: string[]) => ({
    ...state,
    creatures: {
      ...state.creatures,
      [id]: { ...state.creatures[id]!, effects },
    },
  });

  // The goblin's template has no ability scores: every score counts as 10.
  for (const actorId of ['hero-1', 'hero-2', 'goblin']) {
    it(`gives the same breakdown and dice for ${actorId}`, () => {
      const actor = state.creatures[actorId]!;
      const results = Object.fromEntries(
        Object.entries(CHECKS).map(([name, input]) => {
          const check = CheckSpecSchema.parse({ ...BASE, ...input });
          const modifiers = checkModifiers(world, actor, check);
          const adv = checkAdvantage(world, state, record(actorId), check);
          return [
            name,
            {
              modifiers,
              advantage: legacy(adv),
              request: withoutEdges(diceRequestFor(modifiers, adv.edges)),
            },
          ];
        }),
      );
      expect(results).toMatchSnapshot();
    });
  }

  it('gives advantage for Help only from a helper proficient in the skill', () => {
    const results = Object.fromEntries(
      Object.entries(CHECKS).map(([name, input]) => {
        const check = CheckSpecSchema.parse({ ...BASE, ...input });
        return [
          name,
          {
            byLocksmith: legacy(checkAdvantage(world, state, record('hero-1', ['hero-2']), check)),
            byHero: legacy(checkAdvantage(world, state, record('hero-2', ['hero-1']), check)),
          },
        ];
      }),
    );
    expect(results).toMatchSnapshot();
  });

  it('consumes inspired and hindered as before', () => {
    const check = CheckSpecSchema.parse({ ...BASE, ...CHECKS['tool and skill proficient'] });
    const inspired = withEffect('hero-2', ['inspired']);
    const both = withEffect('hero-2', ['inspired', 'hindered']);
    expect({
      inspired: legacy(checkAdvantage(world, inspired as never, record('hero-2'), check)),
      both: legacy(checkAdvantage(world, both as never, record('hero-2'), check)),
    }).toMatchSnapshot();
  });
});
