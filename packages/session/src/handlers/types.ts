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
  /** Host time the command was submitted at (ms since the epoch), journaled with it. */
  readonly at: number;
}

/** Validates one command against current state. Pure: no mutation, no I/O, no randomness except through state. */
export type CommandHandler<T extends CommandType> = (
  context: HandlerContext,
  command: CommandOf<T>,
) => HandlerOutcome;

/** A command's handler and who may issue it. The session authorizes before calling `handle`. */
export interface CommandDefinition<T extends CommandType> {
  readonly issuers: IssuerPolicy;
  /**
   * Consequential commands (ADR 0016 section 1) wait in the shared action queue while another
   * adjudication has the GM's attention. They name the character acting; one without a character
   * (a host setting) is refused until the GM is free instead.
   */
  readonly consequential?: {
    readonly actingCharacter: (command: CommandOf<T>) => string | undefined;
    /**
     * Why the command may not even wait in the queue, if it may not: a choice already out of
     * its moment (ADR 0035, a combatant's move for a turn that is not its own) is refused at
     * once rather than released later under other circumstances.
     */
    readonly beforeQueue?: (
      context: HandlerContext,
      command: CommandOf<T>,
    ) => HandlerOutcome | undefined;
  };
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
