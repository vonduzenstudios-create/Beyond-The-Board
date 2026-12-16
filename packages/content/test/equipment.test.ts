import { describe, expect, it } from 'vitest';
import breastplate from '../../../content/items/breastplate.json';
import chainMail from '../../../content/items/chain-mail.json';
import chainShirt from '../../../content/items/chain-shirt.json';
import halfPlateArmor from '../../../content/items/half-plate-armor.json';
import hideArmor from '../../../content/items/hide-armor.json';
import leatherArmor from '../../../content/items/leather-armor.json';
import paddedArmor from '../../../content/items/padded-armor.json';
import plateArmor from '../../../content/items/plate-armor.json';
import ringMail from '../../../content/items/ring-mail.json';
import scaleMail from '../../../content/items/scale-mail.json';
import shield from '../../../content/items/shield.json';
import splintArmor from '../../../content/items/splint-armor.json';
import studdedLeatherArmor from '../../../content/items/studded-leather-armor.json';
import {
  characterDefenses,
  ItemDefinitionSchema,
  loadContent,
  type CreatureTemplate,
  type ItemDefinition,
} from '../src';
import { creatureData, rawContent } from './fixtures';

/**
 * Item definitions and starting armour (C2a). The SRD table below is copied from SRD 5.2.1,
 * "Equipment", Armor table (p. 92), not from the content files it checks; the four characters'
 * expected Armor Class and Speed were worked out by hand.
 */

const FILES = [
  breastplate,
  chainMail,
  chainShirt,
  halfPlateArmor,
  hideArmor,
  leatherArmor,
  paddedArmor,
  plateArmor,
  ringMail,
  scaleMail,
  shield,
  splintArmor,
  studdedLeatherArmor,
];

// id: [category, AC, Strength, Stealth disadvantage, weight lb, cost GP]
const SRD_ARMOR: Record<string, [string, number, number | null, boolean, number, number]> = {
  'padded-armor': ['light', 11, null, true, 8, 5],
  'leather-armor': ['light', 11, null, false, 10, 10],
  'studded-leather-armor': ['light', 12, null, false, 13, 45],
  'hide-armor': ['medium', 12, null, false, 12, 10],
  'chain-shirt': ['medium', 13, null, false, 20, 50],
  'scale-mail': ['medium', 14, null, true, 45, 50],
  breastplate: ['medium', 14, null, false, 20, 400],
  'half-plate-armor': ['medium', 15, null, true, 40, 750],
  'ring-mail': ['heavy', 14, null, true, 40, 30],
  'chain-mail': ['heavy', 16, 13, true, 55, 75],
  'splint-armor': ['heavy', 17, 15, true, 60, 200],
  'plate-armor': ['heavy', 18, 15, true, 65, 1500],
};

function items(): ReadonlyMap<string, ItemDefinition> {
  return new Map(
    FILES.map((data) => {
      const item = ItemDefinitionSchema.parse(data);
      return [item.id, item];
    }),
  );
}

function load(characters: Record<string, unknown>[], extraItems: { id: string }[] = []) {
  const raw = rawContent();
  return loadContent({
    ...raw,
    creatures: [
      ...raw.creatures,
      ...characters.map((data) => ({ path: `creatures/${String(data['id'])}.json`, data })),
    ],
    items: [...FILES, ...extraItems].map((data) => ({ path: `items/${data.id}.json`, data })),
  });
}

function character(
  id: string,
  classId: string,
  abilities: [number, number, number, number, number, number],
  equipment: { item: string; equipped?: boolean }[],
): Record<string, unknown> {
  const [strength, dexterity, constitution, intelligence, wisdom, charisma] = abilities;
  return creatureData(id, {
    abilities: { strength, dexterity, constitution, intelligence, wisdom, charisma },
    character: { classes: [{ class: classId, level: 5 }], equipment },
  });
}

function template(data: Record<string, unknown>): CreatureTemplate {
  const result = load([data]);
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle.creatures.get(String(data['id']))!;
}

function problems(data: Record<string, unknown>): string[] {
  const result = load([data]);
  return result.ok ? [] : result.problems.map((p) => p.message);
}

describe('SRD armour and Shield definitions (Armor table, p. 92)', () => {
  it('match the table for all twelve armours', () => {
    const loaded = items();
    expect([...loaded.values()].filter((i) => i.kind === 'armor')).toHaveLength(12);
    for (const [id, [category, ac, strength, stealth, weight, gp]] of Object.entries(SRD_ARMOR)) {
      const item = loaded.get(id);
      expect(item?.kind, id).toBe('armor');
      if (item?.kind !== 'armor') continue;
      expect(item.armor, id).toEqual({
        category,
        baseArmorClass: ac,
        ...(strength === null ? {} : { strengthRequirement: strength }),
        stealthDisadvantage: stealth,
      });
      expect([item.weightLb, (item.costCp ?? NaN) / 100, item.provenance], id).toEqual([
        weight,
        gp,
        'srd-5.2.1',
      ]);
    }
  });

  it('give the Shield +2, 6 lb and 10 GP', () => {
    const item = items().get('shield');
    expect(item).toMatchObject({
      kind: 'shield',
      shield: { armorClassBonus: 2 },
      weightLb: 6,
      costCp: 1000,
    });
  });
});

