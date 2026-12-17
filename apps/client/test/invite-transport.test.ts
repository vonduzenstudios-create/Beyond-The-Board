import { createUiState } from '@btb/ui';
import { loadContent } from '@btb/content';
import { roomsRawContent } from '@btb/content/testing';
import { createGameSession, createWorld, createInitialState } from '@btb/session';
import { encodeMessage, PROTOCOL_VERSION } from '@btb/protocol';
import { GameClient } from '../src/net/game-client';
import { vi, afterEach, expect, it } from 'vitest';
import {
  WebSocketTransport,
  inviteProtocols,
  serverUrlFromLocation,
} from '../src/net/websocket-transport';
it('sends the capability only in the invitation handshake, never in the server URL', () => {
  const key = 'k'.repeat(43);
  expect(inviteProtocols('#btb=' + key)).toEqual(['btb-v1', key]);
  expect(inviteProtocols('#btb=' + key + 'x')).toBeUndefined();
  expect(inviteProtocols('')).toBeUndefined();
  expect(serverUrlFromLocation('?server=wss://test.invalid&invite=1')).toBe(
    'wss://test.invalid/play?player=player-1',
  );
});

class TestSocket extends EventTarget {
  static readonly OPEN = 1;
  static latest: TestSocket;
  readonly sent: string[] = [];
  readyState = 0;
  constructor() {
    super();
    TestSocket.latest = this;
  }
  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }
  send(raw: string) {
    this.sent.push(raw);
  }
  close() {
    this.readyState = 3;
    this.dispatchEvent(new Event('close'));
  }
  receive(data: string) {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it('pauses invited commands and controls until a fresh, same-session welcome', () => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', TestSocket);
  const result = loadContent(roomsRawContent());
  if (!result.ok) throw Error('Test content');
  const world = createWorld(result.bundle, 'test-rooms');
  const session = createGameSession(
    world,
    createInitialState(world, {
      sessionId: 'game',
      seed: 1,
      players: [{ playerId: 'p1', displayName: 'P', isHost: true, characterIds: ['hero-1'] }],
    }),
    [],
  );
  const view = session.projectFor('p1');
  const welcome = (sessionId: string) =>
    encodeMessage({
      type: 'welcome',
      protocolVersion: PROTOCOL_VERSION,
      view: { ...view, sessionId },
      hostTime: 10,
    });
  const ui = createUiState();
  const transport = new WebSocketTransport('wss://offline.invalid', {
    protocols: ['btb-v1', 'a'.repeat(43)],
    readyToSend: () => ui.connection.peek() === 'connected',
    onDrop: () => {
      ui.connection.value = 'connecting';
    },
  });
  const client = new GameClient(transport, ui);
  const change = vi.fn();
  client.onSessionChange(change);
  const act = () =>
    client.submit({
      type: 'DeclareIntent',
      payload: { actorId: 'hero-1', intentType: 'improvise', targetIds: [], text: 'I listen.' },
    });
  const first = TestSocket.latest;
  first.open();
  first.receive(welcome('game'));
  act();
  expect(first.sent).toHaveLength(1);
  first.close();
  expect(ui.view.peek()?.sessionId).toBe('game');
  act();
  client.control({ type: 'new-game' });
  vi.advanceTimersByTime(500);
  const second = TestSocket.latest;
  second.open();
  act();
  client.control({ type: 'new-game' });
  expect(second.sent).toHaveLength(0);
  second.receive(welcome('game'));
  expect(second.sent).toHaveLength(0);
  act();
  expect(second.sent).toHaveLength(1);
  second.close();
  vi.advanceTimersByTime(500);
  const third = TestSocket.latest;
  third.open();
  third.receive(welcome('other'));
  expect(change).toHaveBeenCalledOnce();
  act();
  client.control({ type: 'new-game' });
  expect(third.sent).toHaveLength(0);
  transport.close();
});
it('preserves buffering for ordinary sockets', () => {
  vi.stubGlobal('WebSocket', TestSocket);
  const transport = new WebSocketTransport('wss://offline.invalid');
  transport.send('queued');
  TestSocket.latest.open();
  expect(TestSocket.latest.sent).toEqual(['queued']);
  transport.close();
});
