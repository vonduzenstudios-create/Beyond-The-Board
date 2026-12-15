import type { ContentBundle } from '@btb/content';
import {
  createGameSession,
  createInitialState,
  createSaveFile,
  createSessionHost,
  createWorld,
  type GameSession,
} from '@btb/session';
import type { Transport } from '../net/transport';

/**
 * Offline / development mode: the authoritative session runs inside the browser and the client
 * talks to it through the same encoded protocol a server would use. This is the only module in
 * the client allowed to import @btb/session (enforced by .dependency-cruiser.cjs).
 */
export const LOCAL_PLAYER_ID = 'local-player';

export interface LocalGame {
  readonly transport: Transport;
  readonly session: GameSession;
}

export function startLocalGame(
  content: ContentBundle,
  adventureId: string,
  characterIds: readonly string[],
): LocalGame {
  const world = createWorld(content, adventureId);
  const seed = crypto.getRandomValues(new Uint32Array(1))[0] ?? 1;
  const session = createGameSession(
    world,
    createInitialState(world, {
      sessionId: `local-${Date.now().toString(36)}`,
      seed,
      players: [{ playerId: LOCAL_PLAYER_ID, displayName: 'You', isHost: true, characterIds }],
    }),
  );
  const host = createSessionHost(session, {
    onInternalError: (error, context) => console.error('[btb] command failed', context, error),
  });

  let handler: ((raw: string) => void) | undefined;
  const pending: string[] = [];
  // Deliver asynchronously, like a network would, so nothing depends on re-entrant calls.
  const connection = host.connect(LOCAL_PLAYER_ID, (raw) => {
    queueMicrotask(() => {
      if (handler) handler(raw);
      else pending.push(raw);
    });
  });

  if (import.meta.env.DEV) {
    // Developer inspection hooks (stripped from production builds).
    Object.assign(window, {
      btbDev: {
        state: () => session.getState(),
        events: () => session.getEventLog(),
        save: () => createSaveFile(session),
      },
    });
  }

  return {
    session,
    transport: {
      send: (raw) => queueMicrotask(() => connection.receive(raw)),
      onMessage: (next) => {
        handler = next;
        for (const raw of pending.splice(0)) next(raw);
      },
      close: () => connection.close(),
    },
  };
}
