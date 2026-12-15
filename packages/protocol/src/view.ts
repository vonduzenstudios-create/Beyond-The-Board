import { ContentIdSchema, PositionSchema, RuntimeIdSchema } from '@btb/core';
import {
  CampaignSettingOverridesSchema,
  CampaignSettingsSchema,
  CreatureSizeSchema,
} from '@btb/rules';
import { MapViewSchema } from '@btb/spatial';
import { z } from 'zod';

/**
 * Everything one player is allowed to know, built by the session's projection. Never contains
 * the RNG state, secret regions, or creatures the party has not seen.
 */
export const CreatureViewSchema = z.object({
  entityId: ContentIdSchema,
  templateId: ContentIdSchema,
  name: z.string(),
  faction: z.enum(['party', 'hostile', 'neutral']),
  size: CreatureSizeSchema,
  speedFeet: z.number().int().nonnegative(),
  position: PositionSchema,
  /** Player controlling this creature, if any. */
  controlledBy: RuntimeIdSchema.nullable(),
});
export type CreatureView = z.infer<typeof CreatureViewSchema>;

export const PlayerSummarySchema = z.object({
  playerId: RuntimeIdSchema,
  displayName: z.string(),
  isHost: z.boolean(),
  characterIds: z.array(ContentIdSchema),
});
export type PlayerSummary = z.infer<typeof PlayerSummarySchema>;

export const PlayerViewSchema = z.object({
  /** Sequence number of the last event reflected in this view. */
  seq: z.number().int().nonnegative(),
  sessionId: RuntimeIdSchema,
  adventureId: ContentIdSchema,
  you: PlayerSummarySchema,
  players: z.array(PlayerSummarySchema),
  gameMasterId: ContentIdSchema.nullable(),
  campaignSettings: z.object({
    effective: CampaignSettingsSchema,
    overrides: CampaignSettingOverridesSchema,
  }),
  location: z.object({
    id: ContentIdSchema,
    name: z.string(),
    map: MapViewSchema,
  }),
  creatures: z.array(CreatureViewSchema),
});
export type PlayerView = z.infer<typeof PlayerViewSchema>;
