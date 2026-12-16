import { loadContent, type ContentBundle } from '@btb/content';
import { creatureData, rawContent } from '@btb/content/testing';
import {
  DiceRequestSchema,
  ROLL_EDGE_LABEL_MAX,
  type CheckSpecInput,
  type DiceRequest,
} from '@btb/rules';
import { GameEventSchema, PlayerViewSchema } from '@btb/protocol';
import { describe, expect, it } from 'vitest';
import { createSaveFile, restoreSession } from '../src';
import { Table } from './table';

/**
 * C2c: armour penalties derived from authored starting equipment (ADR 0029) reach the one check
 * resolution path, with no GM involvement. Expected results worked out from SRD 5.2.1: Armor
 * Training and the Stealth column (p. 92); Advantage and Disadvantage, "They Don't Stack" (p. 8).
 * The items here are test fixtures with SRD-like columns.
 */

const ITEMS = [
  {
    schemaVersion: 1,
    id: 'test-chain-mail',
    name: 'Test Chain Mail',
    kind: 'armor',
    provenance: 'srd-5.2.1',
    weightLb: 55,
    costCp: 7500,
    armor: {
      category: 'heavy',
      baseArmorClass: 16,
      strengthRequirement: 13,
      stealthDisadvantage: true,
    },
  },
  {
    schemaVersion: 1,
    id: 'test-leather',
    name: 'Test Leather',
    kind: 'armor',
    provenance: 'srd-5.2.1',
    weightLb: 10,
    costCp: 1000,
    armor: { category: 'light', baseArmorClass: 11 },
  },
];

