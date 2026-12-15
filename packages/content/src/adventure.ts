import { ContentIdSchema } from '@btb/core';
import { ProvenanceSchema } from '@btb/rules';
import { MapDefinitionSchema } from '@btb/spatial';
import { z } from 'zod';
import { NonEmptyTextSchema } from './common';

export const FactionSchema = z.enum(['party', 'hostile', 'neutral']);
export type Faction = z.infer<typeof FactionSchema>;

export const LocationSchema = z.object({
  id: ContentIdSchema,
  name: NonEmptyTextSchema,
  map: MapDefinitionSchema,
});
export type LocationDefinition = z.infer<typeof LocationSchema>;

export const PlacementSchema = z.object({
  entityId: ContentIdSchema,
  templateId: ContentIdSchema,
  locationId: ContentIdSchema,
  /** Anchor cell [column, row] of the creature's footprint. */
  cell: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]),
  faction: FactionSchema,
});
export type Placement = z.infer<typeof PlacementSchema>;

/**
 * An adventure: locations, maps and initial placements. Secret facts (hidden regions today; NPC
 * motives and clues later) are marked in the data so the server can withhold them from clients.
 */
export const AdventureSchema = z.object({
  schemaVersion: z.literal(1),
  id: ContentIdSchema,
  title: NonEmptyTextSchema,
  summary: NonEmptyTextSchema,
  provenance: ProvenanceSchema,
  startLocationId: ContentIdSchema,
  locations: z.array(LocationSchema).min(1),
  placements: z.array(PlacementSchema),
});
export type Adventure = z.infer<typeof AdventureSchema>;
