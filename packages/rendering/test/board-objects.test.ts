import type { Figure } from '@btb/content';
import type { CreatureView, ObjectView } from '@btb/protocol';
import type { MapView } from '@btb/spatial';
import {
  BufferGeometry,
  Frustum,
  InstancedMesh,
  LineSegments,
  Matrix4,
  MeshBasicMaterial,
  OrthographicCamera,
  Raycaster,
  Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import { BoardView } from '../src/board/board-view';
import { cellCenterMeters } from '../src/coords';
import { doorEdgeOf, DoorView, panelAngle } from '../src/board/object-view';
import { createSharedMaterials } from '../src/materials';

/**
 * Doors and features on the tabletop (task #90): drawn only from the player's view, a doorway
 * never has a wall drawn through it, a concealed door stays a plain wall, a door swings only once
 * the session has changed it and whoever walked up has arrived, and pointing at one picks it.
 */

// Two rooms side by side, A (cols 0-2) and B (cols 3-5), three rows, plus C below B (row 3).
// The walls are what a projection sends: the outline, the A|B wall (the door at 2,1:e is shut,
// so its edge is a wall) and the B|C wall with a hidden door at 4,2:s.
function mapView(): MapView {
  const rows = ['AAABBB', 'AAABBB', 'AAABBB', '###CCC'];
  const walls = new Set<string>();
  const floor = (col: number, row: number) => (rows[row]?.[col] ?? '#') !== '#';
  const region = (col: number, row: number) => rows[row]?.[col] ?? '#';
  for (let row = -1; row < rows.length; row += 1) {
    for (let col = -1; col < 6; col += 1) {
      for (const [dc, dr, side] of [
        [1, 0, 'e'],
        [0, 1, 's'],
      ] as const) {
        const a = floor(col, row);
        const b = floor(col + dc, row + dr);
        if (!a && !b) continue;
        if (!a || !b || region(col, row) !== region(col + dc, row + dr)) {
          walls.add(`${col},${row}:${side}`);
        }
      }
    }
  }
  return {
    width: 6,
    height: 4,
    rows,
    regions: [
      { key: 'A', id: 'a', name: 'A' },
      { key: 'B', id: 'b', name: 'B' },
      { key: 'C', id: 'c', name: 'C' },
    ],
    walls: [...walls].sort(),
  };
}

const door = (overrides: Partial<ObjectView> = {}): ObjectView => ({
  id: 'oak-door',
  name: 'Oak door',
  description: 'A door.',
  state: 'closed',
  cells: [
    { col: 2, row: 1 },
    { col: 3, row: 1 },
  ],
  kind: 'door',
  ...overrides,
});
const brazier: ObjectView = {
  id: 'brazier',
  name: 'Brazier',
  description: 'A brazier.',
  state: 'closed',
  cells: [{ col: 4, row: 1 }],
  kind: 'feature',
};

const FIGURE: Figure = {
  build: 'average',
  heightMeters: 1.6,
  outfit: 'robe',
  ears: 'round',
  palette: { primary: '#335577', secondary: '#222222', accent: '#333333', skin: '#444444' },
  accessories: [],
  effects: [],
};
const hero: CreatureView = {
  entityId: 'hero',
  name: 'Hero',
  faction: 'party',
  size: 'medium',
  position: { x: 60, y: 0, z: 600 + 60 },
  controlledBy: 'p1',
  effects: [],
};

function board(objects: readonly ObjectView[] = [door()]) {
  const view = new BoardView(createSharedMaterials());
  view.setMap(mapView());
  view.syncObjects(objects, false);
  return view;
}

/** A ray straight down onto a world point, from above the table. */
function rayDownAt(point: Vector3): Raycaster {
  const raycaster = new Raycaster();
  raycaster.set(new Vector3(point.x, point.y + 2, point.z), new Vector3(0, -1, 0));
  return raycaster;
}

describe('door edges', () => {
  it('names the same doorway whichever side the cells are listed from', () => {
    expect(doorEdgeOf(door())).toBe('2,1:e');
    expect(doorEdgeOf(door({ cells: [door().cells[1]!, door().cells[0]!] }))).toBe('2,1:e');
    expect(
      doorEdgeOf(
        door({
          cells: [
            { col: 4, row: 3 },
            { col: 4, row: 2 },
          ],
        }),
      ),
    ).toBe('4,2:s');
  });

  it('is undefined for features, carried objects and cells that are not neighbours', () => {
    expect(doorEdgeOf(brazier)).toBeUndefined();
    expect(doorEdgeOf(door({ carriedBy: 'hero', cells: [{ col: 1, row: 1 }] }))).toBeUndefined();
    expect(
      doorEdgeOf(
        door({
          cells: [
            { col: 0, row: 0 },
            { col: 2, row: 0 },
          ],
        }),
      ),
    ).toBeUndefined();
  });
});

describe('projected movement and spell markers (#685)', () => {
  it('lets a narrow camera see the next path after empty and offscreen routes', () => {
    const view = board([]);
    const markers = view.root.getObjectByName('movement-path');
    if (!(markers instanceof InstancedMesh)) throw new Error('Missing movement path');
    const near = { col: 0, row: 1 },
      far = { col: 5, row: 1 };
    view.root.updateMatrixWorld(true);
    const target = view.worldPointForCell(near);
    const width = target.distanceTo(view.worldPointForCell(far)) / 5;
    const camera = new OrthographicCamera(-width, width, width, -width, 0.01, 4);
    camera.position.set(target.x, target.y + 2, target.z);
    camera.up.set(0, 0, -1);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const frustum = new Frustum().setFromProjectionMatrix(
      camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse),
    );
    const visible = () => frustum.intersectsObject(markers);
    markers.computeBoundingSphere();
    view.setPathPreview([near], true);
    expect(visible()).toBe(true);
    view.setPathPreview([far], true);
    expect(visible()).toBe(false);
    view.setPathPreview([near], true);
    expect(visible()).toBe(true);
    view.setPathPreview([far, near], true);
    expect(visible()).toBe(true);
    view.setPathPreview([far], true);
    expect(visible()).toBe(false);
    view.setPathPreview(null, true);
    expect(markers.count).toBe(0);
    expect(markers.boundingSphere).toBeNull();
    view.dispose();
  });

  it.each(['movement-path', 'spell-area'])(
    'refreshes %s bounds and colors without rewriting unchanged transforms',
    (name) => {
      const view = board([]);
      const markers = view.root.getObjectByName(name);
      if (!(markers instanceof InstancedMesh)) throw new Error('Missing markers');
      const material: unknown = markers.material;
      if (!(material instanceof MeshBasicMaterial)) throw new Error('Missing marker material');
      const path = name === 'movement-path';
      const draw = (cells: { col: number; row: number }[], flag: boolean) =>
        path ? view.setPathPreview(cells, flag) : view.setSpellArea(cells, flag);
      const cell = { col: 1, row: 1 };
      const start = markers.instanceMatrix.version;
      draw([cell], true);
      markers.computeBoundingSphere();
      const bounds = markers.boundingSphere;
      const color = material.color.getHex();
      expect(markers.instanceMatrix.version).toBe(start + 1);
      for (let i = 0; i < 20; i++) draw([{ ...cell }], false);
      expect(material.color.getHex()).not.toBe(color);
      expect(markers.boundingSphere).toBe(bounds);
      expect(markers.instanceMatrix.version).toBe(start + 1);
      cell.col = 4;
      draw([cell], false);
      expect(markers.boundingSphere).toBeNull();
      expect(markers.instanceMatrix.version).toBe(start + 2);
      markers.computeBoundingSphere();
      expect(markers.boundingSphere?.center.x).toBeCloseTo(cellCenterMeters(cell).x);
      if (!path) {
        draw([{ col: 0, row: 3 }, cell], false);
        expect(markers.count).toBe(1);
        expect(markers.instanceMatrix.version).toBe(start + 2);
      }
      draw(
        Array.from({ length: 300 }, () => cell),
        true,
      );
      expect(markers.count).toBe(path ? 256 : 49);
      markers.computeBoundingSphere();
      view.setMap(mapView());
      expect(markers.count).toBe(0);
      expect(markers.boundingSphere).toBeNull();
      view.dispose();
    },
  );
});

