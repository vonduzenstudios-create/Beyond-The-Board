import { ContentIdSchema } from '@btb/core';
import {
  AbilityScoresSchema,
  CreatureSizeSchema,
  ProvenanceSchema,
  SkillSchema,
  ToolSchema,
} from '@btb/rules';
import { z } from 'zod';
import { NonEmptyTextSchema } from './common';
import { FigureSchema } from './figure';

/**
 * A creature template: what a character or monster is before it is placed in an adventure.
 * Milestone 1 carries only what movement and presentation need; full SRD statistics arrive with
 * the rules engine (Phase 6).
 */
export const CreatureTemplateSchema = z.object({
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
   * Just enough statistics for ability checks (SRD 5.2.1 ability scores, proficiency bonus and
   * skill proficiencies). Omitted scores count as 10. The full character system is phase 6.
   */
  abilities: AbilityScoresSchema.optional(),
  proficiencyBonus: z.number().int().min(2).max(9).default(2),
  skillProficiencies: z.array(SkillSchema).default([]),
  /** Tools the creature is proficient with (SRD 5.2.1, "Tools"). */
  toolProficiencies: z.array(ToolSchema).default([]),
});
export type CreatureTemplate = z.infer<typeof CreatureTemplateSchema>;
