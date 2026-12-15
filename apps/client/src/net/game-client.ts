import {
  decodeServerMessage,
  encodeMessage,
  PROTOCOL_VERSION,
  type Command,
  type GameEvent,
  type PlayerView,
} from '@btb/protocol';
import type { UiState } from '@btb/ui';
import type { Transport } from './transport';

type CommandInput = Command extends infer C ? (C extends Command ? Omit<C, 'id'> : never) : never;

export interface ViewUpdate {
  readonly view: PlayerView;
  readonly events: readonly GameEvent[];
  /** True for a full resync (welcome), where presentation should snap rather than animate. */
  readonly snapshot: boolean;
}

/**
 * The client's end of the protocol: sends commands with fresh ids, validates every incoming
 * message, publishes the latest view to the UI and notifies presentation of committed events.
 */
export class GameClient {
  private readonly listeners = new Set<(update: ViewUpdate) => void>();

  constructor(
    private readonly transport: Transport,
    private readonly ui: UiState,
  ) {
    transport.onMessage(this.receive);
  }

  submit(command: CommandInput): void {
    const full = { ...command, id: crypto.randomUUID() } as Command;
    this.transport.send(encodeMessage({ type: 'command', command: full }));
  }

  requestSync(): void {
    this.transport.send(encodeMessage({ type: 'sync' }));
  }

  onUpdate(listener: (update: ViewUpdate) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private readonly receive = (raw: string): void => {
    const decoded = decodeServerMessage(raw);
    if (!decoded.success) {
      console.error('[btb] invalid server message', decoded.error.issues);
      this.ui.notify('Received an invalid message from the game session.', 'warning');
      return;
    }
    const message = decoded.data;
    switch (message.type) {
      case 'welcome':
        if (message.protocolVersion !== PROTOCOL_VERSION) {
          this.ui.connection.value = 'error';
          console.error(
            `[btb] protocol mismatch: host ${message.protocolVersion}, client ${PROTOCOL_VERSION}`,
          );
          return;
        }
        this.ui.connection.value = 'connected';
        this.publish({ view: message.view, events: [], snapshot: true });
        return;
      case 'update':
        this.publish({ view: message.view, events: message.events, snapshot: false });
        return;
      case 'command-result':
        if (message.outcome === 'rejected' && message.rejection)
          this.ui.notify(message.rejection.message, 'warning');
        return;
      case 'error':
        this.ui.notify(message.message, 'warning');
        return;
      case 'narration':
        // Streamed GM narration arrives with the GM orchestrator (Phase 3, step 2).
        return;
    }
  };

  private publish(update: ViewUpdate): void {
    this.ui.view.value = update.view;
    for (const listener of this.listeners) listener(update);
  }
}
