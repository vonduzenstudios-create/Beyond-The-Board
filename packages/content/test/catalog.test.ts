import { describe, expect, it } from 'vitest';
import { characterDefenses, characterLoad, ItemDefinitionSchema, loadContent } from '../src';
import { creatureData, rawContent } from './fixtures';

/**
 * Starting quantities, packs, coins and carrying capacity through the content pipeline (C2b).
 * The item definitions here are small test fixtures, not the SRD catalog (which the server tests
 * check against the SRD table); expected weights are worked out by hand.
 */

const gear = (id: string, weightLb: number, provenance = 'srd-5.2.1') => ({
  schemaVersion: 1,
  id,
  name: id[0]!.toUpperCase() + id.slice(1),
  kind: 'gear',
  provenance,
  weightLb,
  costCp: 10,
});

const pack = (id: string, weightLb: number, contents: { item: string; quantity: number }[]) => ({
  schemaVersion: 1,
  id,
  name: `${id} pack`,
  kind: 'pack',
  provenance: 'srd-5.2.1',
  weightLb,
  costCp: 1000,
  contents,
});

const ITEMS: Record<string, unknown>[] = [
  gear('backpack', 5),
  gear('rope', 5),
  gear('torch', 1),
  gear('mirror', 0.5),
  gear('candle', 0),
  gear('charm', 0.25, 'homebrew'),
  pack('trail', 21, [
    { item: 'backpack', quantity: 1 },
    { item: 'rope', quantity: 1 },
    { item: 'torch', quantity: 10 },
    { item: 'mirror', quantity: 2 },
  ]),
  {
    schemaVersion: 1,
    id: 'plate',
    name: 'Plate',
    kind: 'armor',
    provenance: 'srd-5.2.1',
    weightLb: 65,
    costCp: 150000,
    armor: {
      category: 'heavy',
      baseArmorClass: 18,
      strengthRequirement: 15,
      stealthDisadvantage: true,
    },
  },
];

function load(
  characterSection: Record<string, unknown>,
  extra: Record<string, unknown> = {},
  items = ITEMS,
) {
  const raw = rawContent();
  const data = creatureData('c2b-hero', {
    abilities: {
      strength: 10,
      dexterity: 10,
      constitution: 10,
      intelligence: 10,
      wisdom: 10,
      charisma: 10,
    },
    character: { classes: [{ class: 'fighter', level: 1 }], ...characterSection },
    ...extra,
  });
  return loadContent({
    ...raw,
    creatures: [...raw.creatures, { path: 'creatures/c2b-hero.json', data }],
    items: items.map((item) => ({ path: `items/${String(item['id'])}.json`, data: item })),
  });
}

function heroLoad(characterSection: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const result = load(characterSection, extra);
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return characterLoad(result.bundle.creatures.get('c2b-hero')!, result.bundle.items)!;
}

function problems(
  characterSection: Record<string, unknown>,
  extra: Record<string, unknown> = {},
  items = ITEMS,
): string[] {
  const result = load(characterSection, extra, items);
  return result.ok ? [] : result.problems.map((p) => `${p.path}: ${p.message}`);
}

describe('quantities and packs', () => {
  it('multiplies weight by quantity, quantity 1 by default', () => {
    const l = heroLoad({ equipment: [{ item: 'torch', quantity: 3 }, { item: 'rope' }] });
    expect(l.carried.totalLb).toBe(8);
    expect(l.carried.lines.map((x) => [x.label, x.quantity, x.lb])).toEqual([
      ['Torch', 3, 3],
      ['Rope', 1, 5],
    ]);
  });

  it('expands a pack into its contents and never weighs the pack itself', () => {
    const l = heroLoad({ equipment: [{ item: 'trail' }] });
    expect(l.carried.totalLb).toBe(21);
    expect(l.carried.lines.map((x) => [x.label, x.itemId, x.quantity, x.lb])).toEqual([
      ['Backpack (trail pack)', 'backpack', 1, 5],
      ['Rope (trail pack)', 'rope', 1, 5],
      ['Torch (trail pack)', 'torch', 10, 10],
      ['Mirror (trail pack)', 'mirror', 2, 1],
    ]);
    expect(l.carried.lines.some((x) => x.itemId === 'trail')).toBe(false);
  });

  it('multiplies a pack’s contents by the pack’s quantity', () => {
    const l = heroLoad({ equipment: [{ item: 'trail', quantity: 2 }] });
    expect(l.carried.totalLb).toBe(42);
    expect(l.carried.lines.find((x) => x.itemId === 'torch')?.quantity).toBe(20);
  });

  it('adds loose items beside a pack without merging or double counting', () => {
    const l = heroLoad({ equipment: [{ item: 'trail' }, { item: 'torch', quantity: 2 }] });
    expect(l.carried.totalLb).toBe(23);
  });

  it('counts worn armour as carried weight', () => {
    const l = heroLoad(
      { equipment: [{ item: 'plate', equipped: true }] },
      {
        abilities: {
          strength: 15,
          dexterity: 10,
          constitution: 10,
          intelligence: 10,
          wisdom: 10,
          charisma: 10,
        },
      },
    );
    expect(l.carried.totalLb).toBe(65);
  });

  it('keeps each line’s own provenance, including inside packs', () => {
    const l = heroLoad({ equipment: [{ item: 'trail' }, { item: 'charm', quantity: 2 }] });
    expect(l.carried.lines.map((x) => x.provenance)).toEqual([
      'srd-5.2.1',
      'srd-5.2.1',
      'srd-5.2.1',
      'srd-5.2.1',
      'homebrew',
    ]);
    expect(l.carried.totalLb).toBe(21.5);
  });

  it('weighs zero-weight items as nothing but still lists them', () => {
    const l = heroLoad({ equipment: [{ item: 'candle', quantity: 10 }] });
    expect(l.carried.totalLb).toBe(0);
    expect(l.carried.lines).toEqual([
      {
        label: 'Candle',
        itemId: 'candle',
        quantity: 10,
        unitLb: 0,
        lb: 0,
        provenance: 'srd-5.2.1',
      },
    ]);
  });
});

