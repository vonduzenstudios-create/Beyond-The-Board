import { ContentIdSchema } from '@btb/core';
import { AttitudeSchema, ObjectStateSchema, ProvenanceSchema } from '@btb/rules';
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
  /** Non-player characters the GM can talk for. Server-only fields are marked. */
  npc: z
    .object({
      attitude: AttitudeSchema,
      /** What anyone meeting them can tell. */
      description: NonEmptyTextSchema,
      /** Server-only: motives, secrets and how they behave. Never sent to a client. */
      gmNotes: NonEmptyTextSchema,
      /** Server-only: secrets this NPC knows and could reveal. */
      knows: z.array(ContentIdSchema).default([]),
    })
    .optional(),
});
export type Placement = z.infer<typeof PlacementSchema>;

const CellTuple = z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]);

/**
 * An interactive object. A door sits on a doorway edge and blocks movement and sight while it is
 * closed or locked; a feature sits in a cell.
 */
export const InteractiveObjectSchema = z.object({
  id: ContentIdSchema,
  name: NonEmptyTextSchema,
  description: NonEmptyTextSchema,
  /** Server-only. */
  gmNotes: NonEmptyTextSchema.optional(),
  locationId: ContentIdSchema,
  place: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('door'), between: z.tuple([CellTuple, CellTuple]) }),
    z.object({ kind: z.literal('feature'), cell: CellTuple }),
  ]),
  state: ObjectStateSchema,
  /** Server-only. Creatures (placement ids) who carry a key to it. */
  keyHolders: z.array(ContentIdSchema).default([]),
});
export type InteractiveObject = z.infer<typeof InteractiveObjectSchema>;

/**
 * Something the party can discover. A secret door opens a secret-door edge of the map once
 * discovered and reveals the regions behind it. Everything but the name and the clue is
 * server-only.
 */
export const SecretSchema = z.object({
  id: ContentIdSchema,
  name: NonEmptyTextSchema,
  kind: z.enum(['secret-door', 'lore']),
  locationId: ContentIdSchema,
  between: z.tuple([CellTuple, CellTuple]).optional(),
  revealsRegions: z.array(ContentIdSchema).default([]),
  /** Regions where searching can find it. NPCs who know it can tell it anywhere. */
  discoverableFrom: z.array(ContentIdSchema).default([]),
  /** What the discoverer learns, shown to them when it is discovered. */
  clue: NonEmptyTextSchema,
  gmNotes: NonEmptyTextSchema,
});
export type Secret = z.infer<typeof SecretSchema>;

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
  /** The party's goal, shown to players, and when it counts as achieved. */
  objective: z
    .object({
      text: NonEmptyTextSchema,
      completeWhen: z.object({
        objectId: ContentIdSchema,
        states: z.array(ObjectStateSchema).min(1),
      }),
    })
    .optional(),
  objects: z.array(InteractiveObjectSchema).default([]),
  secrets: z.array(SecretSchema).default([]),
  /** Server-only briefing for the GM: premise, tone, what matters. */
  gmBriefing: NonEmptyTextSchema.optional(),
});
export type Adventure = z.infer<typeof AdventureSchema>;
