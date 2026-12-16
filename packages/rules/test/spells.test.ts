import { describe, expect, it } from 'vitest';
import { SPELL_SCHOOLS, SpellSchoolSchema, spellcastingNumbers } from '../src';

/**
 * Spellcasting numbers (C3g): "Spells", Saving Throws and Attack Rolls (SRD 5.2.1 p. 106), and the
 * schools of magic (p. 105). Expected values are worked out by hand.
 */
describe('spellcastingNumbers', () => {
  it('is 8 + modifier + Proficiency Bonus for the DC, modifier + bonus for attacks', () => {
    const numbers = spellcastingNumbers(
      { abilities: { wisdom: 17 }, proficiencyBonus: 3 },
      'wisdom',
    );
    expect(numbers.ability).toBe('wisdom');
    expect(numbers.saveDc.total).toBe(14);
    expect(numbers.saveDc.parts.map((p) => [p.label, p.value, p.provenance])).toEqual([
      ['Base spell save DC', 8, 'srd-5.2.1'],
      ['Wisdom modifier (spellcasting ability)', 3, 'srd-5.2.1'],
      ['Proficiency Bonus', 3, 'srd-5.2.1'],
    ]);
    expect(numbers.attackBonus.total).toBe(6);
    expect(numbers.attackBonus.parts.map((p) => p.label)).toEqual([
      'Wisdom modifier (spellcasting ability)',
      'Proficiency Bonus',
    ]);
  });

  it('reads the named ability, a negative modifier included, and 10 when it is omitted', () => {
    const stats = { abilities: { intelligence: 8, charisma: 20 }, proficiencyBonus: 2 };
    expect(spellcastingNumbers(stats, 'intelligence').saveDc.total).toBe(9);
    expect(spellcastingNumbers(stats, 'intelligence').attackBonus.total).toBe(1);
    expect(spellcastingNumbers(stats, 'charisma').saveDc.total).toBe(15);
    expect(spellcastingNumbers(stats, 'wisdom').saveDc.total).toBe(10);
  });

  it('knows the eight schools of magic', () => {
    expect(SPELL_SCHOOLS).toHaveLength(8);
    expect(SpellSchoolSchema.safeParse('evocation').success).toBe(true);
    expect(SpellSchoolSchema.safeParse('chronurgy').success).toBe(false);
  });
});
