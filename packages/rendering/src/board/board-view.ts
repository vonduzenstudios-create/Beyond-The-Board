import { METERS_PER_CELL } from '@btb/core';
import type { Figure } from '@btb/content';
import { MAX_SPELL_AREA_CELLS, type CreatureView, type ObjectView } from '@btb/protocol';
import {
  edgeCells,
  gridMapFromView,
  isFloor,
  type EdgeKey,
  type GridCell,
  type GridMap,
  type MapView,
} from '@btb/spatial';
import {
  CircleGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  type MeshBasicMaterial,
  PlaneGeometry,
  Vector3,
  type Raycaster,
} from 'three';
import { cellCenterMeters, positionToMeters } from '../coords';
import { fitStandingPoint, type WalkFixture } from '../world/walk-fixtures';
import { mergeParts } from '../geometry/parts';
import { PRIMITIVES as P } from '../geometry/primitives';
import type { SharedMaterials } from '../materials';
import { TABLE } from '../scene/table';
import {
  clampBoardTransform,
  DEFAULT_BOARD_TRANSFORM,
  MAX_ZOOM,
  fitToTableScale,
  type BoardTransform,
} from './board-transform';
import { MapMesh } from './map-mesh';
import { miniatureIdentity, MiniatureView } from './miniature-view';
import { doorEdgeOf, DoorView, FeatureView, type ObjectHighlight } from './object-view';

export type BoardPick =
  | { readonly kind: 'creature'; readonly entityId: string; readonly cell: GridCell | undefined }
  | { readonly kind: 'object'; readonly objectId: string; readonly cell: GridCell | undefined }
  | { readonly kind: 'cell'; readonly cell: GridCell };

type ObjectMarker = DoorView | FeatureView;

const MAX_PATH_MARKERS = 256;
const VALID = new Color('#6fe38a');
const INVALID = new Color('#ff6b5b');

/**
 * The miniature world on the table: map, miniatures, grid and interaction overlays. It renders a
 * player view and plays back events; it never computes outcomes.
 */
export class BoardView {
  /** Carries the player's personal board transform; attach to the table's board anchor. */
  readonly root = new Group();
  /** Map frame in full-scale meters, centred on the board. */
  private readonly frame = new Group();
  private readonly map: MapMesh;
  private readonly minis = new Map<string, MiniatureView>();
  private fixtures: readonly WalkFixture[] = [];
  /** Where the view puts each creature (full-scale meters): the end of any move being walked. */
  private readonly creaturePositions = new Map<string, Vector3>();
  /** Visible doors and features, by object id, and what each was built from. */
  private readonly objects = new Map<string, { view: ObjectMarker; identity: string }>();
  private mapView: MapView | undefined;
  private gridMap: GridMap | undefined;
  private doorways = new Set<string>();
  private hoveredObject: string | null = null;
  private targetedObjects = new Set<string>();
  private readonly hover: Mesh;
  private readonly selection: Mesh;
  private readonly pathMarkers: InstancedMesh;
  private readonly pathMaterial: MeshBasicMaterial;
  private readonly spellArea: InstancedMesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly markerCenter = new Vector3();
  private readonly currentMarker = new Matrix4();
  private readonly nextMarker = new Matrix4();
  private readonly hoverMaterial;
  private transform: BoardTransform = DEFAULT_BOARD_TRANSFORM;
  private fitScale = 1 / 60;
  /** Set by a world pack: the area to fit and centre instead of the whole map (ADR 0034). */
  private fitArea:
    { centerX: number; centerZ: number; width: number; depth: number; surface: number } | undefined;
  private selected: string | null = null;
  /** The miniature not drawn because the player is walking as it (first person). */
  private hiddenCreature: string | null = null;
  private time = 0;

