import { loadContent } from '@btb/content';
import { roomsRawContent } from '@btb/content/testing';
import {
  createGameSession,
  createInitialState,
  createWorld,
  playerIssuer,
  type GameSession,
} from '@btb/session';
import { createPlayModel, createUiState } from '@btb/ui';
import { describe, expect, it } from 'vitest';

/**
 * Climbing and going down or up, from the chat box to the session (review 2 of PR 101). The play
 * model routes such words as a move only when they say which known room the way leads to; the
 * session then checks the route. Anything else, climbing a wall, a way that is not there, goes to
 * the GM as an intent. Neutral fixture: four rooms in a row, hall, study (open oak door), gallery
 * (open arch) and cell (locked door); the hero stands in the hall.
 */
function table() {
  const result = loadContent(roomsRawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  const world = createWorld(result.bundle, 'test-rooms');
  const session: GameSession = createGameSession(
    world,
    createInitialState(world, {
      sessionId: 'climb',
      seed: 1,
      players: [{ playerId: 'p1', displayName: 'P', isHost: true, characterIds: ['hero-1'] }],
    }),
    [],
  );
  const gm = [...result.bundle.gameMasters.values()][0]!;
  session.submit(
    playerIssuer('p1'),
    { id: 'gm', type: 'SelectGameMaster', payload: { gameMasterId: gm.id } },
    0,
  );
  const ui = createUiState();
  ui.view.value = session.projectFor('p1');
  const sent: { type: string; outcome: string }[] = [];
  let n = 0;
  const model = createPlayModel({
    ui,
    hostNow: () => 0,
    submit: (command) => {
      n += 1;
      const result = session.submit(playerIssuer('p1'), { ...command, id: `c${n}` }, 0);
      sent.push({ type: command.type, outcome: result.outcome });
      ui.view.value = session.projectFor('p1');
    },
  });
  const say = (text: string) => {
    model.draft.value = text;
    model.declare();
    return sent.at(-1)!;
  };
  const room = () => ({ ...session.getState().creatures['hero-1']!.position });
  return { say, room, session };
}

describe('climbing from the chat box to the session', () => {
  for (const line of [
    'I climb up the wall beside the gallery.',
    'I climb up the wall beside the study.',
    'I climb up the wall into the study.',
    'I climb down the ladder into the vault.',
    'I climb down the ladder.',
    'I climb down into the study only if it is safe.',
    'I climb down into the study?',
    'I climb down into the study. I search the desk.',
    'I climb down into the study in an hour.',
    'I climb down into the study after the bell rings.',
    'I climb down into the study and open the chest.',
  ]) {
    it(`"${line}" goes to the GM as an attempt, and nobody moves`, () => {
      const t = table();
      const before = t.room();
      expect(t.say(line).type, line).toBe('DeclareIntent');
      expect(t.room()).toEqual(before);
    });
  }

  it('a way through a shut door is refused by the session, nobody moves', () => {
    const t = table();
    const state = t.session.getState();
    state.objects['oak-door'] = { ...state.objects['oak-door']!, state: 'closed' };
    const before = t.room();
    const sent = t.say('I climb through the oak door into the study.');
    expect(sent).toEqual({ type: 'EnterRegion', outcome: 'rejected' });
    expect(t.room()).toEqual(before);
  });

  it('a room the party does not know yet is not a destination: the GM rules', () => {
    const t = table();
    const before = t.room();
    expect(t.say('I climb through the cell door into the cell.').type).toBe('DeclareIntent');
    expect(t.room()).toEqual(before);
  });

  it('a named way into a known room is routine movement: the character goes there', () => {
    const t = table();
    const before = t.room();
    const sent = t.say('I go down the steps into the study.');
    expect(sent).toEqual({ type: 'EnterRegion', outcome: 'accepted' });
    expect(t.room()).not.toEqual(before);
    // The study is columns 4 to 6 (five feet, 120 units a foot, per cell).
    expect(t.room().x).toBeGreaterThanOrEqual(4 * 5 * 120);
  });
});
