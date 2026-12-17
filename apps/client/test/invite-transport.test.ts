import { expect, it } from 'vitest';
import { inviteProtocols, serverUrlFromLocation } from '../src/net/websocket-transport';
it('sends the capability only in the invitation handshake, never in the server URL', () => {
  const key = 'k'.repeat(43);
  expect(inviteProtocols('#btb=' + key)).toEqual(['btb-v1', key]);
  expect(inviteProtocols('#btb=' + key + 'x')).toBeUndefined();
  expect(inviteProtocols('')).toBeUndefined();
  expect(serverUrlFromLocation('?server=wss://test.invalid&invite=1')).toBe(
    'wss://test.invalid/play?player=player-1',
  );
});
