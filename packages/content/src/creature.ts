import { ContentIdSchema } from '@btb/core';
import { CreatureSizeSchema, ProvenanceSchema } from '@btb/rules';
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
});
export type CreatureTemplate = z.infer<typeof CreatureTemplateSchema>;
