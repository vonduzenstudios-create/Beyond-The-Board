import type { Command, GameEvent, PlayerView, Rejection } from '@btb/protocol';
import type { RecordedEvent } from './audience';
import { handleCommand } from './handlers';
import { eventsVisibleTo, projectForPlayer } from './projection';
import { applyEvent } from './reducers';
import type { SessionState } from './state';
import type { SessionWorld } from './world';

export type SubmitResult =
  | { readonly outcome: 'accepted'; readonly events: readonly RecordedEvent[] }
  | { readonly outcome: 'rejected'; readonly rejection: Rejection }
  | { readonly outcome: 'duplicate' };

/**
 * The authoritative game session. Synchronous and free of I/O: transports, AI orchestration and
 * persistence live outside and talk to it only through `submit` and the read methods.
 */
export interface GameSession {
  readonly world: SessionWorld;
  /** Validates and, if valid, commits a command issued by `playerId`. */
  submit(playerId: string, command: Command): SubmitResult;
  /** Full authoritative state. Server-side use only: never send it to a client. */
  getState(): SessionState;
  /** Every committed event with its audience, oldest first. */
  getEventLog(): readonly RecordedEvent[];
  projectFor(playerId: string): PlayerView;
  /** Events after `afterSeq` that `playerId` may see (for reconnects). */
  eventsFor(playerId: string, afterSeq: number): GameEvent[];
}

/** Command ids remembered for duplicate detection. Older ids fall out first. */
const REMEMBERED_COMMANDS = 1024;

export function createGameSession(
  world: SessionWorld,
  initialState: SessionState,
  initialLog: readonly RecordedEvent[] = [],
): GameSession {
  let state = initialState;
  const log: RecordedEvent[] = [...initialLog];
  const processed = new Set<string>();
  const processedOrder: string[] = [];

  const remember = (commandId: string): void => {
    processed.add(commandId);
    processedOrder.push(commandId);
    if (processedOrder.length > REMEMBERED_COMMANDS) {
      const oldest = processedOrder.shift();
      if (oldest !== undefined) processed.delete(oldest);
    }
  };

  return {
    world,
    submit(playerId, command) {
      if (processed.has(command.id)) return { outcome: 'duplicate' };
      const issuer = state.players[playerId];
      if (!issuer) {
        return {
          outcome: 'rejected',
          rejection: { code: 'not-authorized', message: 'Unknown player.' },
        };
      }
      const result = handleCommand({ world, state, issuer }, command);
      remember(command.id);
      if (!result.ok) return { outcome: 'rejected', rejection: result.rejection };

      const committed: RecordedEvent[] = [];
      for (const pending of result.events) {
        const event = {
          seq: state.lastSeq + 1,
          type: pending.type,
          payload: pending.payload,
          causedBy: command.id,
        } as GameEvent;
        state = applyEvent(state, event);
        const recorded: RecordedEvent = { event, audience: pending.audience, issuer: playerId };
        log.push(recorded);
        committed.push(recorded);
      }
      return { outcome: 'accepted', events: committed };
    },
    getState: () => state,
    getEventLog: () => log,
    projectFor: (playerId) => projectForPlayer(world, state, playerId),
    eventsFor: (playerId, afterSeq) =>
      eventsVisibleTo(
        log.filter((recorded) => recorded.event.seq > afterSeq),
        playerId,
      ),
  };
}