/** The fixture heroes (hero-1, hero-2) as a level-1 character of a class, in some armour. */
function content(
  classId: string,
  armorId: string | null,
  equipped = true,
  extra: {
    heroName?: string;
    armorName?: string;
    toolProficiencies?: string[];
    /** More heroes (hero-3 onwards) on the hall's free cells, all within Help range. */
    moreHeroes?: number;
  } = {},
): ContentBundle {
  const raw = rawContent();
  const freeHallCells = [
    [3, 1],
    [4, 1],
    [1, 2],
    [2, 2],
    [3, 2],
    [4, 2],
    [1, 3],
    [2, 3],
  ];
  const result = loadContent({
    ...raw,
    adventures: raw.adventures.map((file) => {
      const data = file.data as Record<string, unknown>;
      const placements = data['placements'] as Record<string, unknown>[];
      return {
        ...file,
        data: {
          ...data,
          placements: [
            ...placements,
            ...freeHallCells.slice(0, extra.moreHeroes ?? 0).map((cell, index) => ({
              entityId: `hero-${index + 3}`,
              templateId: 'hero',
              locationId: 'cave',
              cell,
              faction: 'party',
            })),
          ],
        },
      };
    }),
    creatures: raw.creatures.map((file) =>
      file.path === 'creatures/hero.json'
        ? {
            ...file,
            data: creatureData('hero', {
              ...(extra.heroName ? { name: extra.heroName } : {}),
              ...(extra.toolProficiencies ? { toolProficiencies: extra.toolProficiencies } : {}),
              abilities: {
                strength: 14,
                dexterity: 12,
                constitution: 12,
                intelligence: 10,
                wisdom: 10,
                charisma: 16,
              },
              skillProficiencies: ['persuasion', 'investigation', 'athletics', 'stealth'],
              character: {
                classes: [{ class: classId, level: 1 }],
                equipment: armorId ? [{ item: armorId, equipped }] : [],
              },
            }),
          }
        : file,
    ),
    items: ITEMS.map((data) => ({
      path: `items/${data.id}.json`,
      data: extra.armorName ? { ...data, name: extra.armorName } : data,
    })),
  });
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

const UNTRAINED = 'Test Chain Mail without Heavy armor training';
const STEALTH = 'Test Chain Mail (Stealth)';

const NO_OUTCOMES = {
  permitted: [],
  outcomes: { success: [], failure: [] },
} satisfies Partial<CheckSpecInput>;

/** Commits a check for hero-1 and returns its dice request. */
function commit(table: Table, check: Partial<CheckSpecInput>, assist = false) {
  const id = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
  if (assist) {
    table.ok(
      table.player('guest', {
        type: 'Assist',
        payload: { adjudicationId: id, characterId: 'hero-2', kind: 'assist', text: 'I help.' },
      }),
    );
  }
  table.ok(table.commit(id, { ...NO_OUTCOMES, ...check }));
  return { id, request: table.record(id).request! };
}

/** Finishes an adjudication so the next can start. */
function finish(table: Table, id: number) {
  table.ok(table.roll('host', id));
  table.ok(table.interpret(id, []));
  table.ok(table.player('host', { type: 'SkipPresentation', payload: {} }));
}

const d20 = (request: DiceRequest): string => {
  const term = request.terms[0]!;
  if (!term.keep) return 'normal';
  return term.keep.which === 'highest' ? 'advantage' : 'disadvantage';
};
const labels = (request: DiceRequest): string[] =>
  (request.edges ?? []).map((edge) => `${edge.effect}: ${edge.label}`);

describe('untrained armour (SRD 5.2.1 p. 92)', () => {
  it('gives Disadvantage on Strength and Dexterity checks, whatever the skill', () => {
    for (const check of [
      { ability: 'strength', skill: 'athletics' },
      { ability: 'dexterity', skill: 'acrobatics' },
      { ability: 'strength', skill: 'persuasion' },
      { ability: 'dexterity', tool: 'thieves-tools', skill: undefined },
      { ability: 'strength', skill: undefined },
    ] as const) {
      const table = new Table({ content: content('wizard', 'test-chain-mail') });
      const { request } = commit(table, check);
      expect(d20(request), JSON.stringify(check)).toBe('disadvantage');
      expect(labels(request), JSON.stringify(check)).toEqual([`disadvantage: ${UNTRAINED}`]);
      expect(request.edges?.[0]?.provenance).toBe('srd-5.2.1');
    }
  });

  it('leaves checks of other abilities alone, even with a Strength or Dexterity skill', () => {
    for (const check of [
      { ability: 'charisma', skill: 'persuasion' },
      { ability: 'wisdom', skill: 'perception' },
      { ability: 'intelligence', skill: 'athletics' },
      { ability: 'constitution', skill: undefined },
    ] as const) {
      const table = new Table({ content: content('wizard', 'test-chain-mail') });
      const { request } = commit(table, check);
      expect(d20(request), JSON.stringify(check)).toBe('normal');
      expect(request.edges, JSON.stringify(check)).toBeUndefined();
    }
  });

  it('gives nothing to a trained wearer, without armour, or with armour only carried', () => {
    for (const [classId, armor, equipped] of [
      ['fighter', 'test-chain-mail', true],
      ['wizard', null, true],
      ['wizard', 'test-chain-mail', false],
    ] as const) {
      const table = new Table({ content: content(classId, armor, equipped) });
      const { request } = commit(table, { ability: 'strength', skill: 'athletics' });
      expect(d20(request), `${classId} ${armor}`).toBe('normal');
    }
  });
});

describe('the Stealth column (SRD 5.2.1 p. 92)', () => {
  it('gives a trained wearer Disadvantage on Dexterity (Stealth) only', () => {
    const table = new Table({ content: content('fighter', 'test-chain-mail') });
    const stealth = commit(table, { ability: 'dexterity', skill: 'stealth' });
    expect(d20(stealth.request)).toBe('disadvantage');
    expect(labels(stealth.request)).toEqual([`disadvantage: ${STEALTH}`]);
    finish(table, stealth.id);
    // Another Dexterity skill, and Stealth with another ability, are not Dexterity (Stealth).
    const acrobatics = commit(table, { ability: 'dexterity', skill: 'acrobatics' });
    expect(d20(acrobatics.request)).toBe('normal');
    finish(table, acrobatics.id);
    const wisdomStealth = commit(table, { ability: 'wisdom', skill: 'stealth' });
    expect(d20(wisdomStealth.request)).toBe('normal');
  });

  it('is absent for armour without it', () => {
    const table = new Table({ content: content('fighter', 'test-leather') });
    expect(d20(commit(table, { ability: 'dexterity', skill: 'stealth' }).request)).toBe('normal');
  });

  it('does not stack with untrained armour: still two d20s, both reasons listed', () => {
    const table = new Table({ content: content('wizard', 'test-chain-mail') });
    const { request } = commit(table, { ability: 'dexterity', skill: 'stealth' });
    expect(request.terms).toEqual([{ count: 2, sides: 20, keep: { which: 'lowest', count: 1 } }]);
    expect(labels(request)).toEqual([`disadvantage: ${UNTRAINED}`, `disadvantage: ${STEALTH}`]);
  });
});

describe('with other sources of Advantage and Disadvantage (SRD 5.2.1 p. 8)', () => {
  it('cancels against a single source of Advantage, however many Disadvantages', () => {
    const table = new Table({ content: content('wizard', 'test-chain-mail') });
    const { request } = commit(table, {
      ability: 'dexterity',
      skill: 'stealth',
      advantage: 'advantage',
    });
    expect(request.terms).toEqual([{ count: 1, sides: 20 }]);
    expect(labels(request)).toEqual([
      'advantage: Game Master ruling',
      `disadvantage: ${UNTRAINED}`,
      `disadvantage: ${STEALTH}`,
    ]);
    expect(request.edges?.[0]?.provenance).toBe('gm-ruling');
  });

  it('does not stack with a GM ruling of Disadvantage', () => {
    const table = new Table({ content: content('wizard', 'test-chain-mail') });
    const { request } = commit(table, {
      ability: 'strength',
      skill: 'athletics',
      advantage: 'disadvantage',
    });
    expect(request.terms).toEqual([{ count: 2, sides: 20, keep: { which: 'lowest', count: 1 } }]);
  });

  it('cancels against Help from a proficient ally', () => {
    const table = new Table({ content: content('wizard', 'test-chain-mail') });
    const { request } = commit(table, { ability: 'strength', skill: 'athletics' }, true);
    expect(d20(request)).toBe('normal');
    expect(labels(request)).toEqual(['advantage: Help from hero', `disadvantage: ${UNTRAINED}`]);
  });

  it('cancels against tool and skill proficiency', () => {
    const raw = content('wizard', 'test-chain-mail');
    const hero = raw.creatures.get('hero')!;
    const bundle: ContentBundle = {
      ...raw,
      creatures: new Map([
        ...raw.creatures,
        ['hero', { ...hero, toolProficiencies: ['thieves-tools'] }],
      ]),
    };
    const table = new Table({ content: bundle });
    const { request } = commit(table, {
      ability: 'dexterity',
      skill: 'stealth',
      tool: 'thieves-tools',
    });
    expect(d20(request)).toBe('normal');
    expect(labels(request)).toEqual([
      'advantage: Tool and skill proficiency',
      `disadvantage: ${UNTRAINED}`,
      `disadvantage: ${STEALTH}`,
    ]);
  });
});

describe('temporary effects are used up; armour is not', () => {
  function withEffect(effect: 'inspired' | 'hindered') {
    const table = new Table({ content: content('wizard', 'test-chain-mail') });
    const a1 = table.declare('host', 'hero-1', 'improvise', [])!;
    const ref = table.start(a1, 'adjudication');
    table.ok(
      table.gm({
        type: 'ResolveWithoutRoll',
        payload: {
          ref,
          consequences: [{ category: 'temporary-effect', targetId: 'hero-1', effect }],
        },
      }),
    );
    table.ok(table.player('host', { type: 'SkipPresentation', payload: {} }));
    expect(table.state.creatures['hero-1']!.effects).toEqual([effect]);
    return table;
  }

  it('inspired cancels the armour once, then the armour penalty remains', () => {
    const table = withEffect('inspired');
    const first = commit(table, { ability: 'strength', skill: 'athletics' });
    expect(d20(first.request)).toBe('normal');
    expect(labels(first.request)).toEqual(['advantage: Inspired', `disadvantage: ${UNTRAINED}`]);
    expect(table.state.creatures['hero-1']!.effects).toEqual([]);
    finish(table, first.id);
    const second = commit(table, { ability: 'strength', skill: 'athletics' });
    expect(d20(second.request)).toBe('disadvantage');
    expect(labels(second.request)).toEqual([`disadvantage: ${UNTRAINED}`]);
  });

  it('hindered does not stack with armour, is used up, and the armour penalty remains', () => {
    const table = withEffect('hindered');
    const first = commit(table, { ability: 'dexterity', skill: 'acrobatics' });
    expect(first.request.terms).toEqual([
      { count: 2, sides: 20, keep: { which: 'lowest', count: 1 } },
    ]);
    expect(labels(first.request)).toEqual(['disadvantage: Hindered', `disadvantage: ${UNTRAINED}`]);
    expect(table.state.creatures['hero-1']!.effects).toEqual([]);
    finish(table, first.id);
    const second = commit(table, { ability: 'dexterity', skill: 'acrobatics' });
    expect(labels(second.request)).toEqual([`disadvantage: ${UNTRAINED}`]);
  });

  it('a hindered effect on a Charisma check is still used up, with no armour reason', () => {
    const table = withEffect('hindered');
    const first = commit(table, { ability: 'charisma', skill: 'persuasion' });
    expect(labels(first.request)).toEqual(['disadvantage: Hindered']);
    expect(table.state.creatures['hero-1']!.effects).toEqual([]);
  });
});

describe('rolling with Disadvantage from armour', () => {
  it('keeps the lower virtual die', () => {
    const table = new Table({ content: content('wizard', 'test-chain-mail') });
    const { id } = commit(table, { ability: 'strength', skill: 'athletics', dc: 10 });
    table.ok(table.roll('host', id));
    const roll = table.record(id).roll!;
    expect(roll.rawDice).toHaveLength(2);
    expect(roll.kept).toEqual([Math.min(...roll.rawDice.map((d) => d.value))]);
  });

  it('asks for two manual dice and keeps the lower', () => {
    const table = new Table({ content: content('wizard', 'test-chain-mail') });
    const { id } = commit(table, { ability: 'strength', skill: 'athletics', dc: 10 });
    table.rejected(
      table.roll('host', id, { method: 'manual', dice: [{ sides: 20, value: 18 }] }),
      'invalid-dice-entry',
    );
    table.ok(
      table.roll('host', id, {
        method: 'manual',
        dice: [
          { sides: 20, value: 18 },
          { sides: 20, value: 3 },
        ],
      }),
    );
    // Strength 14 (+2) and Athletics proficiency (+2): the kept 3 + 4 = 7.
    expect(table.record(id).roll).toMatchObject({ kept: [3], total: 7, success: false });
  });
});

describe('the reasons reach the table', () => {
  it('shows the armour reason in the roll prompt every player sees', () => {
    const table = new Table({ content: content('wizard', 'test-chain-mail') });
    commit(table, { ability: 'dexterity', skill: 'stealth' });
    const roll = table.session.projectFor('guest').adjudication!.roll!;
    expect(labels(roll.request)).toEqual([
      `disadvantage: ${UNTRAINED}`,
      `disadvantage: ${STEALTH}`,
    ]);
  });
});

describe('generated requests always fit their schema', () => {
  const LONG =
    'The Ancestral Ceremonial Hauberk of the Seventh Iron Duke of Westmarch, Reforged Twice'.repeat(
      3,
    );

  /** Every event, both projections and a save round-trip are schema-valid. */
  function expectValid(table: Table, content: ContentBundle, id: number) {
    const request = table.record(id).request!;
    expect(DiceRequestSchema.safeParse(request).success).toBe(true);
    for (const recorded of table.session.getEventLog()) {
      expect(GameEventSchema.safeParse(recorded.event).success, recorded.event.type).toBe(true);
    }
    for (const playerId of ['host', 'guest']) {
      expect(PlayerViewSchema.safeParse(table.session.projectFor(playerId)).success).toBe(true);
    }
    const restored = restoreSession(
      JSON.parse(JSON.stringify(createSaveFile(table.session))),
      content,
    );
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    expect(restored.session.getState()).toEqual(table.session.getState());
    expect(restored.session.getState().adjudications[String(id)]?.request).toEqual(request);
  }

  it('shortens a long armour name but keeps the explanation', () => {
    const bundle = content('wizard', 'test-chain-mail', true, { armorName: LONG });
    const table = new Table({ content: bundle });
    const { id, request } = commit(table, { ability: 'dexterity', skill: 'stealth' });
    const [untrained, stealth] = request.edges!;
    expect([...untrained!.label].length).toBeLessThanOrEqual(ROLL_EDGE_LABEL_MAX);
    expect(untrained!.label.startsWith('The Ancestral Ceremonial Hauberk')).toBe(true);
    expect(untrained!.label.endsWith('… without Heavy armor training')).toBe(true);
    expect(stealth!.label.endsWith('… (Stealth)')).toBe(true);
    expect(d20(request)).toBe('disadvantage');
    expectValid(table, bundle, id);
  });

  it('shortens a long helper name', () => {
    const bundle = content('wizard', 'test-chain-mail', true, { heroName: LONG });
    const table = new Table({ content: bundle });
    const { id, request } = commit(table, { ability: 'strength', skill: 'athletics' }, true);
    const help = request.edges!.find((edge) => edge.effect === 'advantage')!;
    expect(help.label.startsWith('Help from The Ancestral')).toBe(true);
    expect([...help.label].length).toBeLessThanOrEqual(ROLL_EDGE_LABEL_MAX);
    expect(d20(request)).toBe('normal');
    expectValid(table, bundle, id);
  });

  it('lists many helpers as one source, beside every other kind, and still cancels', () => {
    // Nine proficient helpers, a GM ruling, inspired, hindered, tool and skill, untrained armour
    // and the Stealth column: 15 sources before C2c review, 7 now (Help once).
    const bundle = content('wizard', 'test-chain-mail', true, {
      moreHeroes: 8,
      heroName: 'Companion of the Long Road',
      toolProficiencies: ['thieves-tools'],
    });
    const helpers = Array.from({ length: 9 }, (_, i) => `hero-${i + 2}`);
    const table = new Table({
      content: bundle,
      players: [
        { playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] },
        { playerId: 'guest', displayName: 'Guest', characterIds: helpers },
      ],
    });
    for (const effect of ['inspired', 'hindered'] as const) {
      const a = table.declare('host', 'hero-1', 'improvise', [])!;
      const ref = table.start(a, 'adjudication');
      table.ok(
        table.gm({
          type: 'ResolveWithoutRoll',
          payload: {
            ref,
            consequences: [{ category: 'temporary-effect', targetId: 'hero-1', effect }],
          },
        }),
      );
      table.ok(table.player('host', { type: 'SkipPresentation', payload: {} }));
    }
    const id = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    for (const characterId of helpers) {
      table.ok(
        table.player('guest', {
          type: 'Assist',
          payload: { adjudicationId: id, characterId, kind: 'assist', text: 'Together!' },
        }),
      );
    }
    table.ok(
      table.commit(id, {
        ...NO_OUTCOMES,
        ability: 'dexterity',
        skill: 'stealth',
        tool: 'thieves-tools',
        advantage: 'advantage',
      }),
    );
    const request = table.record(id).request!;
    expect(request.edges).toHaveLength(7);
    expect(labels(request)).toEqual([
      'advantage: Game Master ruling',
      'advantage: Inspired',
      'disadvantage: Hindered',
      'advantage: Tool and skill proficiency',
      expect.stringMatching(/^advantage: Help from Companion of the Long Road, .* more$/),
      `disadvantage: ${UNTRAINED}`,
      `disadvantage: ${STEALTH}`,
    ]);
    // Four sources of Advantage against three of Disadvantage: neither.
    expect(request.terms).toEqual([{ count: 1, sides: 20 }]);
    expectValid(table, bundle, id);
    // Roll, then save and reload again with the roll recorded.
    table.ok(table.roll('host', id));
    expectValid(table, bundle, id);
  });

  it('restores a save whose requests were recorded before edges existed', () => {
    const bundle = content('wizard', 'test-chain-mail');
    const table = new Table({ content: bundle });
    const { id } = commit(table, { ability: 'strength', skill: 'athletics' });
    const save = JSON.parse(JSON.stringify(createSaveFile(table.session))) as {
      state: { adjudications: Record<string, { request?: Record<string, unknown> }> };
      events: { event: { type: string; payload: { request?: Record<string, unknown> } } }[];
    };
    // Strip every `edges`, as a pre-C2c save would have none.
    delete save.state.adjudications[String(id)]!.request!['edges'];
    for (const entry of save.events) delete entry.event.payload.request?.['edges'];
    expect(JSON.stringify(save)).not.toContain('"edges"');
    const restored = restoreSession(save, bundle);
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    const request = restored.session.getState().adjudications[String(id)]!.request!;
    expect(request.edges).toBeUndefined();
    expect(d20(request)).toBe('disadvantage');
    // The restored session rolls the committed request as it stands.
    const rolled = restored.session.submit(
      { kind: 'player', playerId: 'host' },
      {
        id: 'roll-after-restore',
        type: 'RollCheck',
        payload: { adjudicationId: id, input: { method: 'virtual' } },
      },
      table.now,
    );
    expect(rolled.outcome).toBe('accepted');
  });
});
