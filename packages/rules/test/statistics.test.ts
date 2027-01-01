import { describe, expect, it } from 'vitest';
import {
  abilityCheckModifiers,
  abilityModifier,
  abilitySummary,
  checkAdvantageEdges,
  checkBonusModifiers,
  highestProficiency,
  initiativeModifiers,
  passivePerception,
  proficiencyBonusForLevel,
  proficiencyContribution,
  savingThrowModifiers,
  savingThrowTotals,
  skillModifiers,
  skillProficiency,
  skillTotals,
  toolAndSkillAdvantage,
  totalOf,
  type Contribution,
  type CreatureStatistics,
} from '../src';

/**
 * Derived statistics (C1a). Expected values are written out from the SRD 5.2.1 tables and worked
 * examples, not computed with the code under test.
 */

const ROGUE: CreatureStatistics = {
  abilities: {
    strength: 8,
    dexterity: 17,
    constitution: 14,
    intelligence: 13,
    wisdom: 12,
    charisma: 10,
  },
  proficiencyBonus: 3,
  skillProficiencies: ['stealth', 'perception', 'sleight-of-hand', 'investigation'],
  expertise: ['stealth', 'sleight-of-hand'],
  toolProficiencies: ['thieves-tools'],
  savingThrowProficiencies: ['dexterity', 'intelligence'],
};

it('adds Jack of All Trades only to untrained skills without other proficiency (#472)', () => {
  const stats = { ...ROGUE, jackOfAllTrades: true };
  const extra = { value: 1, label: 'Jack of All Trades', provenance: 'srd-5.2.1' };
  const base = { ability: 'strength', skill: 'arcana' } as const;
  expect(abilityCheckModifiers(stats, base)).toEqual([
    ...abilityCheckModifiers(ROGUE, base),
    extra,
  ]);
  expect(skillModifiers({ ...stats, proficiencyBonus: 4 }, 'arcana').at(-1)).toEqual({
    ...extra,
    value: 2,
  });
  expect(skillProficiency(stats, 'arcana')).toBe('none');
  expect(toolAndSkillAdvantage(stats, { ...base, tool: 'thieves-tools' })).toBe(false);
  for (const check of [
    { ability: 'strength' },
    { ability: 'strength', tool: 'thieves-tools' },
    { ...base, tool: 'thieves-tools' },
    { ability: 'wisdom', skill: 'perception' },
    { ability: 'dexterity', skill: 'stealth' },
  ] as const)
    expect(abilityCheckModifiers(stats, check)).toEqual(abilityCheckModifiers(ROGUE, check));
  expect(initiativeModifiers(stats)).toEqual(initiativeModifiers(ROGUE));
  expect(savingThrowModifiers(stats, 'strength')).toEqual(savingThrowModifiers(ROGUE, 'strength'));
  expect(passivePerception({ ...stats, skillProficiencies: [] }).total).toBe(12);
});

describe('ability modifiers (Playing the Game, Ability Modifiers table)', () => {
  it('matches the table for every score from 1 to 30', () => {
    const table: [number, number, number][] = [
      [1, 1, -5],
      [2, 3, -4],
      [4, 5, -3],
      [6, 7, -2],
      [8, 9, -1],
      [10, 11, 0],
      [12, 13, 1],
      [14, 15, 2],
      [16, 17, 3],
      [18, 19, 4],
      [20, 21, 5],
      [22, 23, 6],
      [24, 25, 7],
      [26, 27, 8],
      [28, 29, 9],
      [30, 30, 10],
    ];
    for (const [low, high, modifier] of table) {
      for (let score = low; score <= high; score++) expect(abilityModifier(score)).toBe(modifier);
    }
  });

  it('counts omitted scores as 10', () => {
    expect(abilitySummary({ proficiencyBonus: 2 }).wisdom).toEqual({ score: 10, modifier: 0 });
    expect(abilitySummary(ROGUE).dexterity).toEqual({ score: 17, modifier: 3 });
  });
});

describe('proficiency bonus by level (Playing the Game, Proficiency Bonus table)', () => {
  it('gives +2 to +6 across levels 1 to 20', () => {
    const expected = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6];
    expect(Array.from({ length: 20 }, (_, i) => proficiencyBonusForLevel(i + 1))).toEqual(expected);
  });

  it('rejects levels outside 1 to 20', () => {
    for (const level of [0, -1, 21, 2.5, Number.NaN]) {
      expect(() => proficiencyBonusForLevel(level)).toThrow(RangeError);
    }
  });
});

