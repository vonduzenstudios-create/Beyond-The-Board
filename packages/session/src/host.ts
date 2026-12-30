import {
  decodeClientMessage,
  encodeMessage,
  PROTOCOL_VERSION,
  type Command,
  type Holder,
  type ServerMessage,
} from '@btb/protocol';
import { canSee } from './audience';
import { playerIssuer, SYSTEM_ISSUER, type Issuer } from './issuer';
import { findEntry, type LedgerOutcome } from './ledger';
import { eventsVisibleTo } from './projection';
import type { CommittedBatch, GameSession, SubmitResult } from './session';
import { dueTimers } from './timers';

export interface HostConnection {
  readonly playerId: string;
  /** Delivers one encoded client message. Anything malformed is answered with an error. */
  receive(raw: string): void;
  close(): void;
}

export interface SessionHost {
  connect(playerId: string, send: (raw: string) => void): HostConnection;
  /**
   * Submits a command from server code: the GM orchestrator (`gm`) or timers (`system`). Results
   * reach clients like any other. Never reachable from a client message.
   */
  submitAs(issuer: Issuer, command: Command): SubmitResult;
  /**
   * Streams narration text to the players who may receive it (ADR 0016 section 7). Transient:
   * the final text is committed once with `DeliverNarration`.
   */
  streamNarration(adjudicationId: number, holder: Holder, delta: string, done: boolean): void;
  /**
   * Sends one player something the GM says outside any adjudication (slice #95): the portal
   * introduction or a combat line. Transient presentation, outside the event log; the caller
   * builds it from facts that player may know.
   */
  speak(
    playerId: string,
    speech: { kind: 'introduction' | 'combat'; gameMasterId: string; text: string },
  ): void;
  /** Submits every system command that is due: expired deadlines and disconnects past grace. */
  tick(): void;
  /** Called after every committed submission, with its batches (the orchestrator listens). */
  onCommitted(listener: (batches: readonly CommittedBatch[]) => void): () => void;
  readonly session: GameSession;
}

export interface SessionHostOptions {
  /**
   * Called when the session throws while handling a command. Nothing was committed; the sender is
   * answered `internal-error` and the session keeps serving.
   */
  readonly onInternalError: (
    error: unknown,
    context: { playerId?: string; commandId: string },
  ) => void;
  /** Host clock in milliseconds since the epoch. Stamped on every command (ADR 0016 section 10). */
  readonly now?: () => number;
  /** How long a disconnected player keeps their place before the system acts for them. */
  readonly disconnectGraceMs?: number;
}

export const DEFAULT_DISCONNECT_GRACE_MS = 60_000;

/**
 * Connects transports to a session: decodes and validates client messages, submits commands on
 * behalf of the connection's player, stamps host time, runs timers, and sends each player only
 * what they may see. The local (in-browser) host and the server both use this.
 */
