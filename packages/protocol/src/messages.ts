import { ContentIdSchema, RuntimeIdSchema } from '@btb/core';
import { z } from 'zod';
import { AdjudicationIdSchema } from './adjudication';
import { CommandSchema, RejectionSchema } from './commands';
import { GameEventSchema } from './events';
import { PlayerViewSchema, playerProjection } from './view';

/** Client → host. Validated on arrival: the host treats every client as untrusted. */
export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('command'), command: CommandSchema }),
  /** Ask for a fresh view, for example after a reconnect. */
  z.object({ type: z.literal('sync') }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

/**
 * Client → game server, outside the session: requests about how the server hosts the game, not
 * game commands. Only the host player may send them, and only a game server answers them (local
 * play has no server). They never change game state through any path but a fresh session.
 */
export const ControlMessageSchema = z.discriminatedUnion('type', [
  /**
   * Set the current session aside and start afresh: the adventure picked from the server's list
   * (ADR 0024, R7), or the current one again. Never silently drop an inline character
   * selection and archive a game. ChooseCharacter belongs to the new session (ADR 0033).
   */
  z.strictObject({ type: z.literal('new-game'), adventureId: ContentIdSchema.optional() }),
  /** Use another of the server's configured GM models for the next GM calls. */
  z.object({
    type: z.literal('select-gm-model'),
    profile: z.string().regex(/^[a-z0-9-]{1,32}$/),
  }),
]);
export type ControlMessage = z.infer<typeof ControlMessageSchema>;

const UsdSchema = z.number().nonnegative();

/** An adventure a game can start with: public metadata only (ADR 0024 §6). */
export const AdventureChoiceSchema = z.object({ id: ContentIdSchema, title: z.string() });
export type AdventureChoice = z.infer<typeof AdventureChoiceSchema>;

/** What a game server tells its players about how the GM is run, and what it can host. */
export const ServerInfoSchema = z.object({
  worldToken: z.string().optional(),
  /**
   * The adventures a new game can start with (R7), public and private alike: the server loads
   * private ones from its private content root, and a client learns only their titles.
   */
  adventures: z.array(AdventureChoiceSchema),
  gm: z.object({
    /** The configured profile in use, and the model behind it. */
    profile: z.string(),
    label: z.string(),
    model: z.string(),
    /** True when GM calls cost money (a real provider). */
    paid: z.boolean(),
    choices: z.array(
      z.object({
        profile: z.string(),
        label: z.string(),
        paid: z.boolean(),
        /** Why it cannot be chosen now (no credentials, invalid prices), if it cannot. */
        unavailable: z.string().optional(),
      }),
    ),
  }),
  /** AI spend as the server's ledger counts it (settled, open and unknown), with the limits. */
  spend: z.union([
    z.object({
      monthUsd: UsdSchema,
      dayUsd: UsdSchema,
      sessionUsd: UsdSchema,
      unknownUsd: UsdSchema,
      monthlyLimitUsd: UsdSchema,
      dailyLimitUsd: UsdSchema,
      sessionLimitUsd: UsdSchema,
      warnings: z.array(z.string()),
    }),
    // Invites disclose the cost of this game only. The host keeps the full ledger.
    z.object({
      sessionOnly: z.literal(true),
      sessionUsd: UsdSchema,
      sessionLimitUsd: UsdSchema,
      warnings: z.array(z.string()),
    }),
  ]),
});
export type ServerInfo = z.infer<typeof ServerInfoSchema>;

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
  /**
   * Something the GM says outside any adjudication (slice #95): the greeting and portal
   * introduction when a GM is chosen at a table that has not begun, or a line of colour on a
   * committed combat beat. Presentation only: outside the event log, built from facts this
   * player may know; it never states a consequence the events do not.
   */
  z.object({
    type: z.literal('gm-speech'),
    kind: z.enum(['introduction', 'combat']),
    gameMasterId: ContentIdSchema,
    text: z.string().min(1).max(8000),
  }),
  z.object({ type: z.literal('error'), message: z.string() }),
  /** From a game server only: its GM model and AI spend, after welcome and whenever they change. */
  z.object({ type: z.literal('server-info'), info: ServerInfoSchema }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

/** Wire encoding. JSON for now; the codec is the only place that would change. */
export function encodeMessage(message: ClientMessage | ControlMessage | ServerMessage): string {
  if (message.type === 'welcome' || message.type === 'update') {
    return JSON.stringify({ ...message, view: playerProjection(message.view) });
  }
  return JSON.stringify(message);
}

export function decodeClientMessage(raw: string): ReturnType<typeof ClientMessageSchema.safeParse> {
  return ClientMessageSchema.safeParse(safeJsonParse(raw));
}

export function decodeControlMessage(
  raw: string,
): ReturnType<typeof ControlMessageSchema.safeParse> {
  return ControlMessageSchema.safeParse(safeJsonParse(raw));
}

export function decodeServerMessage(raw: string): ReturnType<typeof ServerMessageSchema.safeParse> {
  return ServerMessageSchema.safeParse(safeJsonParse(raw));
}

/** An older host may not have a decodable view. Check only the envelope on failure. */
export function welcomeVersion(raw: string): number | undefined {
  const result = z
    .object({ type: z.literal('welcome'), protocolVersion: z.number().int().positive() })
    .safeParse(safeJsonParse(raw));
  return result.data?.protocolVersion;
}

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}
