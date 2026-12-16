import { describe, expect, it } from 'vitest';
import {
  abilityMethodProblems,
  applyAbilityIncreases,
  initiativeModifiers,
  isStandardLanguage,
  languageName,
  LanguageSchema,
  toolName,
  toolOf,
  toolProficiency,
  ToolProficiencySchema,
  totalOf,
  type AbilityScores,
  type CreatureStatistics,
} from '../src';

/**
 * C3a, ADR 0031. Expected values are written out from SRD 5.2.1 ("Character Creation", Step 3,
 * p. 21; "Character Origins", p. 83; "Tools", p. 93; Languages, p. 20; "Feats", Alert, p. 87).
 */

const FIGHTER_ARRAY: AbilityScores = {
  strength: 15,
  dexterity: 14,
  constitution: 13,
  intelligence: 8,
  wisdom: 10,
  charisma: 12,
};

describe('base ability scores by method (p. 21)', () => {
  it('accepts the Standard Array in any order and rejects anything else', () => {
    expect(abilityMethodProblems('standard-array', FIGHTER_ARRAY)).toEqual([]);
    expect(abilityMethodProblems('standard-array', { ...FIGHTER_ARRAY, charisma: 13 })).toEqual([
      'base scores 15, 14, 13, 8, 10, 13 are not the Standard Array 15, 14, 13, 12, 10, 8',
    ]);
  });

  it('prices point-buy scores and caps them at 27 points, 8 to 15 each', () => {
    // 15 (9) + 15 (9) + 15 (9) = 27, the rest 8 (0).
    const max = { ...FIGHTER_ARRAY, strength: 15, dexterity: 15, constitution: 15 };
    expect(
      abilityMethodProblems('point-buy', { ...max, intelligence: 8, wisdom: 8, charisma: 8 }),
    ).toEqual([]);
    expect(
      abilityMethodProblems('point-buy', { ...max, intelligence: 9, wisdom: 8, charisma: 8 }),
    ).toEqual(['base scores cost 28 points, more than 27']);
    expect(abilityMethodProblems('point-buy', { ...FIGHTER_ARRAY, strength: 16 })).toEqual([
      'a point-buy strength is 8 to 15, not 16',
    ]);
  });

  it('allows rolled scores of 3 to 18 and skips the check when unspecified', () => {
    expect(
      abilityMethodProblems('random', { ...FIGHTER_ARRAY, strength: 18, charisma: 3 }),
    ).toEqual([]);
    expect(abilityMethodProblems('random', { ...FIGHTER_ARRAY, strength: 19 })).toEqual([
      'a rolled strength is 3 to 18, not 19',
    ]);
    expect(abilityMethodProblems('unspecified', { ...FIGHTER_ARRAY, strength: 20 })).toEqual([]);
  });
});

describe('ability increases (pp. 21, 83, 87)', () => {
  it('adds each increase once, with the base and every source as parts', () => {
    const result = applyAbilityIncreases(
      FIGHTER_ARRAY,
      [
        {
          label: 'Soldier background',
          provenance: 'srd-5.2.1',
          increases: { strength: 2, constitution: 1 },
          maximum: 20,
        },
        {
          label: 'Ability Score Improvement',
          provenance: 'srd-5.2.1',
          increases: { strength: 1 },
          maximum: 20,
        },
      ],
      'homebrew',
    );
    expect(result.scores).toEqual({ ...FIGHTER_ARRAY, strength: 18, constitution: 14 });
    expect(result.parts.strength).toEqual([
      { value: 15, label: 'Base score', provenance: 'homebrew' },
      { value: 2, label: 'Soldier background', provenance: 'srd-5.2.1' },
      { value: 1, label: 'Ability Score Improvement', provenance: 'srd-5.2.1' },
    ]);
    expect(totalOf(result.parts.strength)).toBe(18);
    expect(result.parts.wisdom).toEqual([
      { value: 10, label: 'Base score', provenance: 'homebrew' },
    ]);
    expect(result.problems).toEqual([]);
  });

  it('reports an increase above its maximum instead of clipping it', () => {
    const result = applyAbilityIncreases(
      { ...FIGHTER_ARRAY, strength: 19 },
      [
        {
          label: 'Soldier background',
          provenance: 'srd-5.2.1',
          increases: { strength: 2 },
          maximum: 20,
        },
      ],
      'homebrew',
    );
    expect(result.scores.strength).toBe(21);
    expect(result.problems).toEqual(['Soldier background would raise Strength to 21, above 20']);
  });

  it('leaves scores unchanged with no increases', () => {
    const result = applyAbilityIncreases(FIGHTER_ARRAY, [], 'homebrew');
    expect(result.scores).toEqual(FIGHTER_ARRAY);
  });
});

describe('tool variants (p. 93: each requires a separate proficiency)', () => {
  const stats: CreatureStatistics = { proficiencyBonus: 2, toolProficiencies: ['dice-set'] };

  it('counts a variant for a check that names its tool', () => {
    expect(toolOf('dice-set')).toBe('gaming-set');
    expect(toolOf('lute')).toBe('musical-instrument');
    expect(toolOf('thieves-tools')).toBe('thieves-tools');
    expect(toolProficiency(stats, 'gaming-set')).toBe('proficient');
    expect(toolProficiency(stats, 'musical-instrument')).toBe('none');
  });

  it('keeps a stat block proficient with the generic tool', () => {
    expect(
      toolProficiency({ proficiencyBonus: 2, toolProficiencies: ['gaming-set'] }, 'gaming-set'),
    ).toBe('proficient');
  });

  it('names variants for display', () => {
    expect(toolName('three-dragon-ante-set')).toBe('Three-Dragon Ante Set');
    expect(toolName('pan-flute')).toBe('Pan Flute');
    expect(toolName('thieves-tools')).toBe("Thieves' Tools");
    expect(ToolProficiencySchema.safeParse('viol').success).toBe(true);
  });
});

describe('languages (p. 20)', () => {
  it('separates standard and rare languages', () => {
    expect(isStandardLanguage('dwarvish')).toBe(true);
    expect(isStandardLanguage('thieves-cant')).toBe(false);
    expect(languageName('thieves-cant')).toBe("Thieves' Cant");
    expect(languageName('common-sign-language')).toBe('Common Sign Language');
    expect(LanguageSchema.safeParse('klingon').success).toBe(false);
  });
});

describe('Initiative contributions (Alert, p. 87)', () => {
  it('adds an initiative contribution after the Dexterity modifier', () => {
    const stats: CreatureStatistics = { abilities: { dexterity: 16 }, proficiencyBonus: 3 };
    const parts = initiativeModifiers(stats, [
      {
        target: 'initiative',
        value: 3,
        label: 'Alert (Proficiency Bonus)',
        provenance: 'srd-5.2.1',
      },
      { target: 'speed', value: -10, label: 'ignored here', provenance: 'srd-5.2.1' },
    ]);
    expect(parts).toEqual([
      { value: 3, label: 'Dexterity', provenance: 'srd-5.2.1' },
      { value: 3, label: 'Alert (Proficiency Bonus)', provenance: 'srd-5.2.1' },
    ]);
    expect(initiativeModifiers(stats)).toEqual([parts[0]]);
  });
});
