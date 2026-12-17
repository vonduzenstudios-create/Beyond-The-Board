import type { PlayerView } from '@btb/protocol';
import { BoardView, createSharedMaterials, DoorView } from '@btb/rendering';
import { createGameSession, createInitialState, createWorld } from '@btb/session';
import { describe, expect, it } from 'vitest';
import { loadBundledContent } from '../src/app/content';
import fixture from '../src/dev/door-preview/door-preview.adventure.json';

/**
 * The door preview's neutral fixture (task #90) through the real projection and board: what the
 * player's view carries at each stage, and what the board draws from it. A concealed door is a
 * plain wall until found; a door that is seen never has a wall drawn through it.
 */
const content = loadBundledContent([
  { path: 'content/adventures/door-preview/adventure.json', data: fixture },
]);
const world = createWorld(content, 'door-preview');

function stage(change: (state: SessionState) => void = () => {}): {
  view: PlayerView;
  board: BoardView;
} {
  const state = createInitialState(world, {
    sessionId: 'door-preview',
    seed: 1,
    players: [{ playerId: 'p1', displayName: 'P1', isHost: true, characterIds: ['hero'] }],
  });
  change(state);
  const view = createGameSession(world, state).projectFor('p1');
  const board = new BoardView(createSharedMaterials());
  board.setMap(view.location.map);
  board.syncObjects(view.objects, false);
  return { view, board };
}

type SessionState = ReturnType<typeof createInitialState>;
const ids = (view: PlayerView) => view.objects.map((object) => object.id).sort();
const reveal = (state: SessionState, regions: string[], secrets: string[] = []) => {
  state.knowledge['party'] = {
    ...state.knowledge['party']!,
    revealedRegions: { 'door-rooms': regions },
    discoveredSecrets: secrets,
  };
};
const setDoor = (state: SessionState, id: string, value: 'open' | 'closed' | 'locked') => {
  state.objects[id] = { ...state.objects[id]!, state: value };
};

describe('door preview fixture', () => {
  it('is only on the preview page: the game bundle does not carry it', () => {
    expect(loadBundledContent().adventures.has('door-preview')).toBe(false);
    expect(content.adventures.has('door-preview')).toBe(true);
  });

  it('starts with one clear door; the hidden panel is a plain wall', () => {
    const { view, board } = stage();
    expect(ids(view)).toEqual(['oak-door']);
    expect(view.location.map.rows.join('')).not.toMatch(/[BCDEFH]/);
    expect(board.drawnWalls).toContain('2,3:s');
    expect(board.drawnWalls).not.toContain('5,6:e');
    expect(board.objectView('oak-door')).toBeInstanceOf(DoorView);
    expect(JSON.stringify(view)).not.toMatch(/closet|hall-panel|Hidden panel/);
  });

  it('beyond the oak door: two matching doors, a door behind the rubble, no wall through any', () => {
    const { view, board } = stage((state) => {
      setDoor(state, 'oak-door', 'open');
      reveal(state, ['hall', 'antechamber', 'rubble-gallery']);
    });
    expect(ids(view)).toEqual([
      'brazier',
      'far-door',
      'oak-door',
      'rubble',
      'store-door-east',
      'store-door-west',
    ]);
    const west = view.objects.find((object) => object.id === 'store-door-west')!;
    const east = view.objects.find((object) => object.id === 'store-door-east')!;
    // Look-alikes: the same name and description; only the board position tells them apart.
    expect(west.name).toBe(east.name);
    expect(west.description).toBe(east.description);
    for (const edge of ['5,6:e', '7,3:s', '12,3:s', '14,10:e']) {
      expect(board.drawnWalls).not.toContain(edge);
    }
    // The fallen rubble: a wall across the gallery between the archway and the far door.
    for (const edge of ['11,9:e', '11,10:e', '11,11:e']) expect(board.drawnWalls).toContain(edge);
    expect(board.drawnWalls).toContain('2,3:s');
    // Unexplored rooms stay unknown: nothing of the stores or the far cell is in the view.
    expect(view.location.map.rows.join('')).not.toMatch(/[CDFH]/);
    // A locked door looks shut, like a closed one.
    expect((board.objectView('store-door-east') as DoorView).panelAngle).toBe(0);
    expect((board.objectView('store-door-west') as DoorView).panelAngle).toBe(0);
  });

  it('shows the hidden panel as a door once found', () => {
    const { view, board } = stage((state) => reveal(state, ['hall'], ['hall-panel']));
    expect(ids(view)).toEqual(['closet-panel', 'oak-door']);
    expect(board.drawnWalls).not.toContain('2,3:s');
    expect(board.objectView('closet-panel')).toBeInstanceOf(DoorView);
  });
});