  constructor(private readonly materials: SharedMaterials) {
    this.root.name = 'board';
    this.root.add(this.frame);
    this.map = new MapMesh(materials);
    this.frame.add(this.map.root);

    this.hoverMaterial = materials.overlay.clone();
    this.hover = new Mesh(
      new PlaneGeometry(METERS_PER_CELL * 0.92, METERS_PER_CELL * 0.92),
      this.hoverMaterial,
    );
    this.hover.rotation.x = -Math.PI / 2;
    this.hover.visible = false;
    this.hover.renderOrder = 3;

    this.selection = new Mesh(
      mergeParts([
        {
          geometry: P.torus,
          color: '#ffe08a',
          rotation: [Math.PI / 2, 0, 0],
          scale: [1.5, 1.5, 0.8],
        },
      ]),
      materials.glow,
    );
    this.selection.visible = false;

    const marker = new CircleGeometry(0.22, 12);
    marker.rotateX(-Math.PI / 2);
    this.pathMaterial = materials.overlay.clone();
    this.pathMarkers = new InstancedMesh(marker, this.pathMaterial, MAX_PATH_MARKERS);
    this.pathMarkers.name = 'movement-path';
    this.pathMarkers.count = 0;
    this.pathMarkers.renderOrder = 3;
    const tile = new PlaneGeometry(METERS_PER_CELL * 0.92, METERS_PER_CELL * 0.92);
    tile.rotateX(-Math.PI / 2);
    this.spellArea = new InstancedMesh(tile, materials.overlay.clone(), MAX_SPELL_AREA_CELLS);
    this.spellArea.name = 'spell-area';
    this.spellArea.count = 0;
    this.spellArea.renderOrder = 3;
    this.spellArea.frustumCulled = false;
    this.frame.add(this.hover, this.selection, this.pathMarkers, this.spellArea);
  }

  setMap(view: MapView): void {
    this.setSpellArea([], false);
    this.setPathPreview(null, true);
    this.mapView = view;
    this.gridMap = gridMapFromView(view);
    this.map.setView(view, this.doorways);
    this.applyFit();
  }

  /** The map frame (full-scale meters, cell (0, 0) at the origin), for a world pack's scenes. */
  get mapFrame(): Group {
    return this.frame;
  }

  /** Hides the procedural floor and walls while a world pack draws the place. */
  setTerrainVisible(visible: boolean): void {
    this.map.setSolidVisible(visible);
  }

  /**
   * Fits and centres an area of the map frame (meters) on a playing surface `surface` meters
   * across, instead of the whole map on the rectangular table. `undefined` restores the default.
   */
  setFitArea(
    area:
      | { centerX: number; centerZ: number; width: number; depth: number; surface: number }
      | undefined,
  ): void {
    this.fitArea = area;
    this.applyFit();
  }

  private applyFit(): void {
    const area = this.fitArea;
    if (area) {
      this.frame.position.set(-area.centerX, 0, -area.centerZ);
      this.fitScale = fitToTableScale(area.width, area.depth, area.surface, area.surface, 0.95);
    } else if (this.mapView) {
      const view = this.mapView;
      this.frame.position.set(
        -((view.minCol ?? 0) + view.width / 2) * METERS_PER_CELL,
        0,
        (-view.height * METERS_PER_CELL) / 2,
      );
      this.fitScale = fitToTableScale(
        view.width * METERS_PER_CELL,
        view.height * METERS_PER_CELL,
        TABLE.length - TABLE.rim * 2,
        TABLE.width - TABLE.rim * 2,
      );
    }
    this.applyTransform();
  }

  get walkFixtures(): readonly WalkFixture[] {
    return this.fixtures;
  }

  setWalkFixtures(fixtures: readonly WalkFixture[]): void {
    this.fixtures = fixtures;
    for (const [id, mini] of this.minis) {
      const target = this.creaturePositions.get(id);
      if (!mini.moving && target) fitStandingPoint(mini.root.position.copy(target), fixtures);
    }
  }

  /** Adds, updates and removes miniatures to match the view. Moves are animated separately. */
  syncCreatures(
    creatures: readonly CreatureView[],
    /** Its look: from the view's miniature, or a plain figure for one the view does not identify. */
    figureFor: (creature: CreatureView) => Figure | undefined,
  ): void {
    const seen = new Set<string>();
    this.creaturePositions.clear();
    for (const creature of creatures) {
      seen.add(creature.entityId);
      this.creaturePositions.set(creature.entityId, positionToMeters(creature.position));
      const current = this.minis.get(creature.entityId);
      // Same creature, same look: nothing to rebuild. A changed template, faction or size (a
      // disguise seen through, or restored by an older snapshot) replaces the miniature in place.
      if (current?.identity === miniatureIdentity(creature)) {
        current.setDown(creature.down === true);
        continue;
      }
      const figure = figureFor(creature);
      if (!figure) continue;
      const mini = new MiniatureView(creature, figure, this.materials);
      fitStandingPoint(mini.root.position, this.fixtures);
      if (current) {
        mini.takeOver(current);
        current.dispose();
      }
      this.minis.set(creature.entityId, mini);
      mini.root.visible = creature.entityId !== this.hiddenCreature;
      this.frame.add(mini.root);
    }
    for (const [id, mini] of this.minis) {
      if (!seen.has(id)) {
        mini.dispose();
        this.minis.delete(id);
      }
    }
    if (this.selected && !this.minis.has(this.selected)) this.setSelected(null);
  }

