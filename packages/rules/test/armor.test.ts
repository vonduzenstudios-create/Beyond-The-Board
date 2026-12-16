import { describe, expect, it } from 'vitest';
import {
  armorClass,
  CLASS_CORE,
  CLASS_IDS,
  defenses,
  NO_ARMOR_TRAINING,
  type ArmorClassBase,
  type ArmorSpec,
  type ArmorTraining,
  type Contribution,
  type CreatureStatistics,
  type WornEquipment,
} from '../src';

/**
 * Armor Class and armour penalties (C2a). Expected values are worked out by hand from SRD 5.2.1
 * ("Playing the Game", Armor Class, p. 7; "Equipment", Armor and Armor Training, p. 92).
 */

function stats(scores: Partial<Record<'str' | 'dex' | 'con' | 'wis', number>>): CreatureStatistics {
  return {
    abilities: {
      strength: scores.str ?? 10,
      dexterity: scores.dex ?? 10,
      constitution: scores.con ?? 10,
      intelligence: 10,
      wisdom: scores.wis ?? 10,
      charisma: 10,
    },
    proficiencyBonus: 2,
  };
}

const armor = (
  id: string,
  name: string,
  spec: Partial<ArmorSpec> & Pick<ArmorSpec, 'category' | 'baseArmorClass'>,
) => ({
  id,
  name,
  spec: { stealthDisadvantage: false, ...spec },
});
const LEATHER = armor('leather-armor', 'Leather Armor', { category: 'light', baseArmorClass: 11 });
const HALF_PLATE = armor('half-plate-armor', 'Half Plate Armor', {
  category: 'medium',
  baseArmorClass: 15,
  stealthDisadvantage: true,
});
const CHAIN_MAIL = armor('chain-mail', 'Chain Mail', {
  category: 'heavy',
  baseArmorClass: 16,
  strengthRequirement: 13,
  stealthDisadvantage: true,
});
const SHIELD = { id: 'shield', name: 'Shield', spec: { armorClassBonus: 2 } };

const ALL: ArmorTraining = { light: true, medium: true, heavy: true, shield: true };

function ac(
  s: CreatureStatistics,
  worn: WornEquipment,
  training = ALL,
  other: Contribution[] = [],
) {
  return defenses(s, 30, worn, training, other).armorClass.total;
}

describe('base Armor Class and Dexterity by category', () => {
  it('is 10 + Dexterity unarmored, penalties included', () => {
    expect(ac(stats({ dex: 14 }), {})).toBe(12);
    expect(ac(stats({ dex: 8 }), {})).toBe(9);
  });

  it('adds all of Dexterity in Light armour, penalties included', () => {
    expect(ac(stats({ dex: 17 }), { armor: LEATHER })).toBe(14);
    expect(ac(stats({ dex: 8 }), { armor: LEATHER })).toBe(10);
  });

  it('caps Dexterity at +2 in Medium armour, but never caps a penalty', () => {
    expect(ac(stats({ dex: 18 }), { armor: HALF_PLATE })).toBe(17);
    expect(ac(stats({ dex: 14 }), { armor: HALF_PLATE })).toBe(17);
    expect(ac(stats({ dex: 8 }), { armor: HALF_PLATE })).toBe(14);
  });

  it('adds no Dexterity in Heavy armour, high or low', () => {
    expect(ac(stats({ dex: 18 }), { armor: CHAIN_MAIL })).toBe(16);
    expect(ac(stats({ dex: 6 }), { armor: CHAIN_MAIL })).toBe(16);
  });

  it('shows each part with its provenance', () => {
    const result = defenses(
      stats({ dex: 18 }),
      30,
      { armor: HALF_PLATE, shield: SHIELD },
      ALL,
    ).armorClass;
    expect(result.parts).toEqual([
      { value: 15, label: 'Half Plate Armor (base 15)', provenance: 'srd-5.2.1' },
      { value: 2, label: 'Dexterity (max +2)', provenance: 'srd-5.2.1' },
      { value: 2, label: 'Shield', provenance: 'srd-5.2.1' },
    ]);
    expect(result.total).toBe(19);
    expect(result.base).toBe('half-plate-armor');
  });
});

