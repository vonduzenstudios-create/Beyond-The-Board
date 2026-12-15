import type {
  CommandOf,
  CommandType,
  GameEventOf,
  GameEventType,
  Rejection,
  RejectionCode,
} from '@btb/protocol';
import type { Audience } from '../audience';
import type { PlayerRecord, SessionState } from '../state';
import type { SessionWorld } from '../world';

/** An event a handler wants to commit; the session assigns its sequence number. */
export type PendingEvent = {
  [K in GameEventType]: { type: K; payload: GameEventOf<K>['payload']; audience: Audience };
}[GameEventType];

export type HandlerOutcome =
  | { readonly ok: true; readonly events: readonly PendingEvent[] }
  | { readonly ok: false; readonly rejection: Rejection };

export interface HandlerContext {
  readonly world: SessionWorld;
  readonly state: SessionState;
  readonly issuer: PlayerRecord;
}

/** Validates one command against current state. Pure: no mutation, no I/O, no randomness except through state. */
export type CommandHandler<T extends CommandType> = (
  context: HandlerContext,
  command: CommandOf<T>,
) => HandlerOutcome;

export function reject(code: RejectionCode, message: string): HandlerOutcome {
  return { ok: false, rejection: { code, message } };
}

export function accept(...events: PendingEvent[]): HandlerOutcome {
  return { ok: true, events };
}
