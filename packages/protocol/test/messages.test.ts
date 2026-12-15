import { describe, expect, it } from 'vitest';
import { CommandSchema, decodeClientMessage, decodeServerMessage, encodeMessage } from '../src';

describe('protocol messages', () => {
  it('round-trips a command message through the wire codec', () => {
    const message = {
      type: 'command' as const,
      command: {
        id: 'cmd-1',
        type: 'MoveCharacter' as const,
        payload: { characterId: 'hero', destination: { col: 2, row: 3 } },
      },
    };
    const decoded = decodeClientMessage(encodeMessage(message));
    expect(decoded.success && decoded.data).toEqual(message);
  });

  it('rejects malformed JSON, unknown commands and bad payloads', () => {
    expect(decodeClientMessage('{nope').success).toBe(false);
    expect(
      decodeClientMessage(
        JSON.stringify({ type: 'command', command: { id: 'x', type: 'DeleteWorld', payload: {} } }),
      ).success,
    ).toBe(false);
    expect(
      CommandSchema.safeParse({
        id: 'x',
        type: 'MoveCharacter',
        payload: { characterId: 'hero', destination: { col: 1.5, row: 0 } },
      }).success,
    ).toBe(false);
  });

  it('does not let a client name the issuing player', () => {
    const parsed = CommandSchema.safeParse({
      id: 'x',
      type: 'SelectGameMaster',
      payload: { gameMasterId: 'magnus' },
      issuer: 'someone-else',
    });
    expect(parsed.success && 'issuer' in parsed.data).toBe(false);
  });

  it('rejects server messages with unexpected shapes', () => {
    expect(
      decodeServerMessage(JSON.stringify({ type: 'update', events: [], view: {} })).success,
    ).toBe(false);
  });
});