describe('proficiency never stacks (Playing the Game, The Bonus Doesn’t Stack)', () => {
  it('takes the single highest level, never a sum', () => {
    expect(highestProficiency([])).toBe('none');
    expect(highestProficiency(['proficient', 'proficient'])).toBe('proficient');
    expect(highestProficiency(['proficient', 'expertise', 'proficient'])).toBe('expertise');
    expect(proficiencyContribution('none', 3)).toBe(0);
    expect(proficiencyContribution('proficient', 3)).toBe(3);
    expect(proficiencyContribution('expertise', 3)).toBe(6);
  });

  it('adds the bonus once for a tool and a skill both proficient, with advantage', () => {
    const check = { ability: 'dexterity', skill: 'investigation', tool: 'thieves-tools' } as const;
    expect(abilityCheckModifiers(ROGUE, check)).toEqual([
      { value: 3, label: 'Dexterity', provenance: 'srd-5.2.1' },
      { value: 3, label: "Proficiency (Thieves' Tools)", provenance: 'srd-5.2.1' },
    ]);
    expect(toolAndSkillAdvantage(ROGUE, check)).toBe(true);
  });

  it('doubles once for Expertise in the skill, even with the tool too', () => {
    const check = {
      ability: 'dexterity',
      skill: 'sleight-of-hand',
      tool: 'thieves-tools',
    } as const;
    expect(abilityCheckModifiers(ROGUE, check)).toEqual([
      { value: 3, label: 'Dexterity', provenance: 'srd-5.2.1' },
      { value: 6, label: 'Expertise (Sleight of Hand)', provenance: 'srd-5.2.1' },
    ]);
    expect(toolAndSkillAdvantage(ROGUE, check)).toBe(true);
  });

  it('gives no advantage for a tool or a skill alone', () => {
    expect(toolAndSkillAdvantage(ROGUE, { ability: 'dexterity', tool: 'thieves-tools' })).toBe(
      false,
    );
    expect(
      toolAndSkillAdvantage(ROGUE, {
        ability: 'dexterity',
        skill: 'acrobatics',
        tool: 'thieves-tools',
      }),
    ).toBe(false);
    expect(
      toolAndSkillAdvantage(ROGUE, { ability: 'charisma', skill: 'stealth', tool: 'disguise-kit' }),
    ).toBe(false);
  });
});

describe('skills and Expertise (Rules Glossary, Expertise)', () => {
  it('doubles the bonus for a skill with Expertise', () => {
    expect(skillProficiency(ROGUE, 'stealth')).toBe('expertise');
    expect(totalOf(skillModifiers(ROGUE, 'stealth'))).toBe(3 + 6);
    expect(totalOf(skillModifiers(ROGUE, 'investigation'))).toBe(1 + 3);
    expect(totalOf(skillModifiers(ROGUE, 'athletics'))).toBe(-1);
  });

  it('ignores Expertise in a skill the creature is not proficient in', () => {
    const odd = { ...ROGUE, expertise: ['arcana' as const] };
    expect(skillProficiency(odd, 'arcana')).toBe('none');
    expect(totalOf(skillModifiers(odd, 'arcana'))).toBe(1);
  });

  it('applies a skill proficiency whatever ability the check uses', () => {
    expect(abilityCheckModifiers(ROGUE, { ability: 'strength', skill: 'stealth' })).toEqual([
      { value: -1, label: 'Strength', provenance: 'srd-5.2.1' },
      { value: 6, label: 'Expertise (Stealth)', provenance: 'srd-5.2.1' },
    ]);
  });

  it('totals every skill with its usual ability', () => {
    const totals = skillTotals(ROGUE);
    expect(Object.keys(totals)).toHaveLength(18);
    expect(totals).toMatchObject({
      acrobatics: 3,
      'sleight-of-hand': 9,
      stealth: 9,
      perception: 4,
      investigation: 4,
      persuasion: 0,
    });
  });
});

describe('saving throws (Playing the Game, Saving Throw Proficiencies)', () => {
  it('adds the bonus to proficient saves only', () => {
    expect(savingThrowModifiers(ROGUE, 'dexterity')).toEqual([
      { value: 3, label: 'Dexterity', provenance: 'srd-5.2.1' },
      { value: 3, label: 'Proficiency (Dexterity saves)', provenance: 'srd-5.2.1' },
    ]);
    expect(savingThrowTotals(ROGUE)).toEqual({
      strength: -1,
      dexterity: 6,
      constitution: 2,
      intelligence: 4,
      wisdom: 1,
      charisma: 0,
    });
  });

  it('never applies skill Expertise to a save', () => {
    expect(totalOf(savingThrowModifiers(ROGUE, 'dexterity'))).toBe(6);
  });
});

