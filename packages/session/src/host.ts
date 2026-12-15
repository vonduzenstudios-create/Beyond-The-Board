import {
  decodeClientMessage,
  encodeMessage,
  PROTOCOL_VERSION,
  type ServerMessage,
} from '@btb/protocol';
import { eventsVisibleTo } from './projection';
import type { GameSession } from './session';

export interface HostConnection {
  readonly playerId: string;
  /** Delivers one encoded client message. Anything malformed is answered with an error. */
  receive(raw: string): void;
  close(): void;
}

export interface SessionHost {
  connect(playerId: string, send: (raw: string) => void): HostConnection;
}

/**
 * Connects transports to a session: decodes and validates client messages, submits commands on
 * behalf of the connection's player, and sends each player only what they may see. The local
 * (in-browser) transport and the future network server both use this.
 */
export function createSessionHost(session: GameSession): SessionHost {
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
          const result = session.submit(playerId, message.command);
          if (result.outcome === 'rejected') {
            deliver({
              type: 'command-result',
              commandId: message.command.id,
              outcome: 'rejected',
              rejection: result.rejection,
            });
            return;
          }
          deliver({
            type: 'command-result',
            commandId: message.command.id,
            outcome: result.outcome,
          });
          if (result.outcome === 'accepted') {
            for (const [other, otherDeliver] of connections) {
              const events = eventsVisibleTo(result.events, other.playerId);
              if (events.length > 0) {
                otherDeliver({ type: 'update', events, view: session.projectFor(other.playerId) });
              }
            }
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