describe('training (Armor Training, pp. 92 and 177)', () => {
  it('gives an untrained wearer the armour’s AC, with Disadvantage and no spellcasting', () => {
    const result = defenses(
      stats({ dex: 10 }),
      30,
      { armor: CHAIN_MAIL },
      { ...ALL, heavy: false },
    );
    expect(result.armorClass.total).toBe(16);
    expect(result.penalties).toEqual(
      expect.arrayContaining([
        {
          target: 'd20-tests',
          effect: 'disadvantage',
          abilities: ['strength', 'dexterity'],
          label: 'Chain Mail without Heavy armor training',
          provenance: 'srd-5.2.1',
        },
        {
          target: 'spellcasting',
          effect: 'blocked',
          label: 'Chain Mail without Heavy armor training',
          provenance: 'srd-5.2.1',
        },
      ]),
    );
  });

  it('gives no AC for an untrained Shield, and says so', () => {
    const result = defenses(stats({ dex: 14 }), 30, { shield: SHIELD }, { ...ALL, shield: false });
    expect(result.armorClass.total).toBe(12);
    expect(result.ignored).toEqual(['Shield gives no Armor Class without Shield training']);
    expect(result.penalties).toEqual([]);
  });

  it('keeps armour and Shield training distinct', () => {
    const lightOnly = { ...NO_ARMOR_TRAINING, light: true };
    const result = defenses(stats({ dex: 14 }), 30, { armor: LEATHER, shield: SHIELD }, lightOnly);
    expect(result.armorClass.total).toBe(13);
    expect(result.penalties).toEqual([]);
    const shieldOnly = { ...NO_ARMOR_TRAINING, shield: true };
    const other = defenses(stats({ dex: 14 }), 30, { armor: LEATHER, shield: SHIELD }, shieldOnly);
    expect(other.armorClass.total).toBe(15);
    expect(other.penalties.map((p) => p.target)).toEqual(['d20-tests', 'spellcasting']);
  });

  it('lists each class’s training from its Core Traits table', () => {
    const table = Object.fromEntries(
      CLASS_IDS.map((id) => {
        const t = CLASS_CORE[id].armorTraining;
        return [
          id,
          (['light', 'medium', 'heavy', 'shield'] as const).filter((k) => t[k]).join(' '),
        ];
      }),
    );
    expect(table).toEqual({
      barbarian: 'light medium shield',
      bard: 'light',
      cleric: 'light medium shield',
      druid: 'light shield',
      fighter: 'light medium heavy shield',
      monk: '',
      paladin: 'light medium heavy shield',
      ranger: 'light medium shield',
      rogue: 'light',
      sorcerer: '',
      warlock: 'light',
      wizard: '',
    });
  });
});

describe('Strength and Stealth columns', () => {
  it('slows a wearer below the Strength score by 10 feet', () => {
    expect(defenses(stats({ str: 12 }), 30, { armor: CHAIN_MAIL }, ALL).speed).toEqual({
      total: 20,
      parts: [
        { value: 30, label: 'Speed', provenance: 'srd-5.2.1' },
        { value: -10, label: 'Chain Mail (Strength 13)', provenance: 'srd-5.2.1' },
      ],
    });
    expect(defenses(stats({ str: 13 }), 30, { armor: CHAIN_MAIL }, ALL).speed.total).toBe(30);
  });

  it('gives Disadvantage on Dexterity (Stealth) only for armour with that column', () => {
    const chain = defenses(stats({ str: 15 }), 30, { armor: CHAIN_MAIL }, ALL).penalties;
    expect(chain).toEqual([
      {
        target: 'ability-check',
        effect: 'disadvantage',
        ability: 'dexterity',
        skill: 'stealth',
        label: 'Chain Mail',
        provenance: 'srd-5.2.1',
      },
    ]);
    expect(defenses(stats({}), 30, { armor: LEATHER }, ALL).penalties).toEqual([]);
  });
});

describe('competing base calculations (Armor Class, pp. 7 and 25)', () => {
  // Shaped like a Barbarian's Unarmored Defense (p. 29): no armour, a Shield allowed.
  const barbarian: ArmorClassBase = {
    id: 'barbarian-unarmored-defense',
    label: 'Unarmored Defense',
    provenance: 'srd-5.2.1',
    base: 10,
    abilities: ['dexterity', 'constitution'],
    requires: { noArmor: true },
  };
  // Shaped like a Monk's (p. 50): no armour and no Shield.
  const monk: ArmorClassBase = {
    id: 'monk-unarmored-defense',
    label: 'Unarmored Defense',
    provenance: 'srd-5.2.1',
    base: 10,
    abilities: ['dexterity', 'wisdom'],
    requires: { noArmor: true, noShield: true },
  };
  const offer = (base: ArmorClassBase): Contribution => ({ target: 'armor-class-base', base });
  const tough = stats({ dex: 14, con: 16, wis: 12 });

  it('uses the highest eligible base by default and lists the others', () => {
    const result = defenses(tough, 30, {}, ALL, [offer(barbarian), offer(monk)]).armorClass;
    expect(result.total).toBe(15);
    expect(result.base).toBe('barbarian-unarmored-defense');
    expect(result.selectedBy).toBe('highest');
    expect(result.eligible.map((e) => [e.id, e.total])).toEqual([
      ['barbarian-unarmored-defense', 15],
      ['monk-unarmored-defense', 13],
      ['unarmored', 12],
    ]);
  });

  it('uses an explicitly chosen eligible base, even a lower one', () => {
    const result = defenses(tough, 30, {}, ALL, [offer(barbarian)], 'unarmored').armorClass;
    expect(result.total).toBe(12);
    expect(result.selectedBy).toBe('chosen');
  });

  it('never stacks two bases', () => {
    const result = defenses(tough, 30, {}, ALL, [offer(barbarian), offer(monk)]).armorClass;
    expect(result.parts.filter((part) => part.label.includes('(base')).length).toBe(1);
  });

  it('drops bases the worn equipment rules out', () => {
    const shielded = defenses(tough, 30, { shield: SHIELD }, ALL, [offer(barbarian), offer(monk)]);
    expect(shielded.armorClass.eligible.map((e) => e.id)).toEqual([
      'barbarian-unarmored-defense',
      'unarmored',
    ]);
    expect(shielded.armorClass.total).toBe(17);
    const armored = defenses(tough, 30, { armor: LEATHER }, ALL, [offer(barbarian)]);
    expect(armored.armorClass.eligible.map((e) => e.id)).toEqual(['leather-armor']);
    expect(() => armorClass(tough, { armor: LEATHER }, [offer(barbarian)], 'unarmored')).toThrow(
      'not an eligible',
    );
    expect(() => armorClass(tough, {}, [], 'mage-armor')).toThrow('not an eligible');
  });
});