describe('four level-five characters’ starting armour', () => {
  const FIGHTER = character(
    'fighter-5',
    'fighter',
    [16, 14, 15, 10, 12, 8],
    [
      { item: 'chain-mail', equipped: true },
      { item: 'shield', equipped: true },
    ],
  );
  const ROGUE = character(
    'rogue-5',
    'rogue',
    [8, 17, 14, 13, 12, 10],
    [{ item: 'leather-armor', equipped: true }],
  );
  const CLERIC = character(
    'cleric-5',
    'cleric',
    [14, 10, 14, 10, 17, 12],
    [
      { item: 'scale-mail', equipped: true },
      { item: 'shield', equipped: true },
    ],
  );
  const WIZARD = character('wizard-5', 'wizard', [8, 14, 12, 17, 12, 10], []);

  it('Fighter: Chain Mail 16 + Shield 2 = 18, Speed 30 (Strength 16 meets 13), Stealth Disadvantage', () => {
    const d = characterDefenses(template(FIGHTER), { items: items() })!;
    expect(d.armorClass.total).toBe(18);
    expect(d.speed.total).toBe(30);
    expect(d.penalties.map((p) => p.target)).toEqual(['ability-check']);
  });

  it('Rogue: Leather 11 + Dexterity 3 = 14, no penalties', () => {
    const d = characterDefenses(template(ROGUE), { items: items() })!;
    expect(d.armorClass.total).toBe(14);
    expect(d.penalties).toEqual([]);
  });

  it('Cleric: Scale Mail 14 + Dexterity 0 + Shield 2 = 16, Stealth Disadvantage', () => {
    const d = characterDefenses(template(CLERIC), { items: items() })!;
    expect(d.armorClass.total).toBe(16);
    expect(d.penalties.map((p) => p.target)).toEqual(['ability-check']);
  });

  it('Wizard: unarmored 10 + Dexterity 2 = 12', () => {
    const d = characterDefenses(template(WIZARD), { items: items() })!;
    expect(d.armorClass.total).toBe(12);
    expect(d.armorClass.base).toBe('unarmored');
  });
});

describe('carried, untrained and weak wearers', () => {
  it('gives carried, unequipped armour and Shields no benefit', () => {
    const data = character(
      'w',
      'wizard',
      [8, 14, 12, 17, 12, 10],
      [{ item: 'leather-armor' }, { item: 'plate-armor' }, { item: 'shield' }, { item: 'shield' }],
    );
    const d = characterDefenses(template(data), { items: items() })!;
    expect(d.armorClass.total).toBe(12);
    expect(d.penalties).toEqual([]);
    expect(d.ignored).toEqual([]);
  });

  it('gives an untrained Wizard in Leather Armor its AC, with Disadvantage and no spellcasting', () => {
    const data = character(
      'w',
      'wizard',
      [8, 14, 12, 17, 12, 10],
      [{ item: 'leather-armor', equipped: true }],
    );
    const d = characterDefenses(template(data), { items: items() })!;
    expect(d.armorClass.total).toBe(13);
    expect(d.penalties.map((p) => p.target)).toEqual(['d20-tests', 'spellcasting']);
  });

  it('gives a Rogue’s untrained Shield nothing', () => {
    const data = character(
      'r',
      'rogue',
      [8, 17, 14, 13, 12, 10],
      [
        { item: 'leather-armor', equipped: true },
        { item: 'shield', equipped: true },
      ],
    );
    const d = characterDefenses(template(data), { items: items() })!;
    expect(d.armorClass.total).toBe(14);
    expect(d.ignored).toEqual(['Shield gives no Armor Class without Shield training']);
  });

  it('slows a Strength 12 Cleric in Plate (untrained: Heavy) by 10 feet', () => {
    const data = character(
      'c',
      'cleric',
      [12, 10, 14, 10, 17, 12],
      [{ item: 'plate-armor', equipped: true }],
    );
    const d = characterDefenses(template(data), { items: items() })!;
    expect(d.armorClass.total).toBe(18);
    expect(d.speed.total).toBe(20);
    expect(d.penalties.map((p) => p.target)).toEqual([
      'd20-tests',
      'spellcasting',
      'ability-check',
    ]);
  });

  it('accepts an explicit choice among eligible bases', () => {
    const data = character(
      'b',
      'barbarian',
      [16, 14, 16, 8, 10, 8],
      [{ item: 'shield', equipped: true }],
    );
    const unarmoredDefense = {
      target: 'armor-class-base' as const,
      base: {
        id: 'unarmored-defense',
        label: 'Unarmored Defense',
        provenance: 'srd-5.2.1' as const,
        base: 10,
        abilities: ['dexterity', 'constitution'] as const,
        requires: { noArmor: true },
      },
    };
    const t = template(data);
    expect(
      characterDefenses(t, { items: items() }, { other: [unarmoredDefense] })!.armorClass.total,
    ).toBe(17);
    expect(
      characterDefenses(t, { items: items() }, { other: [unarmoredDefense], choose: 'unarmored' })!
        .armorClass.total,
    ).toBe(14);
  });
});