  /**
   * Adds, updates and removes doors and features to match the view's objects: only what the player
   * can see is drawn (a door still concealed is not in the view, and the map shows a plain wall).
   * A changed state swings the door when `animate` is set, after any miniature still walking has
   * arrived; a snapshot (`animate` false) sets it at once. Carried objects are not drawn.
   */
  syncObjects(objects: readonly ObjectView[], animate: boolean): void {
    const seen = new Set<string>();
    const doorways = new Set<string>();
    for (const object of objects) {
      const edge = doorEdgeOf(object);
      const cell =
        object.kind === 'feature' && object.carriedBy === undefined ? object.cells[0] : undefined;
      if (!edge && !cell) continue;
      seen.add(object.id);
      if (edge) doorways.add(edge);
      // A door keeps the side it swings to once drawn: opening it reveals the far room, and the
      // panel must carry on swinging, not jump to a newly built door.
      const identity = edge ? `door|${edge}` : `feature|${cell?.col},${cell?.row}`;
      const current = this.objects.get(object.id);
      if (current?.identity === identity) {
        if (edge && current.view instanceof DoorView && object.state === 'open') {
          // Opening now: swing away from whoever is next to it, from either side.
          const side = current.view.currentState !== 'open' ? this.nearestSide(edge) : undefined;
          if (side !== undefined) current.view.swingAwayFrom(side);
        }
        current.view.setState(object.state, animate);
        continue;
      }
      current?.view.dispose();
      let view: ObjectMarker;
      if (edge) {
        const door = new DoorView(object, edge, this.knownSide(edge), this.materials);
        // Seen open already (a snapshot): it opened away from whoever is beside it, if anyone.
        const side = object.state === 'open' ? this.nearestSide(edge) : undefined;
        if (side !== undefined) door.swingAwayFrom(side, true);
        view = door;
      } else {
        view = new FeatureView(object, cell!, this.materials);
      }
      this.objects.set(object.id, { view, identity });
      this.frame.add(view.root);
    }
    for (const [id, entry] of this.objects) {
      if (seen.has(id)) continue;
      entry.view.dispose();
      this.objects.delete(id);
    }
    if (!sameSet(doorways, this.doorways)) {
      this.doorways = doorways;
      if (this.mapView) this.map.setView(this.mapView, doorways);
    }
    this.applyObjectHighlights();
  }

  /** The object under the pointer, highlighted faintly; null for none. */
  setObjectHover(objectId: string | null): void {
    this.hoveredObject = objectId;
    this.applyObjectHighlights();
  }

  /** Objects chosen as targets of the next action, highlighted strongly. */
  setTargetedObjects(objectIds: readonly string[]): void {
    this.targetedObjects = new Set(objectIds);
    this.applyObjectHighlights();
  }

  /** A drawn door or feature, for tests and tooling. */
  objectView(objectId: string): DoorView | FeatureView | undefined {
    return this.objects.get(objectId)?.view;
  }

  /** Whether the grid is shown, for tests and tooling. */
  get gridShown(): boolean {
    return this.map.gridShown;
  }

  /** Wall edges currently drawn, for tests and tooling. */
  get drawnWalls(): readonly string[] {
    return this.map.drawnWalls;
  }

  /** World-space point at the middle of a drawn door or feature, a little above the floor. */
  worldPointForObject(objectId: string, target = new Vector3()): Vector3 | undefined {
    const view = this.objects.get(objectId)?.view;
    if (!view) return undefined;
    target.copy(view.root.position).setY(0.7);
    return this.frame.localToWorld(target);
  }