describe('coins', () => {
  it('weighs starting coins at fifty to the pound', () => {
    const l = heroLoad({ equipment: [{ item: 'rope' }], coins: { gp: 15, sp: 10 } });
    expect(l.carried.totalLb).toBe(5.5);
    expect(l.carried.lines.at(-1)).toMatchObject({ label: 'Coins', quantity: 25, lb: 0.5 });
  });

  it('rejects negative or fractional coins', () => {
    expect(problems({ coins: { gp: -1 } })).not.toEqual([]);
    expect(problems({ coins: { sp: 0.5 } })).not.toEqual([]);
  });
});

describe('carrying capacity by Strength and size', () => {
  const STR = (strength: number) => ({
    abilities: {
      strength,
      dexterity: 10,
      constitution: 10,
      intelligence: 10,
      wisdom: 10,
      charisma: 10,
    },
  });

  it('is Strength × 15 for a Medium or Small character', () => {
    expect(heroLoad({}, STR(10)).capacity.carryLb).toBe(150);
    expect(heroLoad({}, { ...STR(8), size: 'small' }).capacity.carryLb).toBe(120);
    expect(heroLoad({}, STR(10)).capacity.dragLiftPushLb).toBe(300);
  });

  it('is Strength × 7.5 for a Tiny one and × 30 for a Large one', () => {
    expect(heroLoad({}, { ...STR(3), size: 'tiny' }).capacity.carryLb).toBe(22.5);
    expect(heroLoad({}, { ...STR(10), size: 'large' }).capacity.carryLb).toBe(300);
  });

  it('accepts a load of exactly the capacity and rejects one coin more', () => {
    // Strength 1, Medium: 15 lb. Three Ropes weigh 15 lb.
    expect(problems({ equipment: [{ item: 'rope', quantity: 3 }] }, STR(1))).toEqual([]);
    expect(heroLoad({ equipment: [{ item: 'rope', quantity: 3 }] }, STR(1)).withinCapacity).toBe(
      true,
    );
    expect(
      problems({ equipment: [{ item: 'rope', quantity: 3 }], coins: { cp: 1 } }, STR(1)),
    ).toEqual([
      'creatures/c2b-hero: starting equipment weighs 15.02 lb, more than the 15 lb this character can carry',
    ]);
  });

  it('rejects a Tiny character over Strength × 7.5', () => {
    // Strength 2, Tiny: 15 lb; four Ropes weigh 20 lb.
    expect(
      problems({ equipment: [{ item: 'rope', quantity: 4 }] }, { ...STR(2), size: 'tiny' }),
    ).toEqual([
      'creatures/c2b-hero: starting equipment weighs 20 lb, more than the 15 lb this character can carry',
    ]);
  });
});

