import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import type { ServerInfo } from '@btb/protocol';
import { z } from 'zod';
import { WORLD_PATH } from './world-files';

export const PLAYTEST = 'https://vonduzenstudios-create.github.io/Beyond-The-Board/';
export const PAGES_ORIGIN = new URL(PLAYTEST).origin;
const handshake = z.string().regex(/^btb-v1, *[A-Za-z0-9_-]{43}$/);
const inviteKey = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const makeInviteKey = () => randomBytes(32).toString('base64url');

export function playLink(server: string, key: string): string {
  const page = new URL(PLAYTEST);
  page.searchParams.set('server', server);
  page.searchParams.set('invite', '1');
  page.hash = 'btb=' + inviteKey.parse(key);
  return page.href;
}
/** Never forward host-wide totals, warnings or limits to remote players. */
export function inviteSpend(spend: ServerInfo['spend']): ServerInfo['spend'] {
  return {
    sessionOnly: true,
    sessionUsd: spend.sessionUsd,
    sessionLimitUsd: spend.sessionLimitUsd,
    warnings: [],
  };
}

interface Game {
  upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void;
  hasToken(token: string): boolean;
  serveWorldFile(request: IncomingMessage, response: ServerResponse): boolean;
}

/** Only this listener is forwarded. The browser offers a non-secret first subprotocol
 * (echoed by ws), followed by its private capability. No query string credentials.
 * The scene loader keeps using a separate, connection-bound world token. */
export class InviteHub {
  private readonly games = new Map<string, Game>();
  private readonly http = createServer(
    { maxHeaderSize: 8192, headersTimeout: 10000, requestTimeout: 15000 },
    (req, res) => {
      if (req.headers.origin === PAGES_ORIGIN && WORLD_PATH.test(req.url ?? '')) {
        if (req.method === 'OPTIONS') {
          res
            .writeHead(204, {
              'access-control-allow-origin': PAGES_ORIGIN,
              'access-control-allow-headers': 'Authorization',
              'access-control-allow-methods': 'GET',
              'access-control-allow-private-network': 'true',
              vary: 'Origin',
            })
            .end();
          return;
        }
        const token = /^Bearer ([a-f0-9-]{36})$/.exec(req.headers.authorization ?? '')?.[1];
        if (req.method === 'GET' && token) {
          for (const game of this.games.values()) {
            if (game.hasToken(token) && game.serveWorldFile(req, res)) return;
          }
        }
      }
      res.writeHead(404, { 'cache-control': 'no-store' }).end();
    },
  );

  constructor() {
    this.http.on('upgrade', (req, socket, head) => {
      const protocols = handshake.safeParse(req.headers['sec-websocket-protocol']);
      const game = protocols.success ? this.games.get(protocols.data.slice(-43)) : undefined;
      if (
        !game ||
        req.headers.origin !== PAGES_ORIGIN ||
        req.url !== '/play?player=player-1' ||
        req.method !== 'GET'
      ) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        return;
      }
      // The second offered protocol is never negotiated or forwarded.
      req.headers['sec-websocket-protocol'] = 'btb-v1';
      game.upgrade(req, socket, head);
    });
  }

  get port(): number {
    return (this.http.address() as AddressInfo).port;
  }

  async listen(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.http.once('error', reject);
      this.http.listen(0, '127.0.0.1', () => {
        this.http.off('error', reject);
        resolve();
      });
    });
  }

  mount(key: string, game: Game): () => void {
    inviteKey.parse(key);
    if (this.games.has(key)) throw new Error('Duplicate playtest invite.');
    this.games.set(key, game);
    return () => {
      this.games.delete(key);
    };
  }

  async close(): Promise<void> {
    this.games.clear();
    if (this.http.listening)
      await new Promise<void>((resolve) => {
        this.http.close(() => resolve());
        this.http.closeAllConnections();
      });
  }
}
