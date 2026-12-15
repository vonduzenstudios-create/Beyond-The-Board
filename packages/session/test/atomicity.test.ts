import { encodeMessage, type GameEvent } from '@btb/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSessionHost, playerIssuer } from '../src';
import type * as Reducers from '../src/reducers';
import { fixtureSession, move } from './helpers';

/** Lets a test make the reducer fail on one event type, to simulate a bug mid-batch. */
const fault = vi.hoisted(() => ({ onType: undefined as string | undefined }));

vi.mock('../src/reducers', async (importOriginal) => {
  const actual = await importOriginal<typeof Reducers>();
  return {
    ...actual,
    applyEvent: (state: Parameters<typeof actual.applyEvent>[0], event: GameEvent) => {
      if (event.type === fault.onType) throw new Error(`injected failure on ${event.type}`);
      return actual.applyEvent(state, event);
    },
  };
});

afterEach(() => {
  fault.onType = undefined;
});

const host = playerIssuer('host');

describe('atomic command application (F10)', () => {
  it('commits nothing when a later event in the batch fails', () => {
    const session = fixtureSession();
    const state = session.getState();
    const ledger = session.getCommandLedger();
    // This move commits CreatureMoved then RegionsRevealed; fail on the second.
    const command = move('hero-1', 5, 2);
    fault.onType = 'RegionsRevealed';

    expect(() => session.submit(host, command, 0)).toThrow(/injected failure/);
    expect(session.getState()).toBe(state);
    expect(session.getEventLog()).toHaveLength(0);
    expect(session.getCommandLedger()).toBe(ledger);

    // The failed command was not recorded, so a retry once the fault is gone runs normally.
    fault.onType = undefined;
    const retry = session.submit(host, command, 0);
    expect(retry.outcome).toBe('accepted');
    expect(retry.outcome === 'accepted' && retry.events.map((e) => e.event.seq)).toEqual([1, 2]);
  });

  it('answers internal-error through the host and keeps serving', () => {
    const session = fixtureSession();
    const errors: unknown[] = [];
    const sessionHost = createSessionHost(session, { onInternalError: (e) => errors.push(e) });
    const inbox: string[] = [];
    const connection = sessionHost.connect('host', (raw) => inbox.push(raw));

    fault.onType = 'RegionsRevealed';
    expect(() =>
      connection.receive(encodeMessage({ type: 'command', command: move('hero-1', 5, 2) })),
    ).not.toThrow();
    expect(errors).toHaveLength(1);
    expect(JSON.parse(inbox.at(-1) ?? '')).toMatchObject({
      type: 'command-result',
      outcome: 'rejected',
      rejection: { code: 'internal-error' },
    });
    expect(session.getState().lastSeq).toBe(0);

    fault.onType = undefined;
    connection.receive(encodeMessage({ type: 'command', command: move('hero-1', 3, 3) }));
    expect(JSON.parse(inbox.at(-2) ?? '')).toMatchObject({ outcome: 'accepted' });
    expect(session.getState().lastSeq).toBe(1);
  });
});