  /**
   * A transform that frames the revealed floor on the table at the current rotation: zoomed in as
   * far as it fits. Used by the door preview so a room reads at a glance. `centre` is the table
   * point (meters, table frame) to centre on, such as where the desktop camera looks; `side`
   * keeps part of the table's width free and shifts the framed area away from it (positive: the
   * desktop panel on the right of the screen).
   */
  framedTransform(
    margin = 0.8,
    centre: { readonly x: number; readonly z: number } = { x: 0, z: 0 },
    side = 0,
  ): BoardTransform {
    const view = this.mapView;
    if (!view) return this.transform;
    let minCol = Infinity;
    let maxCol = -Infinity;
    let minRow = Infinity;
    let maxRow = -Infinity;
    view.rows.forEach((line, row) => {
      for (let col = 0; col < line.length; col += 1) {
        if (!this.gridMap || !isFloor(this.gridMap, { col: col + this.gridMap.minCol, row }))
          continue;
        minCol = Math.min(minCol, col);
        maxCol = Math.max(maxCol, col + 1);
        minRow = Math.min(minRow, row);
        maxRow = Math.max(maxRow, row + 1);
      }
    });
    if (!Number.isFinite(minCol)) return this.transform;
    const width = (maxCol - minCol) * METERS_PER_CELL;
    const depth = (maxRow - minRow) * METERS_PER_CELL;
    const yaw = this.transform.yaw;
    // The table's long axis is x; a rotated board swaps which extent lies along it.
    const across = Math.abs(Math.cos(yaw));
    const along = Math.abs(Math.sin(yaw));
    const scale = fitToTableScale(
      width * across + depth * along,
      depth * across + width * along,
      TABLE.length - TABLE.rim * 2 - Math.abs(centre.x) * 2,
      TABLE.width - TABLE.rim * 2 - Math.abs(centre.z) * 2 - Math.abs(side),
      margin,
    );
    const zoom = scale / this.fitScale;
    // Centre of the framed area in the frame's coordinates, relative to the map's centre.
    const cx = ((minCol + maxCol) / 2) * METERS_PER_CELL - (view.width * METERS_PER_CELL) / 2;
    const cz = ((minRow + maxRow) / 2) * METERS_PER_CELL - (view.height * METERS_PER_CELL) / 2;
    const s = this.fitScale * zoom;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    return {
      yaw,
      zoom,
      offsetX: -(cx * cos + cz * sin) * s + centre.x,
      // Seen from the desktop seat, screen right is -z: a panel on the right pushes the room +z.
      offsetZ: -(-cx * sin + cz * cos) * s + centre.z + side / 2,
    };
  }

  /** Animates a committed move; `final` is the authoritative end state. */
  playMove(entityId: string, path: readonly GridCell[], final: CreatureView): void {
    this.minis.get(entityId)?.followPath(path, final, this.fixtures);
  }

  snapCreature(creature: CreatureView): void {
    const mini = this.minis.get(creature.entityId);
    if (mini) {
      mini.snapTo(creature);
      fitStandingPoint(mini.root.position, this.fixtures);
    }
  }

  /** Stops drawing one miniature (the one you walk as), or none. */
  setCreatureHidden(entityId: string | null): void {
    if (this.hiddenCreature) {
      const shown = this.minis.get(this.hiddenCreature);
      if (shown) shown.root.visible = true;
    }
    this.hiddenCreature = entityId;
    this.setSelected(this.selected);
    this.setHover(null, true);
    this.pathMarkers.visible = entityId === null;
    this.spellArea.visible = entityId === null;
    const hidden = entityId ? this.minis.get(entityId) : undefined;
    if (hidden) hidden.root.visible = false;
  }

  /** The miniature's drawn position in the map frame (meters), while it is shown or hidden. */
  creatureFramePosition(entityId: string, target = new Vector3()): Vector3 | undefined {
    const mini = this.minis.get(entityId);
    return mini ? target.copy(mini.root.position) : undefined;
  }

  setSelected(entityId: string | null): void {
    this.selected = entityId;
    this.selection.visible =
      this.hiddenCreature === null && entityId !== null && this.minis.has(entityId);
  }

