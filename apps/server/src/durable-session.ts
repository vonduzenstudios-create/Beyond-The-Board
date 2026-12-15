import type { GameSession, PreparedSubmission } from '@btb/session';
import type { SessionStore } from './session-store';

/** Thrown for every submission after a journal write failed (ADR 0017 section 1). */
export class SessionHaltedError extends Error {
  constructor(cause: unknown) {
    super('The session stopped accepting commands after a storage failure', { cause });
    this.name = 'SessionHaltedError';
  }
}

export interface DurableSession extends GameSession {
  /** The storage failure that stopped the session, or null while it is running. */
  readonly haltedBy: unknown;
  /** Called once, when a storage failure stops the session. */
  onHalt(listener: (error: unknown) => void): void;
}

/**
 * A session whose every change is journaled before it is applied (ADR 0017 section 1): the
 * submission is computed against a copy of state, its batches are appended to the journal and
 * flushed, and only then is it committed in memory. The session host acknowledges after
 * `submit` returns, so nothing is acknowledged or broadcast before it is durable.
 *
 * If the append or the flush fails, nothing is committed, the caller gets the error (the host
 * answers `internal-error`), and every later submission is refused until the server restarts and
 * recovers from the journal. The failed entry may or may not have reached the disk; recovery
 * decides, and a client that resends the same command id then gets whatever outcome it had.
 */
export function durableSession(inner: GameSession, store: SessionStore): DurableSession {
  let haltedBy: unknown = null;
  const haltListeners: ((error: unknown) => void)[] = [];

  const halt = (error: unknown): void => {
    if (haltedBy !== null) return;
    haltedBy = error;
    for (const listener of haltListeners) listener(error);
  };

  const prepare = (...args: Parameters<GameSession['prepare']>): PreparedSubmission => {
    if (haltedBy !== null) throw new SessionHaltedError(haltedBy);
    const base = inner.getState();
    const prepared = inner.prepare(...args);
    let committed = false;
    return {
      result: prepared.result,
      commit() {
        if (committed) return;
        if (haltedBy !== null) throw new SessionHaltedError(haltedBy);
        // Checked before writing: an entry must never be journaled that is not then applied.
        if (inner.getState() !== base) {
          throw new Error('Another submission was committed after this one was prepared');
        }
        const { batches } = prepared.result;
        if (batches.length > 0) {
          try {
            store.append(args[2], batches);
          } catch (error) {
            halt(error);
            throw error;
          }
        }
        prepared.commit();
        committed = true;
        if (store.snapshotDue()) {
          let outcome: ReturnType<SessionStore['snapshot']>;
          try {
            outcome = store.snapshot(inner);
          } catch (error) {
            // The command is durable and applied; only the move to the new segment failed.
            halt(error);
            return;
          }
          if (!outcome.ok) console.warn('[btb] snapshot failed; journal continues', outcome.error);
        }
      },
    };
  };

  return {
    world: inner.world,
    get haltedBy() {
      return haltedBy;
    },
    onHalt(listener) {
      haltListeners.push(listener);
    },
    prepare,
    submit(issuer, command, at) {
      const prepared = prepare(issuer, command, at);
      prepared.commit();
      return prepared.result;
    },
    replay() {
      throw new Error('A hosted session is recovered from its journal before it is opened');
    },
    getState: () => inner.getState(),
    getEventLog: () => inner.getEventLog(),
    getCommandLedger: () => inner.getCommandLedger(),
    projectFor: (playerId) => inner.projectFor(playerId),
    eventsFor: (playerId, afterSeq) => inner.eventsFor(playerId, afterSeq),
  };
}