describe('doors on the board', () => {
  it('leaves the wall out of a visible doorway, shut or open, and keeps every other wall', () => {
    const all = mapView().walls;
    const view = board();
    expect(view.drawnWalls).not.toContain('2,1:e');
    expect(view.drawnWalls).toHaveLength(all.length - 1);
    // Opened: the projection drops the edge from walls; still no wall, the door stays drawn.
    view.setMap({ ...mapView(), walls: all.filter((key) => key !== '2,1:e') });
    view.syncObjects([door({ state: 'open' })], false);
    expect(view.drawnWalls).toHaveLength(all.length - 1);
    expect(view.objectView('oak-door')).toBeInstanceOf(DoorView);
  });

  it('draws every projected square of a full Fireball or Lightning Bolt (#453)', () => {
    const view = board([]);
    view.setMap({
      width: 20,
      height: 9,
      rows: Array.from({ length: 9 }, () => 'A'.repeat(20)),
      walls: [],
      regions: [{ key: 'A', id: 'a', name: 'A' }],
    });
    const tiles = view.root.getObjectByName('spell-area');
    if (!(tiles instanceof InstancedMesh)) throw new Error('No spell area');
    const material: unknown = tiles.material;
    if (!(material instanceof MeshBasicMaterial)) throw new Error('No spell material');
    const blast = [];
    for (let row = 0; row < 9; row++) {
      for (let col = 0; col < 9; col++) {
        if ((row - 4) ** 2 + (col - 4) ** 2 <= 16) blast.push({ col, row });
      }
    }
    const line = Array.from({ length: 20 }, (_, col) => ({ col, row: 4 }));
    for (const cells of [blast, line, line.slice(0, 1)]) {
      view.setSpellArea(cells, cells === blast);
      expect(tiles.count).toBe(cells.length);
      expect(material.color.getHex()).toBe(cells === blast ? 0xff684d : 0x49c6fc);
      const matrix = new Matrix4();
      for (const [i, cell] of cells.entries()) {
        tiles.getMatrixAt(i, matrix);
        const pos = new Vector3().setFromMatrixPosition(matrix);
        const expected = cellCenterMeters(cell);
        expect(pos.x).toBeCloseTo(expected.x);
        expect(pos.z).toBeCloseTo(expected.z);
      }
    }
    view.setSpellArea([], false);
    expect(tiles.count).toBe(0);
    view.dispose();
  });

  it('keeps the blast preview separate from movement and clears it on map changes', () => {
    const v = board();
    const overlay = () => v.root.getObjectByName('spell-area');
    v.setSpellArea(
      [
        { col: 1, row: 1 },
        { col: 2, row: 1 },
        { col: 1, row: 3 },
      ],
      true,
    );
    expect(overlay()).toMatchObject({ count: 2 });
    v.setPathPreview(null, true);
    v.setGridVisible(false);
    expect(overlay()).toMatchObject({ count: 2, visible: true });
    v.setMap(mapView());
    expect(overlay()).toMatchObject({ count: 0 });
    v.setSpellArea([{ col: 1, row: 1 }], false);
    expect(overlay()).toMatchObject({ count: 1 });
    v.setSpellArea([], false);
    expect(overlay()).toMatchObject({ count: 0 });
    v.dispose();
  });

  it('uses two shield outlines for Three-Quarters Cover and one for Half Cover (#479)', () => {
    const view = board();
    view.setGridVisible(true);
    view.setMap({
      ...mapView(),
      halfCover: [
        [0, 0],
        [1, 1],
      ],
      threeQuartersCover: [
        [1, 1],
        [2, 1],
      ],
    });
    const lines = view.root.getObjectByName('half-cover-ground');
    if (!(lines instanceof LineSegments) || !(lines.geometry instanceof BufferGeometry))
      throw Error('Expected cover marks');
    // Each outline has six segments. The overlapping cell gets two, not three.
    expect(lines.geometry.getAttribute('position')).toMatchObject({ count: 12 * 5 });
    view.setGridVisible(false);
    expect(lines.visible).toBe(false);
    view.setMap({ ...mapView(), threeQuartersCover: [[1, 0]] });
    const remaining = view.root.getObjectByName('half-cover-ground');
    if (!(remaining instanceof LineSegments) || !(remaining.geometry instanceof BufferGeometry))
      throw Error('Expected strong cover alone');
    expect(remaining.geometry.getAttribute('position')).toMatchObject({ count: 24 });
    view.dispose();
  });

  it('displays Half Cover shields separately from difficult ground and clears them with the map (#470)', () => {
    const view = board();
    view.setTerrainVisible(false);
    view.setGridVisible(true);
    view.setMap({
      ...mapView(),
      halfCover: [
        [1, 1],
        [2, 1],
      ],
      difficultTerrain: [[1, 1]],
    });
    const cover = () => view.root.getObjectByName('half-cover-ground');
    expect(cover()?.visible).toBe(true);
    expect(view.root.getObjectByName('difficult-terrain')?.visible).toBe(true);
    view.setGridVisible(false);
    expect(cover()?.visible).toBe(false);
    view.setMap(mapView());
    expect(cover()).toBeUndefined();
    view.dispose();
  });

  it('marks difficult squares with the grid even when a pack replaces the floor', () => {
    const view = board();
    view.setTerrainVisible(false);
    view.setGridVisible(true);
    view.setMap({
      ...mapView(),
      difficultTerrain: [
        [1, 1],
        [2, 1],
      ],
    });
    const marker = () => view.root.getObjectByName('difficult-terrain');
    expect(marker()?.visible).toBe(true);
    view.setGridVisible(false);
    expect(marker()?.visible).toBe(false);
    view.setMap(mapView());
    expect(marker()).toBeUndefined();
    view.dispose();
  });

  it('keeps the grid shown when a found door or a revealed room rebuilds the walls', () => {
    const view = board();
    view.setGridVisible(true);
    view.syncObjects(
      [
        door(),
        door({
          id: 'hidden',
          cells: [
            { col: 4, row: 2 },
            { col: 4, row: 3 },
          ],
        }),
      ],
      false,
    );
    expect(view.gridShown).toBe(true);
    view.setMap(mapView());
    expect(view.gridShown).toBe(true);
    view.setGridVisible(false);
    view.setMap(mapView());
    expect(view.gridShown).toBe(false);
  });

  it('draws a concealed door as plain wall until the view carries it', () => {
    const view = board();
    // The hidden door is not in the view's objects: its edge is an ordinary wall.
    expect(view.drawnWalls).toContain('4,2:s');
    expect(view.objectView('hidden')).toBeUndefined();
    const found = door({
      id: 'hidden',
      name: 'Hidden panel',
      cells: [
        { col: 4, row: 2 },
        { col: 4, row: 3 },
      ],
    });
    view.syncObjects([door(), found], false);
    expect(view.drawnWalls).not.toContain('4,2:s');
    expect(view.objectView('hidden')).toBeInstanceOf(DoorView);
    // An older snapshot without it (reconnect to a save from before the discovery) hides it again.
    view.syncObjects([door()], false);
    expect(view.objectView('hidden')).toBeUndefined();
    expect(view.drawnWalls).toContain('4,2:s');
  });

  it('shows closed and locked alike, opens a quarter turn, and lays a broken door on the floor', () => {
    const view = board([door({ state: 'locked' })]);
    const shown = view.objectView('oak-door') as DoorView;
    expect(shown.panelAngle).toBe(0);
    expect(shown.panelVisible).toBe(true);
    view.syncObjects([door({ state: 'closed' })], false);
    expect(shown.panelAngle).toBe(0);
    view.syncObjects([door({ state: 'open' })], false);
    expect(Math.abs(shown.panelAngle)).toBeCloseTo(Math.PI / 2);
    view.syncObjects([door({ state: 'broken' })], false);
    expect(shown.panelVisible).toBe(false);
    // The same door object throughout: a state change rebuilds nothing.
    expect(view.objectView('oak-door')).toBe(shown);
  });

  it('opens away from the figure beside it, from either side', () => {
    // Only room A is revealed: the highlight lies in A, and a door opened from A swings into B.
    const known: MapView = { ...mapView(), rows: ['AAA###', 'AAA###', 'AAA###', '######'] };
    const view = new BoardView(createSharedMaterials());
    view.setMap(known);
    view.syncCreatures(
      [{ ...hero, position: { x: 2 * 600 + 300, y: 0, z: 600 + 300 } }],
      () => FIGURE,
    );
    view.syncObjects([door()], false);
    view.syncObjects([door({ state: 'open' })], false);
    const shown = view.objectView('oak-door') as DoorView;
    expect(shown.swing).toBe(1);
    expect(shown.panelAngle).toBeCloseTo(panelAngle('open', 1));
    // Shut again, then opened by someone standing in B: it swings into A.
    view.syncObjects([door()], false);
    view.syncCreatures(
      [{ ...hero, position: { x: 3 * 600 + 300, y: 0, z: 600 + 300 } }],
      () => FIGURE,
    );
    view.syncObjects([door({ state: 'open' })], false);
    expect(shown.swing).toBe(-1);
    expect(shown.panelAngle).toBeCloseTo(panelAngle('open', -1));
  });

  it('places a door that a snapshot shows already open away from the figure beside it', () => {
    // Both rooms known, the figure in B (the higher cell): reload shows the door swung into A,
    // the same as the live opening from B.
    const view = new BoardView(createSharedMaterials());
    view.setMap(mapView());
    view.syncCreatures(
      [{ ...hero, position: { x: 3 * 600 + 300, y: 0, z: 600 + 300 } }],
      () => FIGURE,
    );
    view.syncObjects([door({ state: 'open' })], false);
    const shown = view.objectView('oak-door') as DoorView;
    expect(shown.swing).toBe(-1);
    expect(shown.panelAngle).toBeCloseTo(panelAngle('open', -1));
  });

  it('shows the same swing after a reconnect as the live opening did', () => {
    // Both rooms visible, the figure on the higher-cell side (B).
    const inB = { ...hero, position: { x: 3 * 600 + 300, y: 0, z: 600 + 300 } };
    const live = new BoardView(createSharedMaterials());
    live.setMap(mapView());
    live.syncCreatures([inB], () => FIGURE);
    live.syncObjects([door()], false);
    live.syncObjects([door({ state: 'open' })], true);
    for (let i = 0; i < 30; i += 1) live.update(0.05);
    const reconnected = new BoardView(createSharedMaterials());
    reconnected.setMap(mapView());
    reconnected.syncCreatures([inB], () => FIGURE);
    reconnected.syncObjects([door({ state: 'open' })], false);
    const a = live.objectView('oak-door') as DoorView;
    const b = reconnected.objectView('oak-door') as DoorView;
    expect(a.swing).toBe(-1);
    expect(b.swing).toBe(a.swing);
    expect(b.panelAngle).toBeCloseTo(a.panelAngle);
  });

  it('swings away from the side the player knows when nobody is beside it', () => {
    const known: MapView = { ...mapView(), rows: ['AAA###', 'AAA###', 'AAA###', '######'] };
    const view = new BoardView(createSharedMaterials());
    view.setMap(known);
    view.syncObjects([door({ state: 'open' })], false);
    expect((view.objectView('oak-door') as DoorView).swing).toBe(1);
  });

  it('swings only after the miniature walking up to it has arrived', () => {
    const view = board();
    view.syncCreatures([hero], () => FIGURE);
    const arrived = { ...hero, position: { x: 2 * 600 + 300, y: 0, z: 600 + 300 } };
    view.playMove(
      'hero',
      [
        { col: 1, row: 1 },
        { col: 2, row: 1 },
      ],
      arrived,
    );
    view.syncObjects([door({ state: 'open' })], true);
    const shown = view.objectView('oak-door') as DoorView;
    view.update(0.1);
    expect(shown.panelAngle).toBe(0); // still walking
    for (let i = 0; i < 40; i += 1) view.update(0.05);
    expect(Math.abs(shown.panelAngle)).toBeCloseTo(Math.PI / 2);
    expect(shown.moving).toBe(false);
  });

  it('sets a door straight to its state from a snapshot (reconnect), with no swing', () => {
    const view = board();
    view.syncObjects([door({ state: 'open' })], false);
    expect(Math.abs((view.objectView('oak-door') as DoorView).panelAngle)).toBeCloseTo(Math.PI / 2);
  });

  it('picks a door or a feature along the ray, also with the board rotated and zoomed', () => {
    const view = board([door(), brazier]);
    for (const transform of [
      { yaw: 0, zoom: 1, offsetX: 0, offsetZ: 0 },
      { yaw: Math.PI / 2, zoom: 2, offsetX: 0.2, offsetZ: -0.1 },
      { yaw: 4, zoom: 0.5, offsetX: -0.3, offsetZ: 0.2 },
    ]) {
      view.setTransform(transform);
      view.root.updateMatrixWorld(true);
      const doorPoint = view.worldPointForObject('oak-door')!;
      expect(view.pick(rayDownAt(doorPoint))).toMatchObject({
        kind: 'object',
        objectId: 'oak-door',
      });
      const brazierPoint = view.worldPointForObject('brazier')!;
      expect(view.pick(rayDownAt(brazierPoint))).toMatchObject({
        kind: 'object',
        objectId: 'brazier',
      });
      const floor = view.worldPointForCell({ col: 0, row: 0 });
      expect(view.pick(rayDownAt(floor))).toEqual({ kind: 'cell', cell: { col: 0, row: 0 } });
    }
  });

  it('picks an open door by its swung panel, away from the doorway', () => {
    const view = board();
    view.syncCreatures(
      [{ ...hero, position: { x: 2 * 600 + 300, y: 0, z: 600 + 300 } }],
      () => FIGURE,
    );
    view.syncObjects([door({ state: 'open' })], false);
    for (const transform of [
      { yaw: 0, zoom: 1, offsetX: 0, offsetZ: 0 },
      { yaw: 2.2, zoom: 1.6, offsetX: 0.1, offsetZ: 0.1 },
    ]) {
      view.setTransform(transform);
      view.root.updateMatrixWorld(true);
      const shown = view.objectView('oak-door') as DoorView;
      // Near the free edge of the panel: well outside the doorway's own volume.
      const tip = shown.panelPoint(0.9);
      const doorway = view.worldPointForObject('oak-door')!;
      expect(Math.hypot(tip.x - doorway.x, tip.z - doorway.z)).toBeGreaterThan(
        0.02 * transform.zoom,
      );
      expect(view.pick(rayDownAt(tip))).toMatchObject({ kind: 'object', objectId: 'oak-door' });
    }
  });

  it('marks a pointed-at object faintly and a chosen target strongly', () => {
    const view = board([door(), brazier]);
    view.setObjectHover('oak-door');
    expect(view.objectView('oak-door')!.highlighted).toBe('hover');
    view.setTargetedObjects(['oak-door', 'someone']);
    expect(view.objectView('oak-door')!.highlighted).toBe('target');
    expect(view.objectView('brazier')!.highlighted).toBe('none');
    view.setTargetedObjects([]);
    view.setObjectHover(null);
    expect(view.objectView('oak-door')!.highlighted).toBe('none');
  });

  it('draws no carried object and removes objects that leave the view', () => {
    const view = board([door(), brazier, { ...brazier, id: 'key', carriedBy: 'hero' }]);
    expect(view.objectView('key')).toBeUndefined();
    view.syncObjects([], false);
    expect(view.objectView('oak-door')).toBeUndefined();
    expect(view.objectView('brazier')).toBeUndefined();
    expect(view.drawnWalls).toContain('2,1:e');
  });

  it('frames the revealed floor: zoomed in and centred on it', () => {
    const view = new BoardView(createSharedMaterials());
    view.setMap({ ...mapView(), rows: ['AAA###', 'AAA###', 'AAA###', '######'] });
    const framed = view.framedTransform();
    expect(framed.zoom).toBeGreaterThan(1);
    view.setTransform(framed);
    view.root.updateMatrixWorld(true);
    // The middle of room A lands at the table's centre.
    const centre = view.worldPointForCell({ col: 1, row: 1 });
    expect(centre.x).toBeCloseTo(0, 5);
    expect(centre.z).toBeCloseTo(0, 5);
  });
});

describe('a door opened onto an unexplored room', () => {
  it('keeps swinging the same way when the room beyond is revealed by the same update', () => {
    const known: MapView = { ...mapView(), rows: ['AAA###', 'AAA###', 'AAA###', '######'] };
    const view = new BoardView(createSharedMaterials());
    view.setMap(known);
    view.syncObjects([door()], false);
    const shown = view.objectView('oak-door') as DoorView;
    // The session opens it and the room beyond comes into view in one update.
    view.setMap({ ...mapView(), walls: mapView().walls.filter((key) => key !== '2,1:e') });
    view.syncObjects([door({ state: 'open' })], true);
    expect(view.objectView('oak-door')).toBe(shown);
    expect(shown.panelAngle).toBe(0);
    for (let i = 0; i < 20; i += 1) view.update(0.05);
    // Away from the side it was opened from (A, the only side the player knew).
    expect(shown.panelAngle).toBeCloseTo(panelAngle('open', 1));
  });
});
