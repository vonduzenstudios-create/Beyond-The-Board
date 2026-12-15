import {
  decodeClientMessage,
  encodeMessage,
  PROTOCOL_VERSION,
  type ServerMessage,
} from '@btb/protocol';
import { playerIssuer } from './issuer';
import { eventsVisibleTo } from './projection';
import type { GameSession, SubmitResult } from './session';

export interface HostConnection {
  readonly playerId: string;
  /** Delivers one encoded client message. Anything malformed is answered with an error. */
  receive(raw: string): void;
  close(): void;
}

export interface SessionHost {
  connect(playerId: string, send: (raw: string) => void): HostConnection;
}

export interface SessionHostOptions {
  /**
   * Called when the session throws while handling a command. Nothing was committed; the sender is
   * answered `internal-error` and the session keeps serving.
   */
  readonly onInternalError: (
    error: unknown,
    context: { playerId: string; commandId: string },
  ) => void;
}

/**
 * Connects transports to a session: decodes and validates client messages, submits commands on
 * behalf of the connection's player, and sends each player only what they may see. The local
 * (in-browser) transport and the future network server both use this.
 */
export function createSessionHost(
  session: GameSession,
  { onInternalError }: SessionHostOptions,
): SessionHost {
  const connections = new Map<HostConnection, (message: ServerMessage) => void>();

  return {
    connect(playerId, send) {
      if (!session.getState().players[playerId]) throw new Error(`Unknown player "${playerId}"`);
      const deliver = (message: ServerMessage): void => send(encodeMessage(message));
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
            deliver({
              type: 'welcome',
              protocolVersion: PROTOCOL_VERSION,
              view: session.projectFor(playerId),
            });
            return;
          }
          const { command } = message;
          // Connections only ever create player issuers: no client message can act as the GM.
          let result: SubmitResult;
          try {
            result = session.submit(playerIssuer(playerId), command);
          } catch (error) {
            onInternalError(error, { playerId, commandId: command.id });
            deliver({
              type: 'command-result',
              commandId: command.id,
              outcome: 'rejected',
              rejection: { code: 'internal-error', message: 'The game session could not do that.' },
            });
            return;
          }
          switch (result.outcome) {
            case 'duplicate': {
              const { original } = result;
              deliver({
                type: 'command-result',
                commandId: command.id,
                outcome: original.status,
                ...(original.status === 'rejected' ? { rejection: original.rejection } : {}),
                replayed: true,
              });
              return;
            }
            case 'rejected':
              deliver({
                type: 'command-result',
                commandId: command.id,
                outcome: 'rejected',
                rejection: result.rejection,
              });
              return;
            case 'accepted':
              deliver({ type: 'command-result', commandId: command.id, outcome: 'accepted' });
              for (const [other, otherDeliver] of connections) {
                const events = eventsVisibleTo(result.events, other.playerId);
                if (events.length > 0) {
                  otherDeliver({
                    type: 'update',
                    events,
                    view: session.projectFor(other.playerId),
                  });
                }
              }
              return;
          }
        },
        close() {
          connections.delete(connection);
        },
      };
      connections.set(connection, deliver);
      deliver({
        type: 'welcome',
        protocolVersion: PROTOCOL_VERSION,
        view: session.projectFor(playerId),
      });
      return connection;
    },
  };
}
