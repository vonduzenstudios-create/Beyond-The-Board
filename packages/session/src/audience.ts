import { RuntimeIdSchema } from '@btb/core';
import { GameEventSchema, HolderSchema, type GameEvent } from '@btb/protocol';
import { z } from 'zod';
import { IssuerSchema } from './issuer';
import type { SessionState } from './state';

/**
 * Who may learn about an event. Every committed event carries one; the host filters by it before
 * anything leaves the server, then projects what remains per recipient (`projectEventFor`).
 * "server" events are recorded but never sent. "holders" names knowledge holders (audit F8),
 * resolved to players at delivery through current control, so a character's private discovery
 * follows the character, not whoever controlled it at the time.
 */
export const AudienceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('everyone') }),
  z.object({ kind: z.literal('party') }),
  z.object({ kind: z.literal('players'), playerIds: z.array(RuntimeIdSchema).min(1) }),
  z.object({ kind: z.literal('holders'), holders: z.array(HolderSchema).min(1) }),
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

/**
 * Whether a player is in an audience. Every player is currently in the single party; party splits
 * arrive with multiple locations (audit F9).
 */
export function canSee(audience: Audience, playerId: string, state: SessionState): boolean {
  switch (audience.kind) {
    case 'everyone':
    case 'party':
      return true;
    case 'players':
      return audience.playerIds.includes(playerId);
    case 'holders':
      return audience.holders.some((holder) =>
        holder.kind === 'party'
          ? true
          : state.creatures[holder.characterId]?.controlledBy === playerId,
      );
    case 'server':
      return false;
  }
}

export type { GameEvent };
