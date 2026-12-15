import { ContentIdSchema, PositionSchema, RngStateSchema, RuntimeIdSchema } from '@btb/core';
import { CampaignSettingOverridesSchema } from '@btb/rules';
import { FactionSchema } from '@btb/content';
import { z } from 'zod';

/**
 * Authoritative session state: plain, JSON-serializable data. Content (maps, templates, GM
 * profiles) is referenced by id and never copied in, so state stays small and saves stay valid
 * when presentation content changes.
 */
export const SESSION_STATE_VERSION = 1;

export const PlayerRecordSchema = z.object({
  playerId: RuntimeIdSchema,
  displayName: z.string().min(1),
  isHost: z.boolean(),
  characterIds: z.array(ContentIdSchema),
});
export type PlayerRecord = z.infer<typeof PlayerRecordSchema>;

export const CreatureRecordSchema = z.object({
  entityId: ContentIdSchema,
  templateId: ContentIdSchema,
  faction: FactionSchema,
  locationId: ContentIdSchema,
  position: PositionSchema,
  controlledBy: RuntimeIdSchema.nullable(),
});
export type CreatureRecord = z.infer<typeof CreatureRecordSchema>;

export const SessionStateSchema = z.object({
  schemaVersion: z.literal(SESSION_STATE_VERSION),
  sessionId: RuntimeIdSchema,
  adventureId: ContentIdSchema,
  /** Sequence number of the last committed event. */
  lastSeq: z.number().int().nonnegative(),
  gameMasterId: ContentIdSchema.nullable(),
  campaignOverrides: CampaignSettingOverridesSchema,
  players: z.record(RuntimeIdSchema, PlayerRecordSchema),
  creatures: z.record(ContentIdSchema, CreatureRecordSchema),
  /** What the party has discovered, shared by all its players. Region ids per location. */
  partyKnowledge: z.object({
    revealedRegions: z.record(ContentIdSchema, z.array(ContentIdSchema)),
  }),
  /** Server-only. Never projected to any client. */
  rng: RngStateSchema,
});
export type SessionState = z.infer<typeof SessionStateSchema>;
