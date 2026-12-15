import { RuntimeIdSchema } from '@btb/core';
import { GameEventSchema, type GameEvent } from '@btb/protocol';
import { z } from 'zod';
import { IssuerSchema } from './issuer';

/**
 * Who may learn about an event. Every committed event carries one; the host filters by it before
 * anything leaves the server. "server" events are recorded but never sent.
 */
export const AudienceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('everyone') }),
  z.object({ kind: z.literal('party') }),
  z.object({ kind: z.literal('players'), playerIds: z.array(RuntimeIdSchema).min(1) }),
  z.object({ kind: z.literal('server') }),
]);
export type Audience = z.infer<typeof AudienceSchema>;

export const RecordedEventSchema = z.object({
  event: GameEventSchema,
  audience: AudienceSchema,
  /** Who issued the command that caused it. */
  issuer: IssuerSchema,
});
export type RecordedEvent = z.infer<typeof RecordedEventSchema>;

/** Every player is currently in the single party. Party splits arrive with multiple locations. */
export function canSee(audience: Audience, playerId: string): boolean {
  switch (audience.kind) {
    case 'everyone':
    case 'party':
      return true;
    case 'players':
      return audience.playerIds.includes(playerId);
    case 'server':
      return false;
  }
}

export type { GameEvent };
