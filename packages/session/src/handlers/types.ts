import type {
  CommandOf,
  CommandType,
  GameEventOf,
  GameEventType,
  Rejection,
  RejectionCode,
} from '@btb/protocol';
import type { Audience } from '../audience';
import type { Issuer, IssuerPolicy } from '../issuer';
import type { SessionState } from '../state';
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
  /** Already authorized against the handler's issuer policy. */
  readonly issuer: Issuer;
}

/** Validates one command against current state. Pure: no mutation, no I/O, no randomness except through state. */
export type CommandHandler<T extends CommandType> = (
  context: HandlerContext,
  command: CommandOf<T>,
) => HandlerOutcome;

/** A command's handler and who may issue it. The session authorizes before calling `handle`. */
export interface CommandDefinition<T extends CommandType> {
  readonly issuers: IssuerPolicy;
  /** Rejection message for an issuer the policy does not allow. */
  readonly notPermitted: string;
  readonly handle: CommandHandler<T>;
}

export function reject(code: RejectionCode, message: string): HandlerOutcome {
  return { ok: false, rejection: { code, message } };
}

export function accept(...events: PendingEvent[]): HandlerOutcome {
  return { ok: true, events };
}
