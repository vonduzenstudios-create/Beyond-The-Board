import { describe, expect, it } from 'vitest';
import {
  CLASS_CORE,
  classWeaponProficiencies,
  weaponAttack,
  weaponProficient,
  WeaponSpecSchema,
  type CreatureStatistics,
  type WeaponRef,
} from '../src';

/**
 * Weapons (C3c): SRD 5.2.1 Weapon Proficiency and Properties (pp. 89 to 90), Attack Rolls (p. 7),
 * Damage Rolls (p. 16) and each class's Core Traits. Expected values are worked out by hand.
 */

const ref = (id: string, spec: unknown, provenance = 'srd-5.2.1' as const): WeaponRef => ({
  id,
  name: id,
  provenance,
  spec: WeaponSpecSchema.parse(spec),
});

const longsword = ref('longsword', {
  category: 'martial',
  type: 'melee',
  damage: { dice: { count: 1, die: 8 }, type: 'slashing' },
  properties: { versatile: { count: 1, die: 10 } },
  mastery: 'sap',
});
const rapier = ref('rapier', {
  category: 'martial',
  type: 'melee',
  damage: { dice: { count: 1, die: 8 }, type: 'piercing' },
  properties: { finesse: true },
  mastery: 'vex',
});
const dagger = ref('dagger', {
  category: 'simple',
  type: 'melee',
  damage: { dice: { count: 1, die: 4 }, type: 'piercing' },
  properties: { finesse: true, light: true, thrown: { range: { normal: 20, long: 60 } } },
  mastery: 'nick',
});
const longbow = ref('longbow', {
  category: 'martial',
  type: 'ranged',
  damage: { dice: { count: 1, die: 8 }, type: 'piercing' },
  properties: {
    ammunition: { range: { normal: 150, long: 600 }, type: 'arrow' },
    heavy: true,
    twoHanded: true,
  },
  mastery: 'slow',
});
const glaive = ref('glaive', {
  category: 'martial',
  type: 'melee',
  damage: { dice: { count: 1, die: 10 }, type: 'slashing' },
  properties: { heavy: true, reach: true, twoHanded: true },
  mastery: 'graze',
});
const blowgun = ref('blowgun', {
  category: 'martial',
  type: 'ranged',
  damage: { flat: 1, type: 'piercing' },
  properties: { ammunition: { range: { normal: 25, long: 100 }, type: 'needle' }, loading: true },
  mastery: 'vex',
});
const scimitar = ref('scimitar', {
  category: 'martial',
  type: 'melee',
  damage: { dice: { count: 1, die: 6 }, type: 'slashing' },
  properties: { finesse: true, light: true },
  mastery: 'nick',
});

const stats = (strength: number, dexterity: number, proficiencyBonus = 3): CreatureStatistics => ({
  abilities: {
    strength,
    dexterity,
    constitution: 10,
    intelligence: 10,
    wisdom: 10,
    charisma: 10,
  },
  proficiencyBonus,
  skillProficiencies: [],
  expertise: [],
  toolProficiencies: [],
  savingThrowProficiencies: [],
});

describe('weapon proficiency (p. 89; Core Traits, pp. 28 to 77)', () => {
  it('gives each class its weapon proficiencies', () => {
    const summary = Object.fromEntries(
      Object.entries(CLASS_CORE).map(([id, core]) => [id, core.weaponProficiencies]),
    );
    expect(summary).toEqual({
      barbarian: [{ category: 'simple' }, { category: 'martial' }],
      bard: [{ category: 'simple' }],
      cleric: [{ category: 'simple' }],
      druid: [{ category: 'simple' }],
      fighter: [{ category: 'simple' }, { category: 'martial' }],
      monk: [{ category: 'simple' }, { category: 'martial', withAnyOf: ['light'] }],
      paladin: [{ category: 'simple' }, { category: 'martial' }],
      ranger: [{ category: 'simple' }, { category: 'martial' }],
      rogue: [{ category: 'simple' }, { category: 'martial', withAnyOf: ['finesse', 'light'] }],
      sorcerer: [{ category: 'simple' }],
      warlock: [{ category: 'simple' }],
      wizard: [{ category: 'simple' }],
    });
  });

  it('limits a Rogue to Martial weapons with Finesse or Light, a Monk to Light', () => {
    const rogue = classWeaponProficiencies([{ class: 'rogue', level: 1 }]);
    expect(
      [dagger, rapier, scimitar, longsword, longbow].map((w) => weaponProficient(rogue, w)),
    ).toEqual([true, true, true, false, false]);
    const monk = classWeaponProficiencies([{ class: 'monk', level: 1 }]);
    expect([rapier, scimitar].map((w) => weaponProficient(monk, w))).toEqual([false, true]);
    const wizard = classWeaponProficiencies([{ class: 'wizard', level: 1 }]);
    expect([dagger, longsword].map((w) => weaponProficient(wizard, w))).toEqual([true, false]);
    expect(weaponProficient([{ weapon: 'longsword' }], longsword)).toBe(true);
  });
});

