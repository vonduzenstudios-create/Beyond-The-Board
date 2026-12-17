import { decodeServerMessage, encodeMessage, type ServerMessage } from '@btb/protocol';
import {
  createGameSession,
  createInitialState,
  createSessionHost,
  createWorld,
} from '@btb/session';
import { describe, expect, it } from 'vitest';
import { watchIntroductions } from '../src';
import { realContent } from './content';

/**
 * The GM's greeting and portal introduction (slice #95): sent once to each player when a GM is
 * chosen at a table that has not begun, outside the event log.
 */
function table() {
  const content = realContent();
  const adventureId = [...content.adventures.keys()][0]!;
  const world = createWorld(content, adventureId);
  const state = createInitialState(world, {
    sessionId: 'intro-test',
    seed: 3,
    players: [{ playerId: 'p1', displayName: 'Tester', isHost: true, characterIds: [] }],
  });
  const heroId = Object.values(state.creatures).find((c) => c.faction === 'party')?.entityId;
  const session = createGameSession(world, {
    ...state,
    players: {
      p1: { ...state.players['p1']!, characterIds: heroId ? [heroId] : [] },
    },
  });
  const host = createSessionHost(session, {
    onInternalError: (error) => {
      throw error;
    },
  });
  const inbox: ServerMessage[] = [];
  const connection = host.connect('p1', (raw) => {
    const decoded = decodeServerMessage(raw);
    if (!decoded.success) throw new Error(raw);
    inbox.push(decoded.data);
  });
  const stop = watchIntroductions(host);
  const choose = async (gameMasterId: string): Promise<void> => {
    connection.receive(
      encodeMessage({
        type: 'command',
        command: {
          id: `pick-${gameMasterId}`,
          type: 'SelectGameMaster',
          payload: { gameMasterId },
        },
      }),
    );
    await Promise.resolve();
    await Promise.resolve();
  };
  const introductions = () =>
    inbox.filter(
      (m): m is Extract<ServerMessage, { type: 'gm-speech' }> =>
        m.type === 'gm-speech' && m.kind === 'introduction',
    );
  return { world, inbox, choose, introductions, stop };
}

describe('GM introductions', () => {
  it('greets and introduces the adventure when a GM is chosen, after the update', async () => {
    const { world, inbox, choose, introductions } = table();
    await choose('magnus');
    const [intro] = introductions();
    expect(intro?.gameMasterId).toBe('magnus');
    expect(intro?.text).toContain(world.adventure.title);
    const update = inbox.findIndex((m) => m.type === 'update');
    expect(update).toBeGreaterThanOrEqual(0);
    expect(inbox.indexOf(intro!)).toBeGreaterThan(update);
  });

  it('never includes GM-only adventure text', async () => {
    const { world, choose, introductions } = table();
    await choose('aldric');
    const text = introductions()[0]!.text;
    const { gmBriefing, primer } = world.adventure;
    for (const secret of [gmBriefing, primer?.premise, ...(primer?.rules ?? []), primer?.offMap]) {
      if (secret) expect(text).not.toContain(secret);
    }
  });

  it('only speaks the last of two choices committed before delivery', async () => {
    const { choose, introductions } = table();
    await Promise.all([choose('magnus'), choose('morvane')]);
    expect(introductions().map((i) => i.gameMasterId)).toEqual(['morvane']);
  });

  it('introduces again for a new GM while nothing has been told, and stops when asked', async () => {
    const { choose, introductions, stop } = table();
    await choose('magnus');
    await choose('morvane');
    expect(introductions().map((i) => i.gameMasterId)).toEqual(['magnus', 'morvane']);
    stop();
    await choose('grimble');
    expect(introductions()).toHaveLength(2);
  });
});