describe('invalid configurations', () => {
  it('rejects a zero, negative or fractional quantity', () => {
    for (const quantity of [0, -1, 1.5]) {
      expect(problems({ equipment: [{ item: 'rope', quantity }] }), String(quantity)).not.toEqual(
        [],
      );
    }
  });

  it('rejects equipping gear or a pack', () => {
    expect(problems({ equipment: [{ item: 'rope', equipped: true }] })).toEqual([
      'creatures/c2b-hero: character.equipment.0: only armor or a Shield can be equipped, not "rope"',
    ]);
    expect(problems({ equipment: [{ item: 'trail', equipped: true }] })).toEqual([
      'creatures/c2b-hero: character.equipment.0: only armor or a Shield can be equipped, not "trail"',
    ]);
  });

  it('rejects an equipped quantity above 1', () => {
    expect(
      problems(
        { equipment: [{ item: 'plate', quantity: 2, equipped: true }] },
        {
          abilities: {
            strength: 20,
            dexterity: 10,
            constitution: 10,
            intelligence: 10,
            wisdom: 10,
            charisma: 10,
          },
        },
      ),
    ).toEqual([
      'creatures/c2b-hero: character.equipment.0: an equipped item has quantity 1; list spares separately',
    ]);
  });

  it('rejects a pack with unknown, nested or repeated contents, or the wrong weight', () => {
    const broken = [
      ...ITEMS,
      pack('ghost', 1, [{ item: 'nothing', quantity: 1 }]),
      pack('nested', 21, [{ item: 'trail', quantity: 1 }]),
      pack('twice', 2, [
        { item: 'torch', quantity: 1 },
        { item: 'torch', quantity: 1 },
      ]),
      pack('heavy', 99, [{ item: 'rope', quantity: 1 }]),
    ];
    expect(problems({}, {}, broken)).toEqual([
      'items/ghost: contents.0: unknown item "nothing"',
      'items/nested: contents.0: a pack cannot contain another pack',
      'items/twice: contents.1: "torch" listed twice',
      'items/heavy: weight 99 lb is not the sum of its contents (5 lb)',
    ]);
  });

  it('rejects an item weight finer than a hundredth of a pound', () => {
    expect(ItemDefinitionSchema.safeParse(gear('dust', 0.005)).success).toBe(false);
    expect(ItemDefinitionSchema.safeParse(gear('mirror', 0.5)).success).toBe(true);
    expect(ItemDefinitionSchema.safeParse(pack('empty', 0, [])).success).toBe(false);
  });
});

describe('malformed authored equipment is rejected, not silently altered', () => {
  it('rejects unknown coin denominations in a character section', () => {
    expect(problems({ coins: { gold: 100 } })).not.toEqual([]);
    expect(problems({ coins: { gold: 100, sp: 5 } })).not.toEqual([]);
  });

  it('rejects a misspelled equipment quantity instead of defaulting it to 1', () => {
    const result = problems({ equipment: [{ item: 'torch', qty: 10 }] });
    expect(result).toHaveLength(1);
    expect(result[0]).toContain('qty');
  });

  it('rejects misspelled pack content properties', () => {
    const items = [...ITEMS, pack('typo', 5, [{ item: 'rope', quantity: 1 }])].map((item) =>
      item['id'] === 'typo' ? { ...item, contents: [{ item: 'rope', quantity: 1, qty: 3 }] } : item,
    );
    expect(problems({}, {}, items).some((p) => p.includes('qty'))).toBe(true);
    expect(
      ItemDefinitionSchema.safeParse({
        ...pack('typo2', 5, []),
        contents: [{ itme: 'rope', quantity: 1 }],
      }).success,
    ).toBe(false);
  });

  it('still defaults quantity to 1 and coins to zero for valid entries', () => {
    const l = heroLoad({
      equipment: [{ item: 'rope' }, { item: 'torch', equipped: false }],
      coins: { sp: 50 },
    });
    expect(l.carried.lines.map((x) => x.quantity)).toEqual([1, 1, 50]);
    expect(l.carried.totalLb).toBe(7);
  });
});

describe('C2a behaviour is unchanged', () => {
  it('still derives Armor Class with gear and packs carried beside the armour', () => {
    const result = load(
      { equipment: [{ item: 'plate', equipped: true }, { item: 'trail' }] },
      {
        abilities: {
          strength: 15,
          dexterity: 10,
          constitution: 10,
          intelligence: 10,
          wisdom: 10,
          charisma: 10,
        },
      },
    );
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
    const hero = result.bundle.creatures.get('c2b-hero')!;
    expect(characterDefenses(hero, result.bundle.items)?.armorClass.total).toBe(18);
    expect(characterLoad(hero, result.bundle.items)?.carried.totalLb).toBe(86);
  });

  it('defaults a C2a character section to no coins and quantity 1', () => {
    const l = heroLoad({ equipment: [{ item: 'rope' }] });
    expect(l.carried.lines).toHaveLength(1);
    expect(l.carried.lines[0]?.quantity).toBe(1);
  });
});
