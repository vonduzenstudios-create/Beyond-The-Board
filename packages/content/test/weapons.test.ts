import { describe, expect, it } from 'vitest';
import arcaneFocusStaff from '../../../content/items/arcane-focus-staff.json';
import arrows from '../../../content/items/arrows.json';
import diceSet from '../../../content/items/dice-set.json';
import longsword from '../../../content/items/longsword.json';
import quarterstaff from '../../../content/items/quarterstaff.json';
import rapier from '../../../content/items/rapier.json';
import shortbow from '../../../content/items/shortbow.json';
import {
  characterLoad,
  characterWeaponAttacks,
  ItemDefinitionSchema,
  loadContent,
  type ContentBundle,
} from '../src';
import { creatureData, criminalRogueData, originFiles } from './fixtures';

/**
 * Weapons, ammunition, tools and foci as items (C3c): a level-5 Criminal Rogue (final Str 12,
 * Dex 16, Proficiency Bonus +3) with SRD weapons. Expected numbers are worked out by hand.
 */

/** A test-only pack: a Rapier, an Arcane Focus (Staff) and a Dice Set, 6 lb in all. */
const armsPack = {
  schemaVersion: 1,
  id: 'test-arms-pack',
  name: 'Test Arms Pack',
  kind: 'pack',
  provenance: 'homebrew',
  weightLb: 6,
  costCp: 1000,
  contents: [
    { item: 'rapier', quantity: 1 },
    { item: 'arcane-focus-staff', quantity: 1 },
    { item: 'dice-set', quantity: 1 },
  ],
};

const ITEMS: Record<string, unknown>[] = [
  arcaneFocusStaff,
  arrows,
  diceSet,
  longsword,
  quarterstaff,
  rapier,
  shortbow,
  armsPack,
];

function load(creatures: Record<string, unknown>[], extraItems: Record<string, unknown>[] = []) {
  const origins = originFiles();
  return loadContent({
    gameMasters: [],
    comparisonScenarios: [],
    adventures: [],
    creatures: creatures.map((data) => ({ path: `creatures/${String(data.id)}.json`, data })),
    items: [...ITEMS, ...extraItems].map((data) => ({
      path: `items/${String(data.id)}.json`,
      data,
    })),
    ...origins,
  });
}

