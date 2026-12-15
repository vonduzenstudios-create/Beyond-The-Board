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
 * A working control of an object that anyone who knows it is there can use, with no roll: an
 * authored story beat played locally (docs/AI_GM_SPEC.md, "Authored beats"). Using it sets the
 * object to `opensTo` and the table reads `text`.
 */
export const MechanismSchema = z.object({
  /** What the players see once they know the object, such as "a worn square of stone". */
  name: NonEmptyTextSchema,
  /** Verbs that operate it ("press", "push"), lower case. Equivalent words still reach the GM. */
  verbs: z.array(NonEmptyTextSchema).min(1),
  /** Words for the control itself ("stone", "square", "button"), lower case. */
  words: z.array(NonEmptyTextSchema).min(1),
  opensTo: ObjectStateSchema,
  /** What the table reads when it works. */
  text: NonEmptyTextSchema,
  /**
   * Where the control is, when it is not on the object itself (a lever in one room that opens a
   * door in another): using it needs reach to this cell, not to the object (ADR 0023).
   */
  at: CellTuple.optional(),
});
export type Mechanism = z.infer<typeof MechanismSchema>;

/**
 * An interactive object. A door sits on a doorway edge and blocks movement and sight while it is
 * closed or locked; a feature sits in a cell. A door can also sit on a secret-door edge, concealed
 * by a secret: nobody sees it until the secret is discovered, and discovering it does not open it.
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
  /** Other words players use for it ("seam", "stone door"), lower case. */
  aliases: z.array(NonEmptyTextSchema).default([]),
  /**
   * What anyone in the room sees, per state, for room descriptions. Only states listed here are
   * described; text is used only while it is true.
   */
  stateDescriptions: z.partialRecord(ObjectStateSchema, NonEmptyTextSchema).default({}),
  /** Scenery: rulings never change its state (a toppled altar stays as it is). */
  fixed: z.boolean().default(false),
  /**
   * A feature someone can pick up and carry (ADR 0023). Only portable objects change hands;
   * anything else stays where it is, whatever the prose says.
   */
  portable: z.boolean().default(false),
  /** A secret-door secret that hides this door until the party discovers it. */
  concealedBy: ContentIdSchema.optional(),
  mechanism: MechanismSchema.optional(),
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
  /**
   * Words for a visible telltale ("clean strip"). Deliberately inspecting it where the secret can
   * be found finds it with no roll; a general search still uses the authored check.
   */
  revealedByInspecting: z.array(NonEmptyTextSchema).default([]),
  gmNotes: NonEmptyTextSchema,
});
export type Secret = z.infer<typeof SecretSchema>;

/**
 * A significant room: a map region whose first entry is described to the table with no roll and
 * no model call. The description is the room's lasting features; the engine adds what is true now
 * (objects with state descriptions, exits, who is there).
 */
export const RoomSchema = z.object({
  locationId: ContentIdSchema,
  regionId: ContentIdSchema,
  /** Read on first entry. Lasting features only: anything that can change belongs to an object. */
  description: NonEmptyTextSchema,
});
export type Room = z.infer<typeof RoomSchema>;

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
        /** Also requires a party character to carry the object (it must be portable). */
        carriedByParty: z.boolean().default(false),
      }),
    })
    .optional(),
  objects: z.array(InteractiveObjectSchema).default([]),
  secrets: z.array(SecretSchema).default([]),
  rooms: z.array(RoomSchema).default([]),
  /** Server-only briefing for the GM: premise, tone, what matters. */
  gmBriefing: NonEmptyTextSchema.optional(),
});
export type Adventure = z.infer<typeof AdventureSchema>;