export function createSessionHost(session: GameSession, options: SessionHostOptions): SessionHost {
  const now = options.now ?? (() => Date.now());
  // Share the allowance across all sockets and reconnects of a player. Throttle before
  // the command ledger and durability journal, including invalid or stale walk requests.
  const steps = new Map<string, number[]>();
  const graceMs = options.disconnectGraceMs ?? DEFAULT_DISCONNECT_GRACE_MS;
  const connections = new Map<HostConnection, (message: ServerMessage) => void>();
  const listeners = new Set<(batches: readonly CommittedBatch[]) => void>();
  /** Players with no open connection, and since when. */
  const disconnectedSince = new Map<string, number>();
  // Nobody is connected when a host starts, including after a server restart: every player's
  // grace period starts now and ends when they connect (ADR 0016 section 10).
  for (const playerId of Object.keys(session.getState().players)) {
    disconnectedSince.set(playerId, now());
  }

  const connectedPlayers = (): Set<string> =>
    new Set([...connections.keys()].map((c) => c.playerId));

  const deliverTo = (playerId: string, message: ServerMessage): void => {
    for (const [connection, deliver] of connections) {
      if (connection.playerId === playerId) deliver(message);
    }
  };

  const resultMessage = (
    commandId: string,
    outcome: LedgerOutcome,
    replayed = false,
  ): ServerMessage => ({
    type: 'command-result',
    commandId,
    outcome: outcome.status,
    ...(outcome.status === 'rejected' ? { rejection: outcome.rejection } : {}),
    ...(replayed ? { replayed: true } : {}),
  });

  /** Sends every connection its projected events and view, and final outcomes of queued commands. */
  const broadcast = (
    batches: readonly CommittedBatch[],
    skipResultFor?: { playerId: string; commandId: string },
  ): void => {
    if (batches.length === 0) return;
    for (const listener of listeners) listener(batches);
    const state = session.getState();
    const hostTime = now();
    for (const batch of batches) {
      for (const change of batch.ledgerChanges) {
        if (change.issuer.kind !== 'player') continue;
        const skip =
          skipResultFor?.playerId === change.issuer.playerId &&
          skipResultFor.commandId === change.entry.commandId;
        if (!skip)
          deliverTo(
            change.issuer.playerId,
            resultMessage(change.entry.commandId, change.entry.outcome),
          );
      }
    }
    const events = batches.flatMap((batch) => batch.events);
    // Refresh both ends of travel even when no origin or destination event can be shown.
    const travel = events.some(
      ({ event }) => event.type === 'CreatureMoved' && !!event.payload.fromLocationId,
    );
    for (const [connection, deliver] of connections) {
      const visible = eventsVisibleTo(session.world, state, events, connection.playerId);
      if (travel || visible.length > 0) {
        deliver({
          type: 'update',
          events: visible,
          view: session.projectFor(connection.playerId),
          hostTime,
        });
      }
    }
  };

  const submitAs = (issuer: Issuer, command: Command): SubmitResult => {
    const result = session.submit(issuer, command, now());
    broadcast(result.batches);
    return result;
  };

  const host: SessionHost = {
    session,
    connect(playerId, send) {
      if (!session.getState().players[playerId]) throw new Error(`Unknown player "${playerId}"`);
      const deliver = (message: ServerMessage): void => send(encodeMessage(message));
      const welcome = (): void =>
        deliver({
          type: 'welcome',
          protocolVersion: PROTOCOL_VERSION,
          view: session.projectFor(playerId),
          hostTime: now(),
        });
      const connection: HostConnection = {
        playerId,
        receive(raw) {
          const decoded = decodeClientMessage(raw);
          if (!decoded.success) {
            deliver({ type: 'error', message: 'Malformed message.' });
            return;
          }
          const message = decoded.data;
          if (message.type === 'sync') {
            welcome();
            return;
          }
          const { command } = message;
          if (
            command.type === 'StepCharacter' &&
            !findEntry(session.getCommandLedger(), playerIssuer(playerId), command.id)
          ) {
            const at = now();
            const recent = (steps.get(playerId) ?? []).filter((t) => t <= at && at - t < 1000);
            if (recent.length >= 10) {
              deliver({
                type: 'command-result',
                commandId: command.id,
                outcome: 'rejected',
                rejection: {
                  code: 'step-rate',
                  message: 'Walking updates are arriving too fast. Pause a moment.',
                },
              });
              return;
            }
            steps.set(playerId, [...recent, at]);
          }
          // Connections only ever create player issuers: no client message can act as the GM.
          let result: SubmitResult;
          try {
            result = session.submit(playerIssuer(playerId), command, now());
          } catch (error) {
            options.onInternalError(error, { playerId, commandId: command.id });
            deliver({
              type: 'command-result',
              commandId: command.id,
              outcome: 'rejected',
              rejection: { code: 'internal-error', message: 'The game session could not do that.' },
            });
            return;
          }
          switch (result.outcome) {
            case 'duplicate':
              deliver(resultMessage(command.id, result.original, true));
              return;
            case 'rejected':
              deliver({
                type: 'command-result',
                commandId: command.id,
                outcome: 'rejected',
                rejection: result.rejection,
              });
              return;
            case 'queued':
            case 'accepted':
              deliver({ type: 'command-result', commandId: command.id, outcome: result.outcome });
              broadcast(result.batches, { playerId, commandId: command.id });
              return;
          }
        },
        close() {
          connections.delete(connection);
          if (!connectedPlayers().has(playerId)) disconnectedSince.set(playerId, now());
        },
      };
      connections.set(connection, deliver);
      disconnectedSince.delete(playerId);
      welcome();
      return connection;
    },
    submitAs,
    streamNarration(adjudicationId, holder, delta, done) {
      const state = session.getState();
      for (const [connection, deliver] of connections) {
        if (canSee({ kind: 'holders', holders: [holder] }, connection.playerId, state)) {
          deliver({ type: 'narration', adjudicationId, delta, done });
        }
      }
    },
    speak(playerId, speech) {
      deliverTo(playerId, { type: 'gm-speech', ...speech });
    },
    tick() {
      const time = now();
      const run = (command: Command): void => {
        try {
          submitAs(SYSTEM_ISSUER, command);
        } catch (error) {
          options.onInternalError(error, { commandId: command.id });
        }
      };
      for (const [playerId, since] of [...disconnectedSince]) {
        if (time - since < graceMs) continue;
        disconnectedSince.delete(playerId);
        run({
          id: `sys:disconnect:${playerId}:${since}`,
          type: 'HandleDisconnect',
          payload: { playerId },
        });
      }
      for (const command of dueTimers(session.getState(), time)) run(command);
    },
    onCommitted(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return host;
}
