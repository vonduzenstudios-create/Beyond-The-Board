import { ContentIdSchema, RuntimeIdSchema } from '@btb/core';
import { CampaignSettingOverridesSchema } from '@btb/rules';
import { z } from 'zod';
import { GridCellSchema } from './shared';

/**
 * Commands are requests. The session validates each one and either emits events or rejects it.
 * The issuing player is never part of the payload: the host attaches it from the connection, so a
 * client cannot act as someone else.
 */
const command = <T extends string, P extends z.ZodType>(type: T, payload: P) =>
  z.object({ id: RuntimeIdSchema, type: z.literal(type), payload });

export const SelectGameMasterCommandSchema = command(
  'SelectGameMaster',
  z.object({ gameMasterId: ContentIdSchema }),
);

export const ChangeCampaignSettingsCommandSchema = command(
  'ChangeCampaignSettings',
  /** Replaces the host's overrides; omitted settings fall back to the GM's defaults. */
  z.object({ overrides: CampaignSettingOverridesSchema }),
);

export const MoveCharacterCommandSchema = command(
  'MoveCharacter',
  z.object({
    characterId: ContentIdSchema,
    /** Destination anchor cell. A free-position variant arrives with first-person movement. */
    destination: GridCellSchema,
  }),
);

export const CommandSchema = z.discriminatedUnion('type', [
  SelectGameMasterCommandSchema,
  ChangeCampaignSettingsCommandSchema,
  MoveCharacterCommandSchema,
]);

export type Command = z.infer<typeof CommandSchema>;
export type CommandType = Command['type'];
export type CommandOf<T extends CommandType> = Extract<Command, { type: T }>;

export const RejectionCodeSchema = z.enum([
  'invalid-message',
  'protocol-mismatch',
  'not-authorized',
  'unknown-target',
  'not-visible',
  'occupied',
  'unreachable',
  'no-change',
  /** The issuer already used this command id for a different command. */
  'command-id-conflict',
  /** The session failed while handling the command. Nothing was committed. */
  'internal-error',
]);
export type RejectionCode = z.infer<typeof RejectionCodeSchema>;

export const RejectionSchema = z.object({
  code: RejectionCodeSchema,
  message: z.string(),
});
export type Rejection = z.infer<typeof RejectionSchema>;
