import { z } from 'zod';
import { abilityModifier, ABILITY_NAMES, type Ability } from './abilities';
import type { RollModifier } from './dice';
import { abilityScore, totalOf, type CreatureStatistics } from './statistics';

/**
 * Spellcasting numbers (C3g, ADR 0031 §15). Spells themselves are content definitions
 * (`content/spells`); this module holds the universal rules a build derives from them. Casting,
 * spell slots spent and spell effects are not modelled: no session system reads these numbers yet.
 */

/** The schools of magic ("Spells", Schools of Magic, SRD 5.2.1 p. 105). */
export const SPELL_SCHOOLS = [
  'abjuration',
  'conjuration',
  'divination',
  'enchantment',
  'evocation',
  'illusion',
  'necromancy',
  'transmutation',
] as const;
export const SpellSchoolSchema = z.enum(SPELL_SCHOOLS);
export type SpellSchool = z.infer<typeof SpellSchoolSchema>;

export interface SpellcastingNumbers {
  readonly ability: Ability;
  /** Spell save DC = 8 + spellcasting ability modifier + Proficiency Bonus (p. 106). */
  readonly saveDc: { readonly total: number; readonly parts: readonly RollModifier[] };
  /** Spell attack modifier = spellcasting ability modifier + Proficiency Bonus (p. 106). */
  readonly attackBonus: { readonly total: number; readonly parts: readonly RollModifier[] };
}

/**
 * The spell save DC and spell attack modifier for one spellcasting ability ("Spells", Saving
 * Throws and Attack Rolls, p. 106), from the creature's final ability scores and Proficiency
 * Bonus. Each part is labelled, as every derived total is (ADR 0028).
 */
export function spellcastingNumbers(
  stats: CreatureStatistics,
  ability: Ability,
): SpellcastingNumbers {
  const abilityPart: RollModifier = {
    value: abilityModifier(abilityScore(stats, ability)),
    label: `${ABILITY_NAMES[ability]} modifier (spellcasting ability)`,
    provenance: 'srd-5.2.1',
  };
  const proficiencyPart: RollModifier = {
    value: stats.proficiencyBonus,
    label: 'Proficiency Bonus',
    provenance: 'srd-5.2.1',
  };
  const dcParts: RollModifier[] = [
    { value: 8, label: 'Base spell save DC', provenance: 'srd-5.2.1' },
    abilityPart,
    proficiencyPart,
  ];
  const attackParts: RollModifier[] = [abilityPart, proficiencyPart];
  return {
    ability,
    saveDc: { total: totalOf(dcParts), parts: dcParts },
    attackBonus: { total: totalOf(attackParts), parts: attackParts },
  };
}