  setHover(cell: GridCell | null, valid: boolean): void {
    this.hover.visible = this.hiddenCreature === null && cell !== null;
    if (!cell) return;
    cellCenterMeters(cell, this.hover.position).setY(0.02);
    (this.hover.material as MeshBasicMaterial).color.copy(valid ? VALID : INVALID);
  }

  /** Projected area in board coordinates, independent of walking and grid overlays. */
  setSpellArea(cells: readonly GridCell[], friendlyFire: boolean): void {
    const tiles = this.spellArea;
    tiles.material.color.setHex(friendlyFire ? 0xff684d : 0x49c6fc);
    this.updateMarkers(tiles, this.gridMap ? cells : null, 0.035, this.gridMap);
  }

  setPathPreview(cells: readonly GridCell[] | null, valid: boolean): void {
    this.pathMaterial.color.copy(valid ? VALID : INVALID);
    this.updateMarkers(this.pathMarkers, cells, 0.03);
  }

  private updateMarkers(
    markers: InstancedMesh,
    cells: readonly GridCell[] | null,
    height: number,
    floor?: GridMap,
  ): void {
    let count = 0;
    let changed = false;
    if (cells) {
      for (const cell of cells) {
        if (count === markers.instanceMatrix.count) break;
        if (floor && !isFloor(floor, cell)) continue;
        const i = count++;
        const p = cellCenterMeters(cell, this.markerCenter);
        // Compare at the precision of the existing instance buffer.
        this.nextMarker.makeTranslation(Math.fround(p.x), Math.fround(height), Math.fround(p.z));
        markers.getMatrixAt(i, this.currentMarker);
        if (this.nextMarker.equals(this.currentMarker)) continue;
        markers.setMatrixAt(i, this.nextMarker);
        changed = true;
      }
    }
    // The renderer caches bounds for culling and sorting, even for zero instances.
    if (changed || count !== markers.count) markers.boundingSphere = null;
    markers.count = count;
    if (changed) markers.instanceMatrix.needsUpdate = true;
  }

  setGridVisible(visible: boolean): void {
    this.map.setGridVisible(visible);
  }

  /** World-space point at the centre of a cell's floor (for tooling and tests). */
  worldPointForCell(cell: GridCell, target = new Vector3()): Vector3 {
    cellCenterMeters(cell, target);
    return this.frame.localToWorld(target);
  }

  /** Whether a miniature is still walking a committed move (for tooling and tests). */
  creatureWalking(entityId: string): boolean {
    return this.minis.get(entityId)?.moving ?? false;
  }

  /** World-space point at a miniature's base, if it is shown. */
  worldPointForCreature(entityId: string, target = new Vector3()): Vector3 | undefined {
    const mini = this.minis.get(entityId);
    if (!mini) return undefined;
    target.copy(mini.root.position).setY(0.6);
    return this.frame.localToWorld(target);
  }

  getTransform(): BoardTransform {
    return this.transform;
  }

  setTransform(transform: BoardTransform): void {
    // The glass clips the world. A zoomed map needs proportionally more travel
    // to reach its edges, including the corners of a rotated square.
    const half = this.fitArea
      ? (Math.hypot(this.fitArea.width, this.fitArea.depth) *
          this.fitScale *
          Math.min(MAX_ZOOM, Math.max(1, transform.zoom))) /
        2
      : undefined;
    this.transform = clampBoardTransform(transform, {
      halfLength: half ?? TABLE.length / 2 - 0.3,
      halfWidth: half ?? TABLE.width / 2 - 0.2,
    });
    this.applyTransform();
  }

  /**
   * Picks the nearest miniature, door or feature along the raycaster's ray, else a floor cell.
   */
  portalMask: Mesh | undefined;
  setPackObject(id: string, supplied: boolean): void {
    const marker = this.objects.get(id);
    if (marker) marker.view.root.visible = !supplied;
  }

