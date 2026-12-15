import { ContentIdSchema, PositionSchema, RuntimeIdSchema } from '@btb/core';
import { CampaignSettingOverridesSchema } from '@btb/rules';
import { z } from 'zod';
import { GridCellSchema } from './shared';

/**
 * Events are facts the session has committed. Clients receive only the events their player may
 * know about, already filtered by the host; the renderer animates them and never decides outcomes.
 */
const event = <T extends string, P extends z.ZodType>(type: T, payload: P) =>
  z.object({
    seq: z.number().int().positive(),
    type: z.literal(type),
    payload,
    /**
     * The command that caused it. Command ids are scoped to their issuer, so clients only receive
     * it on events caused by their own commands.
     */
    causedBy: RuntimeIdSchema.optional(),
  });

export const GameMasterSelectedEventSchema = event(
  'GameMasterSelected',
  z.object({ gameMasterId: ContentIdSchema, previousGameMasterId: ContentIdSchema.nullable() }),
);

export const CampaignSettingsChangedEventSchema = event(
  'CampaignSettingsChanged',
  z.object({ overrides: CampaignSettingOverridesSchema }),
);

export const CreatureMovedEventSchema = event(
  'CreatureMoved',
  z.object({
    entityId: ContentIdSchema,
    locationId: ContentIdSchema,
    from: PositionSchema,
    to: PositionSchema,
    /** Anchor cells passed through, ending at the destination, for presentation. */
    path: z.array(GridCellSchema),
    distanceFeet: z.number().nonnegative(),
  }),
);

export const RegionsRevealedEventSchema = event(
  'RegionsRevealed',
  z.object({ locationId: ContentIdSchema, regionIds: z.array(ContentIdSchema).min(1) }),
);

export const GameEventSchema = z.discriminatedUnion('type', [
  GameMasterSelectedEventSchema,
  CampaignSettingsChangedEventSchema,
  CreatureMovedEventSchema,
  RegionsRevealedEventSchema,
]);

export type GameEvent = z.infer<typeof GameEventSchema>;
export type GameEventType = GameEvent['type'];
export type GameEventOf<T extends GameEventType> = Extract<GameEvent, { type: T }>;
