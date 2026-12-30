import { randomUUID } from 'node:crypto';
import { existsSync, renameSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { partyCharacterIds, type ContentBundle } from '@btb/content';
import {
  decodeControlMessage,
  encodeMessage,
  type AdventureChoice,
  type ControlMessage,
} from '@btb/protocol';
import {
  createGameSession,
  createInitialState,
  createSessionHost,
  createWorld,
  type GameSession,
  type HostConnection,
  type SessionHost,
  type SessionSetup,
} from '@btb/session';
import { WebSocketServer, type WebSocket } from 'ws';
import { durableSession, type DurableSession } from './durable-session';
import { inviteSpend, type InviteHub } from './invite-hub';
import { unplayableReason } from './players';
import { worldFileHandler } from './world-files';
import type { ServerGm } from './gm/runtime';
import { diagnosticsWriter, openResponseStore, type DurableResponseStore } from './gm/stores';
import type { AppendFile } from './journal';
import {
  createStoredSession,
  openStoredSession,
  sessionExists,
  type OpenResult,
  type SessionStore,
} from './session-store';

/** Clients connect to ws://<host>:<port>/play?player=<playerId>. */
export const PLAY_PATH = '/play';
const MAX_MESSAGE_BYTES = 64 * 1024;

export interface NewSessionSetup extends SessionSetup {
  readonly adventureId: string;
}

export interface GameServerOptions {
  readonly content: ContentBundle;
  /** The session's own directory (journal, snapshots, recorded GM responses, lock). */
  readonly sessionDir: string;
  /**
   * Used when `sessionDir` holds no session yet (with no adventure id: the server's default), and
   * for every new game (with the adventure picked, or the current one). Each call should give a
   * new session id: spend records and recorded responses are keyed by it. Throws when the
   * adventure cannot be hosted with this server's players.
   */
  readonly newSession: (adventureId?: string) => NewSessionSetup;
  /**
   * Start afresh even if `sessionDir` holds a session (`--reset`). The replacement is built and
   * checked first; only then is the old session set aside. If it cannot be built, startup fails
   * with a `SetupError` and the old session stays where it is.
   */
  readonly reset?: boolean;
  readonly port: number;
  /** Interface to listen on. Defaults to loopback: there is no player authentication yet. */
  readonly hostname?: string;
  /** One independently saved game, served only via the authenticated playtest listener. */
  readonly invitation?: {
    readonly hub: InviteHub;
    readonly owner?: boolean;
    readonly key: string;
    readonly adventureId: string;
  };
  /**
   * Browser origins allowed to connect, so that an unrelated web page cannot open a socket to a
   * server on this machine. Requests without an Origin header (non-browser clients) are allowed.
   */
  readonly allowOrigin?: (origin: string) => boolean;
  /** Directory of world packs (`<private content root>/worlds`), served at /world/ (ADR 0034). */
  readonly worldsRoot?: string;
  /** The GM. Without one the session is hosted with no GM (tests of the transport alone). */
  readonly gm?: ServerGm;
  /** How often due timers and disconnects are checked. */
  readonly tickMs?: number;
  readonly disconnectGraceMs?: number;
  readonly snapshotEvery?: number;
  readonly now?: () => number;
  /** Tests only: a journal file that fails at chosen points. */
  readonly openFile?: (path: string) => AppendFile;
  readonly log?: (line: string) => void;
}

export interface GameServer {
  readonly port: number;
  /** The current session's host and session; a new game replaces both. */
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

/**
 * Thrown when a new game cannot be set up (unknown or unplayable adventure, characters that do not
 * fit): nothing was written or moved. Its message is for the server's owner, not for players.
 */
export class SetupError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'SetupError';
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
 * Moves a session directory aside (kept, not deleted: a finished playthrough may be worth a
 * look) and returns where it went.
 */
export function setSessionAside(sessionDir: string, why: 'reset' | 'ended'): string | undefined {
  if (!existsSync(sessionDir)) return undefined;
  const aside = `${sessionDir}.${why}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  renameSync(sessionDir, aside);
  return aside;
}

/** One hosted session: its durable state, host, timers and recorded GM responses. */
interface Slot {
  readonly session: DurableSession;
  readonly store: SessionStore;
  readonly host: SessionHost;
  readonly responses: DurableResponseStore;
  readonly ticker: ReturnType<typeof setInterval>;
}

/**
 * Hosts one authoritative session over WebSocket. Opening recovers it from its directory (or
 * creates it), every change is journaled before it is acknowledged, and a storage failure stops
 * the session from accepting commands while connected players can still read their view. The
 * host player may start a new game (the old session is set aside) and switch the GM's model.
 */
export async function startGameServer(options: GameServerOptions): Promise<GameServer> {
  const log = options.log ?? ((line: string) => console.info(line));
  const storeOptions = {
    content: options.content,
    ...(options.snapshotEvery !== undefined ? { snapshotEvery: options.snapshotEvery } : {}),
    ...(options.openFile ? { openFile: options.openFile } : {}),
  };
  const sockets = new Map<
    WebSocket,
    { playerId: string; token: string; connection: HostConnection }
  >();
  const sendRaw = (socket: WebSocket, raw: string): void => {
    if (socket.readyState === socket.OPEN) socket.send(raw);
  };
  const pausedNotice = encodeMessage({
    type: 'error',
    message: 'The game is paused: the server could not save. The owner has been told.',
  });
  // Titles only: a client learns nothing else about an adventure until it plays it (ADR 0024 §6).
  // An adventure with no party characters is not offered: nobody could play it.
  const adventures: AdventureChoice[] = [...options.content.adventures.values()]
    .filter(
      (adventure) =>
        (!options.invitation || adventure.id === options.invitation.adventureId) &&
        partyCharacterIds(adventure).length > 0,
    )
    .map((adventure) => ({ id: adventure.id, title: adventure.title }))
    .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const sendInfo = (socket: WebSocket): void => {
    if (options.gm) {
      const info = options.gm.info();
      sendRaw(
        socket,
        encodeMessage({
          type: 'server-info',
          info: {
            ...info,
            ...(options.invitation && !options.invitation.owner
              ? { spend: inviteSpend(info.spend) }
              : {}),
            adventures,
            ...(options.worldsRoot ? { worldToken: sockets.get(socket)?.token } : {}),
          },
        }),
      );
    }
  };

  /**
   * A fresh session, built in memory: nothing is written or set aside if this throws. It must be
   * playable: some player controls a party character (observers alone are not a game).
   */
  const freshSession = (adventureId?: string): GameSession => {
    try {
      const setup = options.newSession(adventureId);
      const world = createWorld(options.content, setup.adventureId);
      const problem = unplayableReason(world.adventure, setup.players);
      if (problem) throw new Error(`a game nobody can play: ${problem}`);
      return createGameSession(world, createInitialState(world, setup));
    } catch (error) {
      if (error instanceof SetupError) throw error;
      throw new SetupError(error instanceof Error ? error.message : String(error), {
        cause: error,
      });
    }
  };

  const openSlot = (fresh?: GameSession): { slot: Slot; opened: GameServer['opened'] } => {
    const created = !sessionExists(options.sessionDir);
    let result: OpenResult;
    if (created) {
      result = createStoredSession(options.sessionDir, fresh ?? freshSession(), storeOptions);
    } else {
      result = openStoredSession(options.sessionDir, storeOptions);
    }
    if (!result.ok) throw new RecoveryError(result.problems);
    if (
      options.invitation &&
      result.session.getState().adventureId !== options.invitation.adventureId
    ) {
      result.store.close();
      throw new SetupError('This save belongs to a different adventure.');
    }
    const responses = openResponseStore(options.sessionDir);
    if (!responses.ok) {
      result.store.close();
      throw new RecoveryError(responses.problems);
    }
    const session = durableSession(result.session, result.store);
    const host = createSessionHost(session, {
      onInternalError: (error, context) => console.error('[btb] command failed', context, error),
      ...(options.now ? { now: options.now } : {}),
      ...(options.disconnectGraceMs !== undefined
        ? { disconnectGraceMs: options.disconnectGraceMs }
        : {}),
    });
    const ticker = setInterval(() => host.tick(), options.tickMs ?? 250);
    session.onHalt((error) => {
      clearInterval(ticker);
      options.gm?.detach();
      console.error('[btb] journal write failed; the session no longer accepts commands', error);
      for (const socket of sockets.keys()) sendRaw(socket, pausedNotice);
    });
    options.gm?.attach(
      host,
      responses.store,
      session.getState().sessionId,
      // The invitation host recovers the shared ledger once, before any GM starts.
      !created && !options.invitation,
      diagnosticsWriter(options.sessionDir),
      options.invitation
        ? () => [...sockets.keys()].some((socket) => socket.readyState === socket.OPEN)
        : undefined,
    );
    return {
      slot: { session, store: result.store, host, responses: responses.store, ticker },
      opened: {
        created,
        replayedEntries: result.recovered.entries,
        tornBytes: result.recovered.tornBytes,
      },
    };
  };

  const closeSlot = (slot: Slot): void => {
    clearInterval(slot.ticker);
    options.gm?.detach();
    // Every acknowledged change is already durable: closing writes nothing.
    slot.responses.close();
    slot.store.close();
  };

  // A saved session is recovered as saved (its adventure and controllers); new-game settings are
  // checked only when a game is created, or replaced with --reset, and before anything moves.
  let first: ReturnType<typeof openSlot>;
  if (options.reset && sessionExists(options.sessionDir)) {
    const fresh = freshSession();
    const aside = setSessionAside(options.sessionDir, 'reset');
    if (aside) log(`Previous session moved to ${aside}`);
    first = openSlot(fresh);
  } else {
    first = openSlot();
  }
  const opened = first.opened;
  let slot = first.slot;
  const unsubscribeInfo = options.gm?.onInfoChange(() => {
    for (const socket of sockets.keys()) sendInfo(socket);
  });

  const connectSocket = (socket: WebSocket, playerId: string): void => {
    const connection = slot.host.connect(playerId, (raw) => sendRaw(socket, raw));
    sockets.set(socket, { playerId, connection, token: randomUUID() });
    // Players joining a halted session can still read their view, and are told why commands fail.
    if (slot.session.haltedBy !== null) sendRaw(socket, pausedNotice);
    sendInfo(socket);
    if (options.invitation) options.gm?.playerJoined();
  };

  const newGame = (fresh: GameSession): void => {
    closeSlot(slot);
    const aside = setSessionAside(options.sessionDir, 'ended');
    if (aside) log(`Previous session moved to ${aside}`);
    ({ slot } = openSlot(fresh));
    log(`New game: session "${slot.session.getState().sessionId}"`);
    for (const [socket, { playerId, connection }] of [...sockets]) {
      connection.close();
      if (slot.session.getState().players[playerId]) connectSocket(socket, playerId);
      else {
        sockets.delete(socket);
        socket.close(1000, 'Not a player in the new game');
      }
    }
  };

  const control = (socket: WebSocket, playerId: string, message: ControlMessage): void => {
    const reply = (text: string): void =>
      sendRaw(socket, encodeMessage({ type: 'error', message: text }));
    if (!slot.session.getState().players[playerId]?.isHost) {
      reply('Only the host can do that.');
      return;
    }
    if (message.type === 'new-game') {
      const adventureId = message.adventureId ?? slot.session.getState().adventureId;
      if (!adventures.some((adventure) => adventure.id === adventureId)) {
        reply('This server has no such adventure.');
        return;
      }
      // Built before anything is closed or moved: an adventure this server cannot host (its
      // players' characters are not in it) leaves the current game as it was.
      let fresh: GameSession;
      try {
        fresh = freshSession(adventureId);
      } catch (error) {
        // The reason can name characters and factions of an adventure nobody has played yet:
        // it stays in the server console. The host gets a plain refusal.
        console.error('[btb] could not set up the adventure', adventureId, error);
        reply(
          'This server cannot start that adventure with its players. The reason is in the server console.',
        );
        return;
      }
      try {
        newGame(fresh);
      } catch (error) {
        console.error('[btb] could not start a new game', error);
        reply('The server could not start a new game. See the server console.');
      }
      return;
    }
    if (!options.gm) {
      reply('This server has no GM.');
      return;
    }
    const result = options.gm.select(message.profile);
    if (!result.ok) {
      reply(result.reason);
      // Puts the picker back on the model actually in use.
      sendInfo(socket);
    }
  };

  const allowOrigin = options.allowOrigin ?? isLoopbackOrigin;
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  const serveWorldFile = worldFileHandler(options.worldsRoot, allowOrigin, (token, locationId) => {
    const client = [...sockets.values()].find((c) => c.token === token);
    if (!client) return undefined;
    const view = slot.session
      .projectFor(client.playerId)
      .locations.find((board) => board.location.id === locationId);
    if (!view) return undefined;
    return {
      location: view.location.id,
      packId: slot.session.world.locations.get(locationId)?.definition.worldPackId ?? locationId,
      regions: new Set(view.location.map.regions.map((r) => r.id)),
      objects: new Set(view.objects.map((o) => o.id)),
    };
  });
  const http = createServer((request, response) => {
    if (serveWorldFile(request, response)) return;
    response.writeHead(426, { 'content-type': 'text/plain' });
    response.end(`Connect with a WebSocket to ${PLAY_PATH}?player=<id>\n`);
  });

  const upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer): void => {
    const refuse = (status: number, reason: string): void => {
      socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\n\r\n`);
    };
    const url = new URL(request.url ?? '/', 'http://server');
    if (url.pathname !== PLAY_PATH) return refuse(404, 'Not Found');
    const origin = request.headers.origin;
    if (origin !== undefined && !allowOrigin(origin)) return refuse(403, 'Forbidden');
    const playerId = url.searchParams.get('player') ?? '';
    if (!slot.session.getState().players[playerId]) return refuse(404, 'Not Found');
    wss.handleUpgrade(request, socket, head, (ws) => {
      connectSocket(ws, playerId);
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
        const raw = bytes.toString('utf8');
        const control_ = decodeControlMessage(raw);
        if (control_.success) {
          control(ws, playerId, control_.data);
          return;
        }
        sockets.get(ws)?.connection.receive(raw);
      });
      ws.on('close', () => {
        sockets.get(ws)?.connection.close();
        sockets.delete(ws);
      });
      ws.on('error', (error) => console.warn('[btb] socket error', error.message));
    });
  };

  let unmount: (() => void) | undefined;
  if (options.invitation) {
    unmount = options.invitation.hub.mount(options.invitation.key, {
      upgrade,
      serveWorldFile,
      hasToken: (token) => [...sockets.values()].some((s) => s.token === token),
    });
  } else {
    http.on('upgrade', upgrade);
    await new Promise<void>((resolve, reject) => {
      http.once('error', reject);
      http.listen(options.port, options.hostname ?? '127.0.0.1', () => {
        http.off('error', reject);
        resolve();
      });
    });
  }
  let closing: Promise<void> | undefined;
  return {
    port: options.invitation?.hub.port ?? (http.address() as AddressInfo).port,
    get host() {
      return slot.host;
    },
    get session() {
      return slot.session;
    },
    opened,
    close() {
      closing ??= (async () => {
        unmount?.();
        unsubscribeInfo?.();
        for (const socket of sockets.keys()) socket.terminate();
        await new Promise<void>((resolve) => wss.close(() => resolve()));
        if (http.listening) await new Promise<void>((resolve) => http.close(() => resolve()));
        closeSlot(slot);
      })();
      return closing;
    },
  };
}
