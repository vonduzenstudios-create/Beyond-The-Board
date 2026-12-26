import { describe, expect, it } from 'vitest';
import {
  CLASS_CORE,
  CLASS_IDS,
  characterProficiencyBonus,
  classSavingThrows,
  fixedHitPointsPerLevel,
  hitDieHealing,
  hitPointDice,
  maximumHitPoints,
} from '../src';

/** Class core traits and Hit Points (C1b). Expected values are copied from the SRD 5.2.1 text. */
describe('class core traits (SRD 5.2.1 Core Traits tables, pp. 28 to 77)', () => {
  it('lists the twelve classes with their Hit Point Die and saving throws', () => {
    expect(CLASS_IDS).toHaveLength(12);
    const table = Object.fromEntries(
      CLASS_IDS.map((id) => [id, [CLASS_CORE[id].hitPointDie, ...CLASS_CORE[id].savingThrows]]),
    );
    expect(table).toEqual({
      barbarian: [12, 'strength', 'constitution'],
      bard: [8, 'dexterity', 'charisma'],
      cleric: [8, 'wisdom', 'charisma'],
      druid: [8, 'intelligence', 'wisdom'],
      fighter: [10, 'strength', 'constitution'],
      monk: [8, 'strength', 'dexterity'],
      paladin: [10, 'wisdom', 'charisma'],
      ranger: [10, 'strength', 'dexterity'],
      rogue: [8, 'dexterity', 'intelligence'],
      sorcerer: [6, 'constitution', 'charisma'],
      warlock: [8, 'wisdom', 'charisma'],
      wizard: [6, 'intelligence', 'wisdom'],
    });
  });

  it('gives the fixed Hit Points per level of the Fixed Hit Points by Class table (p. 23)', () => {
    expect([12, 10, 8, 6].map((die) => fixedHitPointsPerLevel(die as 6 | 8 | 10 | 12))).toEqual([
      7, 6, 5, 4,
    ]);
  });
});

it('applies the one HP minimum per Hit Die before the missing HP cap (SRD 5.2.1 p. 187)', () => {
  expect(hitDieHealing(1, -3, 6)).toBe(1);
  expect(hitDieHealing(1, 2, 6)).toBe(3);
  expect(hitDieHealing(6, 2, 6)).toBe(6);
  expect(hitDieHealing(12, 5, 1)).toBe(1);
  expect(hitDieHealing(1, -3, 0)).toBe(0);
});

describe('levels across classes (Multiclassing, p. 25), as the functions see them', () => {
  // The schema accepts one class for now; these check the SRD examples the functions follow.
  it('takes the proficiency bonus from total level: Fighter 3 / Rogue 2 is +3', () => {
    expect(
      characterProficiencyBonus([
        { class: 'fighter', level: 3 },
        { class: 'rogue', level: 2 },
      ]),
    ).toBe(3);
  });

  it('takes saving throws from the initial class only', () => {
    expect(
      classSavingThrows([
        { class: 'wizard', level: 1 },
        { class: 'fighter', level: 1 },
      ]),
    ).toEqual(['intelligence', 'wisdom']);
  });

  it('pools Hit Point Dice of one type: Cleric 5 / Paladin 5 has 5d10 and 5d8', () => {
    expect(
      hitPointDice([
        { class: 'cleric', level: 5 },
        { class: 'paladin', level: 5 },
      ]),
    ).toEqual([
      { die: 10, count: 5 },
      { die: 8, count: 5 },
    ]);
  });

  it('gives level 1 Hit Points only for the first class', () => {
    // Fighter 1 / Wizard 1, Constitution 10: 10, then 4.
    expect(
      maximumHitPoints(
        [
          { class: 'fighter', level: 1 },
          { class: 'wizard', level: 1 },
        ],
        10,
      ).total,
    ).toBe(14);
  });
});
