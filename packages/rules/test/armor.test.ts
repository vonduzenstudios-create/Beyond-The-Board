import { describe, expect, it } from 'vitest';
import {
  armorClass,
  CLASS_CORE,
  CLASS_IDS,
  armorCheckEdges,
  boundedLabel,
  DiceRequestSchema,
  RollEdgeSchema,
  helpLabel,
  ROLL_EDGE_LABEL_MAX,
  defenses,
  derivedSpeed,
  edgeOf,
  NO_ARMOR_TRAINING,
  SPEED_FLOOR_LABEL,
  totalOf,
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
  provenance: 'srd-5.2.1' as const,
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
const SHIELD = {
  id: 'shield',
  name: 'Shield',
  provenance: 'srd-5.2.1' as const,
  spec: { armorClassBonus: 2 },
};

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
        label: 'Chain Mail (Stealth)',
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

describe('derived Speed reconciles with its parts', () => {
  const slow = (value: number): Contribution => ({
    target: 'speed',
    value,
    label: `Slowed ${value}`,
    provenance: 'srd-5.2.1',
  });

  it('adds an explicit floor part when reductions would go below 0', () => {
    const result = derivedSpeed(5, [slow(-10)]);
    expect(result.total).toBe(0);
    expect(result.parts).toEqual([
      { value: 5, label: 'Speed', provenance: 'srd-5.2.1' },
      { value: -10, label: 'Slowed -10', provenance: 'srd-5.2.1' },
      { value: 5, label: SPEED_FLOOR_LABEL, provenance: 'implementation' },
    ]);
  });

  it('adds no floor part at exactly 0 or above', () => {
    expect(derivedSpeed(10, [slow(-10)]).parts.map((p) => p.label)).toEqual([
      'Speed',
      'Slowed -10',
    ]);
    expect(derivedSpeed(10, [slow(-10)]).total).toBe(0);
    expect(derivedSpeed(30, [slow(-10)]).total).toBe(20);
    expect(derivedSpeed(30, []).parts).toEqual([
      { value: 30, label: 'Speed', provenance: 'srd-5.2.1' },
    ]);
  });

  it('always satisfies totalOf(parts) === total', () => {
    for (const speed of [0, 5, 10, 25, 30, 40]) {
      for (const cuts of [[], [-10], [-10, -10], [-10, -20, -30], [5, -40]]) {
        const result = derivedSpeed(speed, cuts.map(slow));
        expect(result.total, `${speed} ${cuts.join(',')}`).toBe(
          Math.max(0, speed + cuts.reduce((a, b) => a + b, 0)),
        );
        expect(totalOf(result.parts), `${speed} ${cuts.join(',')}`).toBe(result.total);
      }
    }
  });

  it('reconciles through defenses() for a weak wearer of heavy armour', () => {
    const speed = defenses(stats({ str: 8 }), 5, { armor: CHAIN_MAIL }, ALL).speed;
    expect(speed.total).toBe(0);
    expect(totalOf(speed.parts)).toBe(0);
  });
});

describe('equipment provenance', () => {
  const HOMEBREW_ARMOR = {
    id: 'bone-lamellar',
    name: 'Bone Lamellar',
    provenance: 'homebrew' as const,
    spec: {
      category: 'medium' as const,
      baseArmorClass: 13,
      strengthRequirement: 14,
      stealthDisadvantage: true,
    },
  };
  const HOMEBREW_SHIELD = {
    id: 'kite-shield',
    name: 'Kite Shield',
    provenance: 'homebrew' as const,
    spec: { armorClassBonus: 3 },
  };

  it('attributes authored values to the item and universal rules to the SRD', () => {
    const result = defenses(
      stats({ str: 10, dex: 16 }),
      30,
      { armor: HOMEBREW_ARMOR, shield: HOMEBREW_SHIELD },
      { ...NO_ARMOR_TRAINING, shield: true },
    );
    expect(result.armorClass.parts).toEqual([
      { value: 13, label: 'Bone Lamellar (base 13)', provenance: 'homebrew' },
      { value: 2, label: 'Dexterity (max +2)', provenance: 'srd-5.2.1' },
      { value: 3, label: 'Kite Shield', provenance: 'homebrew' },
    ]);
    const byTarget = Object.fromEntries(
      result.contributions.map((c) => [
        c.target,
        c.target === 'armor-class-base' ? c.base.provenance : c.provenance,
      ]),
    );
    expect(byTarget).toEqual({
      'armor-class-base': 'homebrew',
      'armor-class': 'homebrew',
      'ability-check': 'homebrew',
      'd20-tests': 'srd-5.2.1',
      spellcasting: 'srd-5.2.1',
      speed: 'srd-5.2.1',
    });
  });

  it('keeps SRD equipment attributed to the SRD', () => {
    const result = defenses(stats({ dex: 18 }), 30, { armor: HALF_PLATE, shield: SHIELD }, ALL);
    expect(new Set(result.armorClass.parts.map((p) => p.provenance))).toEqual(
      new Set(['srd-5.2.1']),
    );
    expect(new Set(result.penalties.map((p) => p.provenance))).toEqual(new Set(['srd-5.2.1']));
  });
});

describe('armour penalties on an ability check (C2c)', () => {
  const untrained = defenses(stats({ str: 8 }), 30, { armor: CHAIN_MAIL }, NO_ARMOR_TRAINING);
  const trained = defenses(stats({ str: 16 }), 30, { armor: CHAIN_MAIL }, ALL);

  it('matches untrained armour by the check’s ability alone', () => {
    expect(
      armorCheckEdges(untrained.penalties, { ability: 'strength', skill: 'persuasion' }),
    ).toEqual([
      {
        effect: 'disadvantage',
        label: 'Chain Mail without Heavy armor training',
        provenance: 'srd-5.2.1',
      },
    ]);
    expect(
      armorCheckEdges(untrained.penalties, { ability: 'charisma', skill: 'athletics' }),
    ).toEqual([]);
  });

  it('matches the Stealth column on Dexterity (Stealth) only', () => {
    expect(armorCheckEdges(trained.penalties, { ability: 'dexterity', skill: 'stealth' })).toEqual([
      { effect: 'disadvantage', label: 'Chain Mail (Stealth)', provenance: 'srd-5.2.1' },
    ]);
    expect(armorCheckEdges(trained.penalties, { ability: 'wisdom', skill: 'stealth' })).toEqual([]);
    expect(armorCheckEdges(trained.penalties, { ability: 'dexterity' })).toEqual([]);
  });

  it('never counts spellcasting as a check penalty', () => {
    const all = armorCheckEdges(untrained.penalties, { ability: 'dexterity', skill: 'stealth' });
    expect(all.map((e) => e.label)).toEqual([
      'Chain Mail without Heavy armor training',
      'Chain Mail (Stealth)',
    ]);
  });
});

describe('Advantage and Disadvantage from many sources (SRD 5.2.1 p. 8)', () => {
  const adv = { effect: 'advantage' as const, label: 'A', provenance: 'srd-5.2.1' as const };
  const dis = { effect: 'disadvantage' as const, label: 'D', provenance: 'srd-5.2.1' as const };

  it('never stacks and always cancels', () => {
    expect(edgeOf([])).toBe('none');
    expect(edgeOf([adv, adv, adv])).toBe('advantage');
    expect(edgeOf([dis, dis])).toBe('disadvantage');
    expect(edgeOf([adv, dis, dis, dis])).toBe('none');
    expect(edgeOf([adv, adv, adv, dis])).toBe('none');
  });
});

describe('generated labels fit the edge schema', () => {
  it('keeps short labels whole and shortens only the name of long ones', () => {
    expect(boundedLabel('Chain Mail', ' (Stealth)')).toBe('Chain Mail (Stealth)');
    const long = boundedLabel('x'.repeat(300), ' without Heavy armor training');
    expect([...long].length).toBe(ROLL_EDGE_LABEL_MAX);
    expect(long.endsWith('x… without Heavy armor training')).toBe(true);
    expect([...boundedLabel('y'.repeat(300))].length).toBe(ROLL_EDGE_LABEL_MAX);
  });

  it('lists helpers in one label, counting the ones that do not fit', () => {
    expect(helpLabel(['Wren'])).toBe('Help from Wren');
    expect(helpLabel(['Wren', 'Tam'])).toBe('Help from Wren and Tam');
    expect(helpLabel(['Wren', 'Tam', 'Ash'])).toBe('Help from Wren, Tam and Ash');
    const many = helpLabel(Array.from({ length: 30 }, (_, i) => `Companion number ${i + 1}`));
    expect([...many].length).toBeLessThanOrEqual(ROLL_EDGE_LABEL_MAX);
    expect(many).toMatch(/^Help from Companion number 1, .* and \d+ more$/);
    const giant = helpLabel(['z'.repeat(500), 'Tam']);
    expect([...giant].length).toBeLessThanOrEqual(ROLL_EDGE_LABEL_MAX);
    expect(giant.endsWith('… and 1 more')).toBe(true);
  });
});

describe('labels with astral Unicode characters (owner review of PR 34)', () => {
  // The installed Zod measures `.max()` on strings in Unicode code points, as these functions do;
  // a label of 120 code points can be more than 120 UTF-16 code units and still be valid.
  const ASTRAL = '\u{1F6E1}'; // 🛡, two UTF-16 code units
  const noLoneSurrogate = (text: string) =>
    !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text);
  const valid = (label: string, effect: 'advantage' | 'disadvantage' = 'disadvantage') => {
    const edge = { effect, label, provenance: 'srd-5.2.1' as const };
    return (
      RollEdgeSchema.safeParse(edge).success &&
      DiceRequestSchema.safeParse({
        purpose: 'ability-check',
        terms: [{ count: 2, sides: 20, keep: { which: 'lowest', count: 1 } }],
        modifiers: [],
        edges: [edge],
      }).success
    );
  };

  it('an armour name with an astral character and 150 more', () => {
    const name = ASTRAL + 'a'.repeat(150);
    const untrained = boundedLabel(name, ' without Heavy armor training');
    const stealth = boundedLabel(name, ' (Stealth)');
    for (const label of [untrained, stealth]) {
      expect([...label].length).toBe(ROLL_EDGE_LABEL_MAX);
      expect(label.length).toBe(ROLL_EDGE_LABEL_MAX + 1);
      expect(label.startsWith(ASTRAL)).toBe(true);
      expect(noLoneSurrogate(label)).toBe(true);
      expect(valid(label)).toBe(true);
    }
    expect(untrained.endsWith('… without Heavy armor training')).toBe(true);
    expect(stealth.endsWith('… (Stealth)')).toBe(true);
  });

  it('a helper name with an astral character and 109 more', () => {
    const one = helpLabel([ASTRAL + 'b'.repeat(109)]);
    const two = helpLabel([ASTRAL + 'b'.repeat(109), 'Tam']);
    for (const label of [one, two]) {
      expect([...label].length).toBeLessThanOrEqual(ROLL_EDGE_LABEL_MAX);
      expect(noLoneSurrogate(label)).toBe(true);
      expect(valid(label, 'advantage')).toBe(true);
    }
    expect(one).toBe(`Help from ${ASTRAL}${'b'.repeat(109)}`);
    expect(two.endsWith('… and 1 more')).toBe(true);
  });

  it('names made only of astral characters', () => {
    const armor = ASTRAL.repeat(200);
    const labels = [
      boundedLabel(armor, ' without Medium armor training'),
      boundedLabel(armor, ' (Stealth)'),
      helpLabel([ASTRAL.repeat(200)]),
      helpLabel([ASTRAL.repeat(60), ASTRAL.repeat(60), ASTRAL.repeat(60)]),
    ];
    for (const label of labels) {
      expect([...label].length).toBeLessThanOrEqual(ROLL_EDGE_LABEL_MAX);
      expect(noLoneSurrogate(label)).toBe(true);
      expect(valid(label)).toBe(true);
    }
    expect(labels[0]!.endsWith(`${ASTRAL}… without Medium armor training`)).toBe(true);
  });
});
