import { ContentIdSchema } from '@btb/core';
import { z } from 'zod';

export const GridCellSchema = z.object({
  col: z.number().int(),
  row: z.number().int(),
});

/** The most of one resource a correction may record as spent: well above any level 20 limit. */
export const EXPENDED_MAX = 999;

/**
 * One tracked resource of a party character (C5b, ADR 0032): its Hit Points, its spell slots of
 * one spell level, or the uses of one limited-use resource by its id (Second Wind, Channel
 * Divinity). The limits are always derived from content, never sent or stored.
 */
export const ResourceRefSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('hit-points'),
    /** Optional absolute balance change. Guard both values against a stale sheet or resend. */
    temporary: z
      .object({
        from: z.number().int().min(0).max(EXPENDED_MAX),
        to: z.number().int().min(0).max(EXPENDED_MAX),
        priorLoss: z.number().int().min(0).max(EXPENDED_MAX),
        /** A replacement alone does not interrupt a rest. */
        damage: z.literal(true).optional(),
      })
      .optional(),
  }),
  z.object({ kind: z.literal('spell-slot'), level: z.number().int().min(1).max(9) }),
  z.object({ kind: z.literal('uses'), resourceId: ContentIdSchema }),
]);
export type ResourceRef = z.infer<typeof ResourceRefSchema>;

/**
 * What a party character has spent of its derived limits (C5b, ADR 0032): Hit Points lost, spell
 * slots expended by spell level ("1" to "9") and uses expended by resource id. Spent amounts, not
 * current values, so a maximum is always derived from content and a content change never leaves
 * a stored maximum behind. Nothing spent is left out: an empty record and no record are the same.
 */
export const ExpendedResourcesSchema = z.object({
  hitPointsLost: z.number().int().min(0).max(EXPENDED_MAX).default(0),
  spellSlots: z
    .record(z.string().regex(/^[1-9]$/), z.number().int().min(1).max(EXPENDED_MAX))
    .default({}),
  uses: z.record(ContentIdSchema, z.number().int().min(1).max(EXPENDED_MAX)).default({}),
});
export type ExpendedResources = z.infer<typeof ExpendedResourcesSchema>;
