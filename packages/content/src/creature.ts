import { ContentIdSchema } from '@btb/core';
import {
  AbilitySchema,
  AbilityScoresSchema,
  characterLevel,
  characterProficiencyBonus,
  ClassIdSchema,
  classSavingThrows,
  CreatureSizeSchema,
  hitPointDice,
  MAX_CHARACTER_LEVEL,
  maximumHitPoints,
  ProvenanceSchema,
  SkillSchema,
  ToolSchema,
  type CreatureStatistics,
} from '@btb/rules';
import { z } from 'zod';
import { NonEmptyTextSchema } from './common';
import { FigureSchema } from './figure';

/**
 * A player character's authored mechanics (C1b, ADR 0028): what the player or author chose, never
 * what follows from it. The proficiency bonus, saving throw proficiencies, Hit Point maximum and Hit
 * Point Dice are derived from these and the template's ability scores, and are never written here.
 */
export const CharacterSchema = z.object({
  /**
   * Levels by class, the initial class first. One class for now; the list leaves room for
   * multiclassing ("Multiclassing", SRD 5.2.1 p. 24) without a change of shape.
   */
  classes: z
    .array(
      z.object({ class: ClassIdSchema, level: z.number().int().min(1).max(MAX_CHARACTER_LEVEL) }),
    )
    .min(1)
    .max(1, { message: 'multiclassing is not supported yet: give one class' }),
  /** Skills with Expertise ("Rules Glossary", Expertise): each must be a skill proficiency. */
  expertise: z.array(SkillSchema).default([]),
});
export type Character = z.infer<typeof CharacterSchema>;

/** A stat block's proficiency bonus when it names none (as before C1b). */
export const DEFAULT_PROFICIENCY_BONUS = 2;

/**
 * A creature template: what a character or monster is before it is placed in an adventure.
 * Player characters may carry a `character` section, from which their level-based statistics are
 * derived; NPCs and monsters keep stat-block values.
 */
export const CreatureTemplateSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: ContentIdSchema,
    name: NonEmptyTextSchema,
    kind: z.enum(['character', 'monster', 'npc']),
    provenance: ProvenanceSchema,
    size: CreatureSizeSchema,
    speedFeet: z.number().int().positive().multipleOf(5),
    description: NonEmptyTextSchema,
    miniature: FigureSchema,
    /**
     * SRD 5.2.1 ability scores. Omitted scores count as 10, except for a creature with a
     * `character` section, which needs all six.
     */
    abilities: AbilityScoresSchema.optional(),
    /**
     * A stat block's proficiency bonus; omitted, it is 2. A creature with a `character` section
     * takes its bonus from its level and must not give one.
     */
    proficiencyBonus: z.number().int().min(2).max(9).optional(),
    skillProficiencies: z.array(SkillSchema).default([]),
    /** Tools the creature is proficient with (SRD 5.2.1, "Tools"). */
    toolProficiencies: z.array(ToolSchema).default([]),
    /** A player character's level, class and Expertise (C1b). */
    character: CharacterSchema.optional(),
  })
  .superRefine((template, context) => {
    const character = template.character;
    if (!character) return;
    const problem = (message: string, path: (string | number)[]) =>
      context.addIssue({ code: 'custom', message, path });
    if (template.kind !== 'character') {
      problem(
        `only a player character can have a character section, not a ${template.kind} template`,
        ['character'],
      );
    }
    if (characterLevel(character.classes) > MAX_CHARACTER_LEVEL) {
      problem(`character level is at most ${MAX_CHARACTER_LEVEL}`, ['character', 'classes']);
    }
    if (template.proficiencyBonus !== undefined) {
      problem('a character takes its proficiency bonus from its level: remove proficiencyBonus', [
        'proficiencyBonus',
      ]);
    }
    if (!template.abilities) {
      problem('a character needs all six ability scores', ['abilities']);
    } else {
      // "20 is the highest an adventurer's score can go unless a feature says otherwise" (p. 5).
      for (const ability of AbilitySchema.options) {
        if (template.abilities[ability] > 20) {
          problem(`a character's ${ability} is at most 20`, ['abilities', ability]);
        }
      }
    }
    const seen = new Set<string>();
    character.expertise.forEach((skill, index) => {
      if (seen.has(skill))
        problem(`Expertise in ${skill} is given twice`, ['character', 'expertise', index]);
      seen.add(skill);
      if (!template.skillProficiencies.includes(skill)) {
        problem(`Expertise in ${skill} needs proficiency in ${skill}`, [
          'character',
          'expertise',
          index,
        ]);
      }
    });
  });
export type CreatureTemplate = z.infer<typeof CreatureTemplateSchema>;

/**
 * What the shared statistics (`rules/src/statistics.ts`) read for a template: a character's
 * proficiency bonus from its level and its saving throws from its initial class; a stat block's
 * values as written. The only way templates reach the derivations, so there is one source for each
 * number.
 */
export function creatureStatistics(template: CreatureTemplate): CreatureStatistics {
  const character = template.character;
  return {
    abilities: template.abilities,
    proficiencyBonus: character
      ? characterProficiencyBonus(character.classes)
      : (template.proficiencyBonus ?? DEFAULT_PROFICIENCY_BONUS),
    skillProficiencies: template.skillProficiencies,
    expertise: character?.expertise ?? [],
    toolProficiencies: template.toolProficiencies,
    savingThrowProficiencies: character ? classSavingThrows(character.classes) : [],
  };
}

/**
 * A character's Hit Point maximum (fixed Hit Points) and Hit Point Dice, derived; undefined for a
 * template without a character section. Runtime Hit Points arrive with C5.
 */
export function characterHitPoints(template: CreatureTemplate) {
  const character = template.character;
  if (!character || !template.abilities) return undefined;
  return {
    maximum: maximumHitPoints(character.classes, template.abilities.constitution),
    hitPointDice: hitPointDice(character.classes),
  };
}
