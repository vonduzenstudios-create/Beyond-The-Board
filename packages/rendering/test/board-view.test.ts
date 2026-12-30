import { fitStandingPoint } from '../src/world/walk-fixtures';
import type { Figure } from '@btb/content';
import type { CreatureView } from '@btb/protocol';
import { describe, expect, it } from 'vitest';
import { BoardView } from '../src/board/board-view';
import type { MiniatureView } from '../src/board/miniature-view';
import { createSharedMaterials } from '../src/materials';

/**
 * Miniatures follow the projected identity of a creature (ADR 0024, R5): a disguised creature has
 * no template in the view and is drawn with a plain figure; when it is seen through, or an older
 * snapshot disguises it again, the miniature is replaced in place. Identical updates rebuild
 * nothing.
 */
const figure = (primary: string): Figure => ({
  build: 'average',
  heightMeters: 1.6,
  outfit: 'robe',
  ears: 'round',
  palette: { primary, secondary: '#222222', accent: '#333333', skin: '#444444' },
  accessories: [],
  effects: [],
});
const PLAIN = figure('#6b6b6b');
const SENTINEL = figure('#aa0000');

const disguised: CreatureView = {
  entityId: 'figure',
  name: 'Weathered statue',
  faction: 'neutral',
  size: 'medium',
  position: { x: 120 * 3 + 60, y: 0, z: 120 * 2 + 60 },
  controlledBy: null,
  description: 'A weathered statue.',
  effects: [],
};
const revealed: CreatureView = {
  ...disguised,
  templateId: 'stone-watcher',
  name: 'Stone Watcher',
  faction: 'hostile',
  speedFeet: 30,
  attitude: 'hostile',
};

it('hides tabletop markers even on fresh pointer events while walking', () => {
  const { view, figureFor } = board();
  view.syncCreatures([disguised], figureFor);
  const markers = view as unknown as Record<
    'selection' | 'hover' | 'pathMarkers',
    { visible: boolean }
  >;
  view.setSelected('figure');
  view.setHover({ col: 1, row: 1 }, true);
  expect(markers.selection.visible && markers.hover.visible).toBe(true);
  view.setCreatureHidden('figure');
  view.setHover({ col: 2, row: 2 }, true);
  view.setSelected('figure');
  expect([markers.selection.visible, markers.hover.visible, markers.pathMarkers.visible]).toEqual([
    false,
    false,
    false,
  ]);
  view.setCreatureHidden(null);
  expect(markers.selection.visible && markers.pathMarkers.visible).toBe(true);
});
function board() {
  const view = new BoardView(createSharedMaterials());
  const asked: (string | undefined)[] = [];
  const figureFor = (creature: CreatureView) => {
    asked.push(creature.templateId);
    return creature.templateId === undefined ? PLAIN : SENTINEL;
  };
  const mini = () => (view as unknown as { minis: Map<string, MiniatureView> }).minis.get('figure');
  return { view, asked, figureFor, mini };
}

it('keeps a miniature clear of furniture after a pack load, a walk and a restored save', () => {
  const { view, figureFor } = board();
  const actor = { ...disguised, position: { x: 900, y: 0, z: 900 } };
  const where = () => view.creatureFramePosition('figure')!.x;
  view.syncCreatures([actor], figureFor);
  const centre = where();
  view.setWalkFixtures([{ x: centre + 0.25, z: centre, halfX: 0.5, halfZ: 2, radius: 0 }]);
  const clear = where();
  expect(clear).toBeGreaterThan(1.524);
  expect(clear).toBeLessThan(centre - 0.55);
  view.snapCreature(actor);
  expect(where()).toBe(clear);
  const next = { ...actor, position: { ...actor.position, z: 1500 } };
  view.syncCreatures([next], figureFor);
  view.playMove('figure', [{ col: 1, row: 2 }], next);
  view.update(0.5);
  expect(where()).toBe(clear);
  view.setWalkFixtures([]);
  expect(where()).toBe(centre);
  view.dispose();
});

describe('board miniatures and disguises (ADR 0024 R5)', () => {
  it('replaces the plain miniature when the creature is seen through, keeping place and selection', () => {
    const { view, asked, figureFor, mini } = board();
    view.syncCreatures([disguised], figureFor);
    const first = mini()!;
    view.setSelected('figure');
    // Mid-move when the reveal arrives: the new miniature carries on from where the old one was.
    view.playMove('figure', [{ col: 4, row: 2 }], {
      ...disguised,
      position: { x: 600, y: 0, z: 300 },
    });
    view.update(0.05);
    const where = first.root.position.clone();

    view.syncCreatures([revealed], figureFor);
    const second = mini()!;
    expect(second).not.toBe(first);
    expect(second.identity).toBe('stone-watcher|hostile|medium');
    expect(first.root.parent).toBeNull(); // the old one is disposed and removed
    expect(second.root.position.equals(where)).toBe(true);
    expect(asked).toEqual([undefined, 'stone-watcher']);
    // Selection stays on the creature and follows the new miniature.
    view.update(1);
    expect(view.worldPointForCreature('figure')).toBeDefined();
    expect((view as unknown as { selection: { visible: boolean } }).selection.visible).toBe(true);
  });

  it('rebuilds nothing on identical updates', () => {
    const { view, asked, figureFor, mini } = board();
    view.syncCreatures([revealed], figureFor);
    const first = mini();
    for (let i = 0; i < 3; i += 1) {
      view.syncCreatures([{ ...revealed, effects: [] }], figureFor);
    }
    expect(mini()).toBe(first);
    expect(asked).toEqual(['stone-watcher']);
  });

  it('goes back to the plain miniature when a snapshot disguises it again', () => {
    const { view, asked, figureFor, mini } = board();
    view.syncCreatures([revealed], figureFor);
    const first = mini()!;
    view.syncCreatures([disguised], figureFor);
    expect(mini()).not.toBe(first);
    expect(mini()!.identity).toBe('|neutral|medium');
    expect(asked).toEqual(['stone-watcher', undefined]);
  });
});

it('travels straight to a fractional stop without overshooting to the square centre', () => {
  const { view, figureFor, mini } = board();
  const actor = { ...disguised, position: { x: 1160, y: 0, z: 900 } };
  view.syncCreatures([actor], figureFor);
  const next = { ...actor, position: { ...actor.position, x: 1210 } };
  view.syncCreatures([next], figureFor);
  view.playMove('figure', [{ col: 2, row: 1 }], next);
  view.update(0.04);
  expect(mini()!.moving).toBe(false);
  expect(view.creatureFramePosition('figure')!.x).toBeCloseTo(1210 * 0.00254, 6);
  view.dispose();
});

it('keeps an exact edge stop next to a fixture without sliding towards its side', () => {
  const stop = { x: 1.524, z: 1.9 };
  expect(
    fitStandingPoint({ ...stop }, [{ x: 2.4, z: 2.6, halfX: 0.1, halfZ: 0.1, radius: 0 }]),
  ).toEqual(stop);
});