describe('Passive Perception (Rules Glossary, Passive Perception)', () => {
  // The glossary's example: level 1, Wisdom 15, proficient in Perception: 14, or 19 with Advantage.
  const example: CreatureStatistics = {
    abilities: {
      strength: 10,
      dexterity: 10,
      constitution: 10,
      intelligence: 10,
      wisdom: 15,
      charisma: 10,
    },
    proficiencyBonus: proficiencyBonusForLevel(1),
    skillProficiencies: ['perception'],
  };

  it('is 10 plus the Wisdom (Perception) bonus', () => {
    expect(passivePerception(example).total).toBe(14);
    expect(passivePerception(example).parts).toEqual([
      { value: 10, label: 'Passive base', provenance: 'srd-5.2.1' },
      { value: 2, label: 'Wisdom', provenance: 'srd-5.2.1' },
      { value: 2, label: 'Proficiency (Perception)', provenance: 'srd-5.2.1' },
    ]);
  });

  it('is 5 higher with Advantage, 5 lower with Disadvantage, unchanged with both', () => {
    expect(passivePerception(example, { advantage: true }).total).toBe(19);
    expect(passivePerception(example, { disadvantage: true }).total).toBe(9);
    expect(passivePerception(example, { advantage: true, disadvantage: true }).total).toBe(14);
  });

  it('includes Expertise', () => {
    expect(passivePerception({ ...example, expertise: ['perception'] }).total).toBe(16);
  });
});

describe('Initiative (Playing the Game, Initiative; Character Creation)', () => {
  it('is a Dexterity check: the Dexterity modifier', () => {
    expect(initiativeModifiers(ROGUE)).toEqual([
      { value: 3, label: 'Dexterity', provenance: 'srd-5.2.1' },
    ]);
    expect(totalOf(initiativeModifiers({ proficiencyBonus: 2 }))).toBe(0);
  });
});

describe('feature contributions to a kind of check (C3h)', () => {
  const contributions: Contribution[] = [
    {
      target: 'check-bonus',
      ability: 'intelligence',
      skill: 'arcana',
      value: 3,
      label: 'Divine Order: Thaumaturge',
      provenance: 'srd-5.2.1',
    },
    {
      target: 'advantage',
      on: { roll: 'ability-check', ability: 'strength', skill: 'athletics' },
      label: 'Remarkable Athlete',
      provenance: 'srd-5.2.1',
    },
    {
      target: 'advantage',
      on: { roll: 'initiative' },
      label: 'Remarkable Athlete (Initiative)',
      provenance: 'srd-5.2.1',
    },
    { target: 'initiative', value: 2, label: 'Alert', provenance: 'srd-5.2.1' },
  ];

  it('adds a bonus only to checks of its ability with its skill', () => {
    expect(
      checkBonusModifiers(contributions, { ability: 'intelligence', skill: 'arcana' }),
    ).toEqual([{ value: 3, label: 'Divine Order: Thaumaturge', provenance: 'srd-5.2.1' }]);
    // With a tool too, it is still an Intelligence (Arcana) check.
    expect(
      checkBonusModifiers(contributions, {
        ability: 'intelligence',
        skill: 'arcana',
        tool: 'calligraphers-supplies',
      }),
    ).toHaveLength(1);
    for (const check of [
      { ability: 'intelligence' },
      { ability: 'intelligence', skill: 'history' },
      { ability: 'wisdom', skill: 'arcana' },
    ] as const) {
      expect(checkBonusModifiers(contributions, check), JSON.stringify(check)).toEqual([]);
    }
  });

  it('gives Advantage only to checks of its ability with its skill, never from Initiative', () => {
    expect(checkAdvantageEdges(contributions, { ability: 'strength', skill: 'athletics' })).toEqual(
      [{ effect: 'advantage', label: 'Remarkable Athlete', provenance: 'srd-5.2.1' }],
    );
    for (const check of [
      { ability: 'strength' },
      { ability: 'dexterity', skill: 'athletics' },
      { ability: 'dexterity', skill: 'acrobatics' },
      { ability: 'dexterity' },
    ] as const) {
      expect(checkAdvantageEdges(contributions, check), JSON.stringify(check)).toEqual([]);
    }
  });
});
