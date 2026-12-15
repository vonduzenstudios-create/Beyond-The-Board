import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import type { ContentBundle } from '@btb/content';
import { encodeMessage } from '@btb/protocol';
import {
  createGameSession,
  createInitialState,
  createSessionHost,
  createWorld,
  type SessionHost,
  type SessionSetup,
} from '@btb/session';
import { WebSocketServer, type WebSocket } from 'ws';
import { durableSession, type DurableSession } from './durable-session';
import type { AppendFile } from './journal';
import {
  createStoredSession,
  openStoredSession,
  sessionExists,
  type OpenResult,
} from './session-store';

/** Clients connect to ws://<host>:<port>/play?player=<playerId>. */
export const PLAY_PATH = '/play';
const MAX_MESSAGE_BYTES = 64 * 1024;

export interface NewSessionSetup extends SessionSetup {
  readonly adventureId: string;
}

export interface GameServerOptions {
  readonly content: ContentBundle;
  /** The session's own directory (journal, snapshots, lock). */
  readonly sessionDir: string;
  /** Used only when `sessionDir` holds no session yet. */
  readonly newSession: () => NewSessionSetup;
  readonly port: number;
  /** Interface to listen on. Defaults to loopback: there is no player authentication yet. */
  readonly hostname?: string;
  /**
   * Browser origins allowed to connect, so that an unrelated web page cannot open a socket to a
   * server on this machine. Requests without an Origin header (non-browser clients) are allowed.
   */
  readonly allowOrigin?: (origin: string) => boolean;
  /** How often due timers and disconnects are checked. */
  readonly tickMs?: number;
  readonly disconnectGraceMs?: number;
  readonly snapshotEvery?: number;
  readonly now?: () => number;
  /** Tests only: a journal file that fails at chosen points. */
  readonly openFile?: (path: string) => AppendFile;
}

export interface GameServer {
  readonly port: number;
  readonly host: SessionHost;
  readonly session: DurableSession;
  /** What opening the session found: a new session, or entries replayed from the journal. */
  readonly opened: {
    readonly created: boolean;
    readonly replayedEntries: number;
    readonly tornBytes: number;
  };
  close(): Promise<void>;
}

/** Thrown when a stored session fails recovery; the session is not opened (ADR 0017 section 2). */
export class RecoveryError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`The session could not be recovered:\n  ${problems.join('\n  ')}`);
    this.name = 'RecoveryError';
  }
}

/** A loopback origin on any port (the Vite dev server, a local build). */
export function isLoopbackOrigin(origin: string): boolean {
  try {
    const { hostname } = new URL(origin);
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  } catch {
    return false;
  }
}

/**
 * Hosts one authoritative session over WebSocket. Opening recovers it from its directory (or
 * creates it), every change is journaled before it is acknowledged, and a storage failure stops
 * the session from accepting commands while connected players can still read their view.
 */
export async function startGameServer(options: GameServerOptions): Promise<GameServer> {
  const storeOptions = {
    content: options.content,
    ...(options.snapshotEvery !== undefined ? { snapshotEvery: options.snapshotEvery } : {}),
    ...(options.openFile ? { openFile: options.openFile } : {}),
  };
  const created = !sessionExists(options.sessionDir);
  let opened: OpenResult;
  if (created) {
    const setup = options.newSession();
    const world = createWorld(options.content, setup.adventureId);
    const fresh = createGameSession(world, createInitialState(world, setup));
    opened = createStoredSession(options.sessionDir, fresh, storeOptions);
  } else {
    opened = openStoredSession(options.sessionDir, storeOptions);
  }
  if (!opened.ok) throw new RecoveryError(opened.problems);
  const { store } = opened;

  const session = durableSession(opened.session, store);
  const host = createSessionHost(session, {
    onInternalError: (error, context) => console.error('[btb] command failed', context, error),
    ...(options.now ? { now: options.now } : {}),
    ...(options.disconnectGraceMs !== undefined
      ? { disconnectGraceMs: options.disconnectGraceMs }
      : {}),
  });

  const sockets = new Set<WebSocket>();
  const sendRaw = (socket: WebSocket, raw: string): void => {
    if (socket.readyState === socket.OPEN) socket.send(raw);
  };

  const ticker = setInterval(() => host.tick(), options.tickMs ?? 250);
  const pausedNotice = encodeMessage({
    type: 'error',
    message: 'The game is paused: the server could not save. The owner has been told.',
  });
  session.onHalt((error) => {
    clearInterval(ticker);
    console.error('[btb] journal write failed; the session no longer accepts commands', error);
    for (const socket of sockets) sendRaw(socket, pausedNotice);
  });

  const allowOrigin = options.allowOrigin ?? isLoopbackOrigin;
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  const http = createServer((_request, response) => {
    response.writeHead(426, { 'content-type': 'text/plain' });
    response.end(`Connect with a WebSocket to ${PLAY_PATH}?player=<id>\n`);
  });

  http.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const refuse = (status: number, reason: string): void => {
      socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\n\r\n`);
    };
    const url = new URL(request.url ?? '/', 'http://server');
    if (url.pathname !== PLAY_PATH) return refuse(404, 'Not Found');
    const origin = request.headers.origin;
    if (origin !== undefined && !allowOrigin(origin)) return refuse(403, 'Forbidden');
    const playerId = url.searchParams.get('player') ?? '';
    if (!session.getState().players[playerId]) return refuse(404, 'Not Found');
    wss.handleUpgrade(request, socket, head, (ws) => {
      sockets.add(ws);
      const connection = host.connect(playerId, (raw) => sendRaw(ws, raw));
      // Players joining a halted session can still read their view, and are told why commands fail.
      if (session.haltedBy !== null) sendRaw(ws, pausedNotice);
      ws.on('message', (data, isBinary) => {
        if (isBinary) {
          sendRaw(ws, encodeMessage({ type: 'error', message: 'Messages must be text.' }));
          return;
        }
        const bytes = Array.isArray(data)
          ? Buffer.concat(data)
          : Buffer.isBuffer(data)
            ? data
            : Buffer.from(data);
        connection.receive(bytes.toString('utf8'));
      });
      ws.on('close', () => {
        sockets.delete(ws);
        connection.close();
      });
      ws.on('error', (error) => console.warn('[btb] socket error', error.message));
    });
  });

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(options.port, options.hostname ?? '127.0.0.1', () => {
      http.off('error', reject);
      resolve();
    });
  });

  let closing: Promise<void> | undefined;
  return {
    port: (http.address() as AddressInfo).port,
    host,
    session,
    opened: {
      created,
      replayedEntries: opened.recovered.entries,
      tornBytes: opened.recovered.tornBytes,
    },
    close() {
      closing ??= (async () => {
        clearInterval(ticker);
        for (const socket of sockets) socket.terminate();
        await new Promise<void>((resolve) => wss.close(() => resolve()));
        await new Promise<void>((resolve) => http.close(() => resolve()));
        // Every acknowledged change is already durable: closing writes nothing.
        store.close();
      })();
      return closing;
    },
  };
}
