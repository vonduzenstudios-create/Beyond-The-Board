import {
  decodeServerMessage,
  encodeMessage,
  PROTOCOL_VERSION,
  type Command,
  type ControlMessage,
  type GameEvent,
  type PlayerView,
} from '@btb/protocol';
import type { CommandInput, UiState } from '@btb/ui';
import type { Transport } from './transport';

export interface NarrationChunk {
  readonly adjudicationId: number;
  readonly delta: string;
  readonly done: boolean;
}

/** Something the GM says outside any adjudication: the portal introduction, a combat line. */
export interface GmSpeech {
  readonly kind: 'introduction' | 'combat';
  readonly gameMasterId: string;
  readonly text: string;
}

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
  private readonly narrationListeners = new Set<(chunk: NarrationChunk) => void>();
  private readonly speechListeners = new Set<(speech: GmSpeech) => void>();
  /** Host clock minus local clock, from the last message that carried host time. */
  private hostOffset = 0;
  private sessionId: string | undefined;
  private readonly sessionListeners = new Set<() => void>();
  private readonly warned = new Set<string>();

  constructor(
    private readonly transport: Transport,
    private readonly ui: UiState,
  ) {
    transport.onMessage(this.receive);
  }

  private readonly refusals = new Map<string, () => void>();
  submitStep(
    command: Extract<CommandInput, { type: 'MoveCharacter' }>,
    refused: () => void,
  ): () => void {
    const id = crypto.randomUUID();
    this.refusals.set(id, refused);
    this.transport.send(encodeMessage({ type: 'command', command: { ...command, id } }), true);
    return () => this.refusals.delete(id);
  }

  submit(command: CommandInput, beforeSend?: (commandId: string) => void): void {
    const full = { ...command, id: crypto.randomUUID() } as Command;
    beforeSend?.(full.id);
    this.transport.send(encodeMessage({ type: 'command', command: full }));
  }

  /** Server-only requests from the host: start a new game, switch the GM's model. */
  control(message: ControlMessage): void {
    this.transport.send(encodeMessage(message));
  }

  /** Called when the host starts a new game on the server (a different session is welcomed). */
  onSessionChange(listener: () => void): () => void {
    this.sessionListeners.add(listener);
    return () => this.sessionListeners.delete(listener);
  }

  requestSync(): void {
    this.transport.send(encodeMessage({ type: 'sync' }));
  }

  /** The host's clock as best this client can tell, for deadlines and countdowns. */
  hostNow(): number {
    return Date.now() + this.hostOffset;
  }

  onGmSpeech(listener: (speech: GmSpeech) => void): () => void {
    this.speechListeners.add(listener);
    return () => this.speechListeners.delete(listener);
  }

  onNarration(listener: (chunk: NarrationChunk) => void): () => void {
    this.narrationListeners.add(listener);
    return () => this.narrationListeners.delete(listener);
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
        for (const reject of this.refusals.values()) reject();
        this.refusals.clear();
        if (message.protocolVersion !== PROTOCOL_VERSION) {
          this.ui.connection.value = 'error';
          this.ui.notify(
            'This page and the game server are different versions. Reload the page, and update the server if it still happens.',
            'warning',
          );
          console.error(
            `[btb] protocol mismatch: host ${message.protocolVersion}, client ${PROTOCOL_VERSION}`,
          );
          return;
        }
        this.hostOffset = message.hostTime - Date.now();
        if (this.sessionId !== undefined && this.sessionId !== message.view.sessionId) {
          this.ui.connection.value = 'connecting';
          this.sessionId = message.view.sessionId;
          for (const listener of this.sessionListeners) listener();
          return;
        }
        this.sessionId = message.view.sessionId;
        this.publish({ view: message.view, events: [], snapshot: true });
        this.ui.connection.value = 'connected';
        return;
      case 'update':
        this.hostOffset = message.hostTime - Date.now();
        this.publish({ view: message.view, events: message.events, snapshot: false });
        return;
      case 'command-result':
        if (message.outcome !== 'accepted') this.refusals.get(message.commandId)?.();
        this.refusals.delete(message.commandId);
        if (message.outcome === 'rejected' && message.rejection)
          this.ui.notify(message.rejection.message, 'warning');
        return;
      case 'error':
        this.ui.notify(message.message, 'warning');
        return;
      case 'narration':
        for (const listener of this.narrationListeners) listener(message);
        return;
      case 'gm-speech':
        for (const listener of this.speechListeners)
          listener({ kind: message.kind, gameMasterId: message.gameMasterId, text: message.text });
        return;
      case 'server-info':
        this.ui.server.value = message.info;
        for (const warning of message.info.spend.warnings) {
          // One notice per limit, not one per percent.
          const key = warning.replace(/\d+%/, '');
          if (this.warned.has(key)) continue;
          this.warned.add(key);
          this.ui.notify(warning, 'warning');
        }
        return;
    }
  };

  private publish(update: ViewUpdate): void {
    this.ui.view.value = update.view;
    for (const listener of this.listeners) listener(update);
  }
}
