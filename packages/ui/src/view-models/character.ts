import type { CreatureTemplate } from '@btb/content';
import {
  ABILITY_NAMES,
  abilityModifier,
  AbilitySchema,
  SKILL_ABILITIES,
  skillName,
  type Ability,
  type Skill,
} from '@btb/rules';

/**
 * A read-only character card: ability scores and skill totals (SRD 5.2.1 arithmetic). Phase 3
 * has one predefined character and no character system yet, so this reads the content template.
 */
export interface CharacterSheet {
  readonly entityId: string;
  readonly name: string;
  readonly description: string;
  readonly proficiencyBonus: number;
  readonly abilities: readonly {
    readonly ability: Ability;
    readonly name: string;
    readonly score: number;
    readonly modifier: number;
  }[];
  readonly skills: readonly {
    readonly skill: Skill;
    readonly name: string;
    readonly ability: string;
    readonly total: number;
    readonly proficient: boolean;
  }[];
}

export function characterSheet(entityId: string, template: CreatureTemplate): CharacterSheet {
  const proficiencyBonus = template.proficiencyBonus;
  const proficient = new Set(template.skillProficiencies);
  const score = (ability: Ability): number => template.abilities?.[ability] ?? 10;
  return {
    entityId,
    name: template.name,
    description: template.description,
    proficiencyBonus,
    abilities: AbilitySchema.options.map((ability) => ({
      ability,
      name: ABILITY_NAMES[ability],
      score: score(ability),
      modifier: abilityModifier(score(ability)),
    })),
    skills: (Object.keys(SKILL_ABILITIES) as Skill[]).map((skill) => ({
      skill,
      name: skillName(skill),
      ability: ABILITY_NAMES[SKILL_ABILITIES[skill]].slice(0, 3),
      total:
        abilityModifier(score(SKILL_ABILITIES[skill])) +
        (proficient.has(skill) ? proficiencyBonus : 0),
      proficient: proficient.has(skill),
    })),
  };
}

/** "+2", "−1", "+0". */
export function signed(value: number): string {
  return value < 0 ? `−${Math.abs(value)}` : `+${value}`;
}