describe('weapon attacks (pp. 7, 16, 89 to 90)', () => {
  it('adds Strength and the Proficiency Bonus to a melee attack and Strength to damage', () => {
    const attack = weaponAttack(stats(16, 12), longsword, true);
    expect(attack.ability).toBe('strength');
    expect(attack.attackBonus.total).toBe(6);
    expect(attack.attackBonus.parts.map((p) => [p.value, p.label])).toEqual([
      [3, 'Strength modifier'],
      [3, 'Proficiency Bonus (weapon proficiency)'],
    ]);
    expect(attack.damage).toMatchObject({
      dice: { count: 1, die: 8 },
      versatileDice: { count: 1, die: 10 },
      type: 'slashing',
      modifier: { total: 3 },
    });
    expect(attack.reachFeet).toBe(5);
    expect(attack.mastery).toBe('sap');
  });

  it('leaves out the Proficiency Bonus without proficiency', () => {
    expect(weaponAttack(stats(16, 12), longsword, false).attackBonus.total).toBe(3);
  });

  it('uses the higher of Strength and Dexterity with Finesse, Strength on a tie', () => {
    const rapierAttack = weaponAttack(stats(10, 16), rapier, true);
    expect([rapierAttack.ability, rapierAttack.attackBonus.total]).toEqual(['dexterity', 6]);
    expect(rapierAttack.attackBonus.parts[0]?.label).toBe('Dexterity modifier (Finesse)');
    expect(weaponAttack(stats(14, 14), dagger, true).ability).toBe('strength');
    // A thrown melee weapon uses the melee ability; its range is the Thrown range.
    expect(weaponAttack(stats(10, 16), dagger, true).range).toEqual({ normal: 20, long: 60 });
  });

  it('uses Dexterity for a ranged weapon and adds Disadvantage below Dexterity 13 when Heavy', () => {
    const attack = weaponAttack(stats(16, 12, 2), longbow, true);
    expect([attack.ability, attack.attackBonus.total, attack.range]).toEqual([
      'dexterity',
      3,
      { normal: 150, long: 600 },
    ]);
    expect(attack.edges).toEqual([
      {
        effect: 'disadvantage',
        label: 'Heavy weapon: Dexterity below 13',
        provenance: 'srd-5.2.1',
      },
    ]);
    expect(weaponAttack(stats(16, 13), longbow, true).edges).toEqual([]);
    expect(weaponAttack(stats(12, 16), glaive, true).edges.map((e) => e.label)).toEqual([
      'Heavy weapon: Strength below 13',
    ]);
    expect(weaponAttack(stats(13, 16), glaive, true).reachFeet).toBe(10);
  });

  it('adds no ability modifier to fixed damage (Blowgun, p. 16)', () => {
    const attack = weaponAttack(stats(10, 18), blowgun, true);
    expect(attack.damage).toMatchObject({ flat: 1, modifier: { total: 0, parts: [] } });
    expect(attack.attackBonus.total).toBe(7);
  });

  it('rejects contradictory weapon columns', () => {
    const base = { category: 'simple', damage: { dice: { count: 1, die: 4 }, type: 'piercing' } };
    expect(
      WeaponSpecSchema.safeParse({
        ...base,
        type: 'melee',
        properties: { ammunition: { range: { normal: 20, long: 60 }, type: 'arrow' } },
        mastery: 'vex',
      }).success,
    ).toBe(false);
    expect(
      WeaponSpecSchema.safeParse({
        ...base,
        type: 'melee',
        properties: { twoHanded: true, versatile: { count: 1, die: 6 } },
        mastery: 'vex',
      }).success,
    ).toBe(false);
    expect(
      WeaponSpecSchema.safeParse({
        ...base,
        type: 'ranged',
        properties: { ammunition: { range: { normal: 60, long: 20 }, type: 'arrow' } },
        mastery: 'vex',
      }).success,
    ).toBe(false);
  });
});
