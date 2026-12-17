import type { ContentBundle } from '@btb/content';
import {
  GmOrchestrator,
  hostPort,
  LIFELIKE,
  memorySpendStore,
  MockGmProvider,
  SpendLedger,
  SpendLimitsSchema,
  watchIntroductions,
  type GmClock,
  type GmConfigInput,
} from '@btb/gm';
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
 * talks to it through the same encoded protocol a server would use. The Game Master here is the
 * mock provider: no keys, no network, no cost (real AI play needs the server, ADR 0001). This is
 * the only module in the client allowed to import @btb/session and @btb/gm (enforced by
 * .dependency-cruiser.cjs).
 */
export const LOCAL_PLAYER_ID = 'local-player';

export interface LocalGame {
  readonly transport: Transport;
  readonly session: GameSession;
  /** Stops the GM and the timers (before starting over). */
  stop(): void;
}

/** How often due deadlines (auto-rolls, clarification and presentation timeouts) are checked. */
const TICK_MS = 250;

/** Real time for the orchestrator's stage timeouts and narration pacing. */
const browserClock: GmClock = {
  now: () => Date.now(),
  after(ms) {
    let handle: ReturnType<typeof setTimeout> | undefined;
    // A cancelled timer never fires (as with the virtual clock).
    const done = new Promise<void>((resolve) => {
      handle = setTimeout(resolve, Math.max(0, ms));
    });
    return { done, cancel: () => clearTimeout(handle) };
  },
};

export function startLocalGame(
  content: ContentBundle,
  adventureId: string,
  characterIds: readonly string[],
  gmConfig: GmConfigInput = {},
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
    now: () => Date.now(),
  });

  const sessionId = session.getState().sessionId;
  const gm = new GmOrchestrator(hostPort(host), {
    provider: new MockGmProvider({
      latency: LIFELIKE,
      delay: (ms) => browserClock.after(ms).done,
    }),
    clock: browserClock,
    config: { ...gmConfig, directDialogue: true },
    // The mock is free; the ledger still runs so local play exercises the same path as the server.
    spend: new SpendLedger(memorySpendStore(), SpendLimitsSchema.parse({}), sessionId, Date.now),
    onError: (error, where) => console.error('[btb] GM error', where, error),
  });
  host.onCommitted(() => gm.notify());
  watchIntroductions(host);
  const ticker = setInterval(() => host.tick(), TICK_MS);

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
        gm,
      },
    });
  }

  return {
    session,
    stop: () => {
      gm.stop();
      clearInterval(ticker);
      connection.close();
    },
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
