/**
 * A two-way pipe carrying encoded protocol messages. The local transport talks to an in-browser
 * session; a WebSocket transport will talk to the server. Game code never knows which.
 */
export interface Transport {
  send(raw: string, immediateOnly?: boolean): void;
  onMessage(handler: (raw: string) => void): void;
  close(): void;
}
