import { creatureStatistics, type CreatureTemplate, type OriginCatalog } from '@btb/content';
import {
  ABILITY_NAMES,
  abilitySummary,
  AbilitySchema,
  SKILL_ABILITIES,
  skillName,
  skillProficiency,
  skillTotals,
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

export function characterSheet(
  entityId: string,
  template: CreatureTemplate,
  catalog?: OriginCatalog,
): CharacterSheet {
  // Final scores and sourced proficiencies for a character built from origins (C3a).
  const stats = creatureStatistics(template, catalog);
  const abilities = abilitySummary(stats);
  const totals = skillTotals(stats);
  return {
    entityId,
    name: template.name,
    description: template.description,
    proficiencyBonus: stats.proficiencyBonus,
    abilities: AbilitySchema.options.map((ability) => ({
      ability,
      name: ABILITY_NAMES[ability],
      ...abilities[ability],
    })),
    skills: (Object.keys(SKILL_ABILITIES) as Skill[]).map((skill) => ({
      skill,
      name: skillName(skill),
      ability: ABILITY_NAMES[SKILL_ABILITIES[skill]].slice(0, 3),
      total: totals[skill],
      proficient: skillProficiency(stats, skill) !== 'none',
    })),
  };
}

/** "+2", "−1", "+0". */
export function signed(value: number): string {
  return value < 0 ? `−${Math.abs(value)}` : `+${value}`;
}