function bundleOf(creature: Record<string, unknown>): ContentBundle {
  const result = load([creature]);
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

const armedRogue = () =>
  criminalRogueData('r', {
    equipment: [
      { item: 'rapier' },
      { item: 'shortbow' },
      { item: 'arrows' },
      { item: 'longsword' },
      { item: 'arcane-focus-staff' },
      { item: 'dice-set' },
    ],
  });

describe('character weapon attacks (C3c)', () => {
  it('derives attack bonus and damage for each weapon carried, in order', () => {
    const bundle = bundleOf(armedRogue());
    const attacks = characterWeaponAttacks(bundle.creatures.get('r')!, bundle)!;
    expect(
      attacks.map((a) => [
        a.weapon.name,
        a.ability,
        a.proficient,
        a.attackBonus.total,
        a.damage.modifier.total,
      ]),
    ).toEqual([
      // Rapier: Martial with Finesse, a Rogue is proficient; Dexterity +3, PB +3.
      ['Rapier', 'dexterity', true, 6, 3],
      // Shortbow: Simple Ranged.
      ['Shortbow', 'dexterity', true, 6, 3],
      // Longsword: Martial without Finesse or Light: no proficiency; Strength +1.
      ['Longsword', 'strength', false, 1, 1],
      // The staff is a Quarterstaff (Simple), named as the focus.
      ['Arcane Focus (Staff)', 'strength', true, 4, 1],
    ]);
    expect(attacks[3]?.weapon.id).toBe('quarterstaff');
    // Ammunition and tools are carried, not attacks; their weight counts.
    expect(characterLoad(bundle.creatures.get('r')!, bundle)!.carried.totalLb).toBe(
      2 + 2 + 1 + 3 + 4 + 0,
    );
  });

  it('rounds remaining ammunition once per definition and leaves the pack intact', () => {
    const bolts = {
      ...arrows,
      id: 'bolts',
      name: 'Bolts',
      weightLb: 1.5,
      ammunition: { count: 20, type: 'bolt' },
    };
    const result = load(
      [
        criminalRogueData('r', {
          equipment: [
            { item: 'bolts' },
            { item: 'test-arms-pack' },
            { item: 'bolts' },
            { item: 'arrows', quantity: 2 },
          ],
        }),
      ],
      [bolts],
    );
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join(' '));
    const current = (spent?: number[]) =>
      characterLoad(result.bundle.creatures.get('r')!, result.bundle, spent)!;
    expect(current().carried.totalLb).toBe(11);
    expect(current([0, 0, 0, 0])).toEqual(current());
    // A single bolt is 0.075 lb. Two partial stacks with one each weigh 0.15 lb.
    const two = current([19, 0, 19, 40]);
    expect(two.carried.totalLb).toBe(6.15);
    expect(two.carried.lines.find((line) => line.itemId === 'bolts')).toMatchObject({
      lb: 0.15,
      provenance: 'implementation',
    });
    expect(current([20, 0, 19, 40]).carried.totalLb).toBe(6.08);
    expect(current([20, 0, 20, 40]).carried.totalLb).toBe(6);
    expect(current([20, 0, 20, 39]).carried.totalLb).toBe(6.05);
    expect(two.capacity).toEqual(current().capacity);
    expect(current().carried.totalLb).toBe(11);
  });

  it('reads a pack as its contents, the same as listing them directly', () => {
    const profile = (equipment: Record<string, unknown>[]) => {
      const bundle = bundleOf(criminalRogueData('r', { equipment }));
      const template = bundle.creatures.get('r')!;
      return {
        attacks: characterWeaponAttacks(template, bundle)!.map((a) => ({
          weapon: a.weapon,
          ability: a.ability,
          proficient: a.proficient,
          attack: a.attackBonus,
          damage: a.damage,
        })),
        weightLb: characterLoad(template, bundle)!.carried.totalLb,
      };
    };
    const direct = profile([
      { item: 'rapier' },
      { item: 'arcane-focus-staff' },
      { item: 'dice-set' },
    ]);
    const packed = profile([{ item: 'test-arms-pack' }]);
    expect(packed).toEqual(direct);
    expect(packed.attacks.map((a) => [a.weapon.name, a.weapon.id, a.attack.total])).toEqual([
      ['Rapier', 'rapier', 6],
      ['Arcane Focus (Staff)', 'quarterstaff', 4],
    ]);
    expect(packed.weightLb).toBe(6);
    // Mixed: a direct Shortbow before the pack keeps list order, each bonus counted once.
    const mixed = profile([{ item: 'shortbow' }, { item: 'test-arms-pack' }]);
    expect(
      mixed.attacks.map((a) => [a.weapon.name, a.attack.total, a.damage.modifier.total]),
    ).toEqual([
      ['Shortbow', 6, 3],
      ['Rapier', 6, 3],
      ['Arcane Focus (Staff)', 4, 1],
    ]);
    expect(mixed.weightLb).toBe(2 + 6);
  });

  it('gives a stat block no weapon attacks', () => {
    const bundle = bundleOf(creatureData('goblin', { kind: 'monster' }));
    expect(characterWeaponAttacks(bundle.creatures.get('goblin')!, bundle)).toBeUndefined();
  });
});

describe('item definitions (C3c)', () => {
  it('rejects a weapon or tool that is not equipped as armour', () => {
    const result = load([
      criminalRogueData('r', { equipment: [{ item: 'rapier', equipped: true }] }),
    ]);
    expect(result.ok ? [] : result.problems.map((p) => p.message)).toEqual([
      'character.equipment.0: only armor or a Shield can be equipped, not "rapier"',
    ]);
  });

  it('rejects a tool item naming a category with variants, and a focus whose weapon is unknown', () => {
    expect(
      ItemDefinitionSchema.safeParse({
        ...diceSet,
        id: 'gaming-set',
        tool: { ...diceSet.tool, proficiency: 'gaming-set' },
      }).success,
    ).toBe(false);
    const result = load(
      [],
      [{ ...arcaneFocusStaff, id: 'test-staff', focus: { type: 'arcane', weapon: 'rapier-x' } }],
    );
    expect(result.ok ? [] : result.problems.map((p) => p.message)).toEqual([
      'focus.weapon: "rapier-x" is not a weapon definition',
    ]);
  });
});