describe('invalid starting equipment is rejected', () => {
  it('two equipped suits of armour', () => {
    const data = character(
      'f',
      'fighter',
      [16, 14, 15, 10, 12, 8],
      [
        { item: 'chain-mail', equipped: true },
        { item: 'leather-armor', equipped: true },
      ],
    );
    expect(problems(data)).toEqual(['only one suit of armor can be equipped at a time']);
  });

  it('two equipped Shields', () => {
    const data = character(
      'f',
      'fighter',
      [16, 14, 15, 10, 12, 8],
      [
        { item: 'shield', equipped: true },
        { item: 'shield', equipped: true },
      ],
    );
    expect(problems(data)).toEqual(['only one Shield can be equipped at a time']);
  });

  it('an unknown item', () => {
    const data = character('f', 'fighter', [16, 14, 15, 10, 12, 8], [{ item: 'mithral-plate' }]);
    expect(problems(data)).toEqual(['character.equipment.0: unknown item "mithral-plate"']);
  });

  it('an item definition with a bad armour column', () => {
    expect(
      ItemDefinitionSchema.safeParse({
        ...chainMail,
        armor: { ...chainMail.armor, category: 'mythic' },
      }).success,
    ).toBe(false);
    expect(ItemDefinitionSchema.safeParse({ ...shield, kind: 'weapon' }).success).toBe(false);
  });
});

describe('stat blocks and existing content', () => {
  it('derive no character defenses for a template without a character section', () => {
    expect(characterDefenses(template(creatureData('plain')), { items: items() })).toBeUndefined();
  });
});

describe('equipment provenance through the content pipeline', () => {
  const BONE_LAMELLAR = {
    schemaVersion: 1,
    id: 'bone-lamellar',
    name: 'Bone Lamellar',
    provenance: 'homebrew',
    kind: 'armor',
    weightLb: 30,
    costCp: 4000,
    armor: {
      category: 'medium',
      baseArmorClass: 13,
      strengthRequirement: 14,
      stealthDisadvantage: true,
    },
  };
  const KITE_SHIELD = {
    schemaVersion: 1,
    id: 'kite-shield',
    name: 'Kite Shield',
    provenance: 'homebrew',
    kind: 'shield',
    weightLb: 8,
    costCp: 2000,
    shield: { armorClassBonus: 3 },
  };

  function loaded(data: Record<string, unknown>) {
    const result = load([data], [BONE_LAMELLAR, KITE_SHIELD]);
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
    return { t: result.bundle.creatures.get(String(data['id']))!, items: result.bundle.items };
  }

  it('attributes a homebrew armour and Shield’s authored values to homebrew', () => {
    const { t, items: bundleItems } = loaded(
      character(
        'f',
        'fighter',
        [10, 16, 14, 10, 12, 8],
        [
          { item: 'bone-lamellar', equipped: true },
          { item: 'kite-shield', equipped: true },
        ],
      ),
    );
    const d = characterDefenses(t, { items: bundleItems })!;
    expect(d.armorClass.total).toBe(18);
    expect(d.armorClass.parts).toEqual([
      { value: 13, label: 'Bone Lamellar (base 13)', provenance: 'homebrew' },
      { value: 2, label: 'Dexterity (max +2)', provenance: 'srd-5.2.1' },
      { value: 3, label: 'Kite Shield', provenance: 'homebrew' },
    ]);
    expect(d.penalties).toEqual([
      expect.objectContaining({
        target: 'ability-check',
        skill: 'stealth',
        provenance: 'homebrew',
      }),
    ]);
    // The 10-foot reduction below the Strength score is the SRD's rule, whatever the armour.
    expect(d.speed.parts.at(-1)).toEqual({
      value: -10,
      label: 'Bone Lamellar (Strength 14)',
      provenance: 'srd-5.2.1',
    });
  });

  it('keeps SRD armour and Shield attributed to the SRD', () => {
    const { t, items: bundleItems } = loaded(
      character(
        'f',
        'fighter',
        [16, 14, 15, 10, 12, 8],
        [
          { item: 'chain-mail', equipped: true },
          { item: 'shield', equipped: true },
        ],
      ),
    );
    const d = characterDefenses(t, { items: bundleItems })!;
    expect(d.armorClass.parts).toEqual([
      { value: 16, label: 'Chain Mail (base 16)', provenance: 'srd-5.2.1' },
      { value: 2, label: 'Shield', provenance: 'srd-5.2.1' },
    ]);
    expect(d.penalties.map((p) => p.provenance)).toEqual(['srd-5.2.1']);
  });
});
