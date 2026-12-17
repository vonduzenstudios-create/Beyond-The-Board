import type { Transport } from './transport';

/**
 * The transport to the game server (ADR 0021). Reconnects with backoff after the connection
 * drops; the server sends a full `welcome` on every connect, so nothing needs replaying.
 * Messages sent while disconnected wait and go out on reconnect: commands carry ids, and the
 * server's command ledger answers a repeated id with its first result instead of running it again.
 */
/** A launch-scoped capability. The fragment stays out of HTTP URLs and referrers. */
export function inviteProtocols(hash: string): string[] | undefined {
  const match = /^#btb=([a-zA-Z0-9_-]{43})$/.exec(hash);
  return match ? ['btb-v1', match[1]!] : undefined;
}

export interface WebSocketTransportEvents {
  readonly protocols?: string[];
  /** Invite sessions must never replay offline input, even while waiting for a fresh welcome. */
  readonly readyToSend?: () => boolean;
  readonly onOpen?: () => void;
  readonly onDrop?: (willRetry: boolean) => void;
}

const MAX_QUEUED = 50;
const RETRY_MS = [500, 1000, 2000, 4000, 8000];

export class WebSocketTransport implements Transport {
  private socket: WebSocket | undefined;
  private handler: ((raw: string) => void) | undefined;
  private readonly queue: string[] = [];
  private attempt = 0;
  private closed = false;
  private retry: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly url: string,
    private readonly events: WebSocketTransportEvents = {},
  ) {
    this.open();
  }

  private open(): void {
    const socket = new WebSocket(this.url, this.events.protocols);
    this.socket = socket;
    socket.addEventListener('open', () => {
      this.attempt = 0;
      this.events.onOpen?.();
      for (const raw of this.queue.splice(0)) socket.send(raw);
    });
    socket.addEventListener('message', (event: MessageEvent<unknown>) => {
      if (typeof event.data === 'string') this.handler?.(event.data);
    });
    socket.addEventListener('close', () => {
      if (this.socket !== socket) return;
      this.socket = undefined;
      if (this.closed) return;
      this.events.onDrop?.(true);
      const wait = RETRY_MS[Math.min(this.attempt, RETRY_MS.length - 1)] ?? 8000;
      this.attempt += 1;
      this.retry = setTimeout(() => this.open(), wait);
    });
  }

  send(raw: string, immediateOnly = false): void {
    if (
      this.events.readyToSend &&
      (this.socket?.readyState !== WebSocket.OPEN || !this.events.readyToSend())
    )
      return;
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(raw);
    else if (!immediateOnly && this.queue.length < MAX_QUEUED) this.queue.push(raw);
  }

  onMessage(handler: (raw: string) => void): void {
    this.handler = handler;
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.retry);
    this.socket?.close(1000, 'Client closed');
    this.socket = undefined;
  }
}

/**
 * The server to play on, from the page address: `?server=ws://127.0.0.1:8787&player=player-1`.
 * Without `server` the game runs in this browser with the mock GM (local play).
 */
export function serverUrlFromLocation(search: string): string | undefined {
  const params = new URLSearchParams(search);
  const server = params.get('server');
  if (!server) return undefined;
  let url: URL;
  try {
    url = new URL(server);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return undefined;
  if (url.pathname === '/' || url.pathname === '') url.pathname = '/play';
  url.searchParams.set('player', params.get('player') ?? 'player-1');
  return url.toString();
}
