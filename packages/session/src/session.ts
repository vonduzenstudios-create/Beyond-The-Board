import type { Command, GameEvent, PlayerView, Rejection } from '@btb/protocol';
import type { RecordedEvent } from './audience';
import { definitionFor } from './handlers';
import { authorizeIssuer, type Issuer } from './issuer';
import {
  commandFingerprint,
  emptyLedger,
  findEntry,
  recordEntry,
  type CommandLedger,
  type LedgerOutcome,
} from './ledger';
import { eventsVisibleTo, projectForPlayer } from './projection';
import { applyEvent } from './reducers';
import type { SessionState } from './state';
import type { SessionWorld } from './world';

export type SubmitResult =
  | { readonly outcome: 'accepted'; readonly events: readonly RecordedEvent[] }
  | { readonly outcome: 'rejected'; readonly rejection: Rejection }
  /** The issuer already sent this command; `original` is what happened then. Nothing changed. */
  | { readonly outcome: 'duplicate'; readonly original: LedgerOutcome };

/**
 * The authoritative game session. Synchronous and free of I/O: transports, AI orchestration and
 * persistence live outside and talk to it only through `submit` and the read methods.
 */
export interface GameSession {
  readonly world: SessionWorld;
  /**
   * Validates and, if valid, commits a command. Each submission is atomic: state, event log and
   * command ledger change together or not at all. If a handler or reducer throws, nothing is
   * committed and the error propagates to the caller.
   */
  submit(issuer: Issuer, command: Command): SubmitResult;
  /** Full authoritative state. Server-side use only: never send it to a client. */
  getState(): SessionState;
  /** Every committed event with its audience, oldest first. */
  getEventLog(): readonly RecordedEvent[];
  /** Handled commands per issuer, for saves. Server-side use only. */
  getCommandLedger(): CommandLedger;
  projectFor(playerId: string): PlayerView;
  /** Events after `afterSeq` that `playerId` may see (for reconnects). */
  eventsFor(playerId: string, afterSeq: number): GameEvent[];
}

const UNAUTHORIZED: Record<'unknown-player' | 'no-gm', string> = {
  'unknown-player': 'Unknown player.',
  'no-gm': 'No Game Master is selected.',
};

export function createGameSession(
  world: SessionWorld,
  initialState: SessionState,
  initialLog: readonly RecordedEvent[] = [],
  initialLedger: CommandLedger = emptyLedger(),
): GameSession {
  let state = initialState;
  let ledger = initialLedger;
  const log: RecordedEvent[] = [...initialLog];

  return {
    world,
    submit(issuer, command) {
      const authorization = authorizeIssuer(definitionFor(command).issuers, issuer, state);
      // An unknown player has no ledger; anything else is checked against the issuer's own ids.
      if (!authorization.ok && authorization.reason === 'unknown-player') {
        return reject({ code: 'not-authorized', message: UNAUTHORIZED['unknown-player'] });
      }

      const fingerprint = commandFingerprint(command);
      const previous = findEntry(ledger, issuer, command.id);
      if (previous) {
        if (previous.fingerprint === fingerprint)
          return { outcome: 'duplicate', original: previous.outcome };
        return reject({
          code: 'command-id-conflict',
          message: 'That command id was already used for a different command.',
        });
      }

      const remember = (outcome: LedgerOutcome): CommandLedger =>
        recordEntry(ledger, issuer, { commandId: command.id, fingerprint, outcome });

      if (!authorization.ok) {
        const rejection: Rejection = {
          code: 'not-authorized',
          message:
            authorization.reason === 'no-gm'
              ? UNAUTHORIZED['no-gm']
              : definitionFor(command).notPermitted,
        };
        ledger = remember({ status: 'rejected', rejection });
        return reject(rejection);
      }

      const result = definitionFor(command).handle({ world, state, issuer }, command);
      if (!result.ok) {
        ledger = remember({ status: 'rejected', rejection: result.rejection });
        return reject(result.rejection);
      }

      // Build everything on locals first: a throw below leaves the session untouched.
      let next = state;
      const committed: RecordedEvent[] = [];
      for (const pending of result.events) {
        const event = {
          seq: next.lastSeq + 1,
          type: pending.type,
          payload: pending.payload,
          causedBy: command.id,
        } as GameEvent;
        next = applyEvent(next, event);
        committed.push({ event, audience: pending.audience, issuer });
      }
      const nextLedger = remember({
        status: 'accepted',
        afterSeq: state.lastSeq,
        lastSeq: next.lastSeq,
      });

      state = next;
      ledger = nextLedger;
      log.push(...committed);
      return { outcome: 'accepted', events: committed };
    },
    getState: () => state,
    getEventLog: () => log,
    getCommandLedger: () => ledger,
    projectFor: (playerId) => projectForPlayer(world, state, playerId),
    eventsFor: (playerId, afterSeq) =>
      eventsVisibleTo(
        log.filter((recorded) => recorded.event.seq > afterSeq),
        playerId,
      ),
  };
}

function reject(rejection: Rejection): SubmitResult {
  return { outcome: 'rejected', rejection };
}