  pick(raycaster: Raycaster): BoardPick | null {
    if (this.portalMask && !raycaster.intersectObject(this.portalMask, false).length) return null;
    const minis = [...this.minis.values()]
      .filter((mini) => mini.root.visible)
      .map((mini) => mini.pickables);
    const creatureHit = raycaster.intersectObjects(minis, true)[0];
    const objectHit = raycaster.intersectObjects(
      [...this.objects.values()].flatMap((entry) => entry.view.pickables),
      false,
    )[0];
    const floor = this.map.floorMesh;
    const floorHit = floor ? raycaster.intersectObject(floor, false)[0] : undefined;
    const cell =
      floorHit?.instanceId !== undefined
        ? this.map.cellForInstance(floorHit.instanceId)
        : undefined;
    const objectId: unknown = objectHit?.object.userData['objectId'];
    if (
      typeof objectId === 'string' &&
      objectHit &&
      (!creatureHit || objectHit.distance < creatureHit.distance)
    ) {
      return { kind: 'object', objectId, cell };
    }
    const entityId: unknown = creatureHit?.object.userData['entityId'];
    if (typeof entityId === 'string') {
      return { kind: 'creature', entityId, cell: this.creatureCell(entityId) ?? cell };
    }
    return cell ? { kind: 'cell', cell } : null;
  }

  update(dt: number): void {
    this.time += dt;
    let walking = false;
    for (const mini of this.minis.values()) {
      mini.update(dt);
      walking ||= mini.moving;
    }
    // A door the session opened swings once whoever walked up to it has arrived.
    for (const { view } of this.objects.values()) view.update(dt, walking);
    const selected = this.selected ? this.minis.get(this.selected) : undefined;
    if (selected) {
      this.selection.position.copy(selected.root.position).setY(0.16);
      this.selection.rotation.y = this.time * 0.8;
    }
  }

  dispose(): void {
    for (const mini of this.minis.values()) mini.dispose();
    this.minis.clear();
    for (const { view } of this.objects.values()) view.dispose();
    this.objects.clear();
    this.map.dispose();
    this.hover.geometry.dispose();
    this.hoverMaterial.dispose();
    this.selection.geometry.dispose();
    this.spellArea.dispose();
    this.spellArea.geometry.dispose();
    this.spellArea.material.dispose();
    this.pathMarkers.dispose();
    this.pathMaterial.dispose();
    this.root.removeFromParent();
  }

  private creatureCell(entityId: string): GridCell | undefined {
    const mini = this.minis.get(entityId);
    if (!mini) return undefined;
    const { x, z } = mini.root.position;
    return { col: Math.floor(x / METERS_PER_CELL), row: Math.floor(z / METERS_PER_CELL) };
  }

  /** The side of a doorway the player can see; the lower cell when both are known. */
  private knownSide(edge: EdgeKey): 1 | -1 {
    const [low, high] = edgeCells(edge);
    const map = this.gridMap;
    if (!map) return -1;
    return isFloor(map, low) || !isFloor(map, high) ? -1 : 1;
  }

  /**
   * The side of a doorway (+1 the higher cell, -1 the lower) of the nearest miniature within two
   * cells of it, where the view puts it (the end of any move): whoever walked up to open it.
   */
  private nearestSide(edge: EdgeKey): 1 | -1 | undefined {
    const [low, high] = edgeCells(edge);
    const mid = cellCenterMeters(low).add(cellCenterMeters(high)).multiplyScalar(0.5);
    const vertical = edge.endsWith(':e');
    let best: { side: 1 | -1; distance: number } | undefined;
    for (const position of this.creaturePositions.values()) {
      const distance = Math.hypot(position.x - mid.x, position.z - mid.z);
      if (distance > METERS_PER_CELL * 2.5 || (best && best.distance <= distance)) continue;
      const along = vertical ? position.x - mid.x : position.z - mid.z;
      best = { side: along >= 0 ? 1 : -1, distance };
    }
    return best?.side;
  }

  private applyObjectHighlights(): void {
    for (const [id, { view }] of this.objects) {
      const highlight: ObjectHighlight = this.targetedObjects.has(id)
        ? 'target'
        : this.hoveredObject === id
          ? 'hover'
          : 'none';
      if (view.highlighted !== highlight) view.setHighlight(highlight);
    }
  }

  private applyTransform(): void {
    const scale = this.fitScale * this.transform.zoom;
    this.root.scale.setScalar(scale);
    this.root.rotation.y = this.transform.yaw;
    this.root.position.set(this.transform.offsetX, 0, this.transform.offsetZ);
  }
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const value of a) if (!b.has(value)) return false;
  return true;
}
