import { RuntimeIdSchema } from '@btb/core';
import { z } from 'zod';
import { AdjudicationIdSchema } from './adjudication';
import { CommandSchema, RejectionSchema } from './commands';
import { GameEventSchema } from './events';
import { PlayerViewSchema } from './view';

/** Client → host. Validated on arrival: the host treats every client as untrusted. */
export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('command'), command: CommandSchema }),
  /** Ask for a fresh view, for example after a reconnect. */
  z.object({ type: z.literal('sync') }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

/** Host → client. */
export const ServerMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('welcome'),
    protocolVersion: z.number().int().positive(),
    view: PlayerViewSchema,
    /** The host's clock when sent, so clients can show deadlines in their own time. */
    hostTime: z.number(),
  }),
  z.object({
    type: z.literal('command-result'),
    commandId: RuntimeIdSchema,
    /**
     * `queued`: waiting for the GM's attention; a later result for the same id gives the final
     * outcome. `cancelled`: a queued command that will never run.
     */
    outcome: z.enum(['accepted', 'rejected', 'queued', 'cancelled']),
    rejection: RejectionSchema.optional(),
    /**
     * True when this command id was already handled for this player: the outcome is the original
     * one, replayed, and nothing was applied again.
     */
    replayed: z.boolean().optional(),
  }),
  /** New events this player may see, with the view they produce. Sent to every affected player. */
  z.object({
    type: z.literal('update'),
    events: z.array(GameEventSchema),
    view: PlayerViewSchema,
    hostTime: z.number(),
  }),
  /**
   * Streamed GM narration (ADR 0016 section 7). Transient: outside the event log, filtered per
   * recipient like events. The final text arrives once as a NarrationDelivered event.
   */
  z.object({
    type: z.literal('narration'),
    adjudicationId: AdjudicationIdSchema,
    /** Text to append. */
    delta: z.string(),
    done: z.boolean(),
  }),
  z.object({ type: z.literal('error'), message: z.string() }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

/** Wire encoding. JSON for now; the codec is the only place that would change. */
export function encodeMessage(message: ClientMessage | ServerMessage): string {
  return JSON.stringify(message);
}

export function decodeClientMessage(raw: string): ReturnType<typeof ClientMessageSchema.safeParse> {
  return ClientMessageSchema.safeParse(safeJsonParse(raw));
}

export function decodeServerMessage(raw: string): ReturnType<typeof ServerMessageSchema.safeParse> {
  return ServerMessageSchema.safeParse(safeJsonParse(raw));
}

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}
